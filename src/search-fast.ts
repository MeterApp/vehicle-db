import { getCatalogStore, type CatalogStore } from "./store";
import { MAKE_SEARCH_ALIASES, normalizeSearchText, type SearchText } from "./search-index";
import { tokenPrefixCloseness } from "./search-token";
import { allowedEdits, editDistance, typoTokenDistance } from "./search-typo";

// Internal to searchVehicles: this module is not a package export.

export interface FastMake {
  makeIdx: number;
  makeId: number;
  makeName: string;
  forms: SearchText[];
  formMasks: number[];
  /** Group range in `store.raw`: `[groupFrom, groupTo)`. */
  groupFrom: number;
  groupTo: number;
  /** Model indices in `FastSearchIndex.models`: `[modelFrom, modelTo)`. */
  modelFrom: number;
  modelTo: number;
  popularity: number;
}

export interface FastModel {
  id: number;
  makeIdx: number;
  makeId: number;
  makeName: string;
  typeIdx: number;
  vehicleTypeId: number;
  vehicleTypeName: string;
  makeForms: SearchText[];
  makeFormMasks: number[];
  modelForms: SearchText[];
  modelFormMasks: number[];
  /** CatalogStore group indices belonging to this canonical `(makeId, compactModelName, vehicleTypeId)`. */
  groupIds: number[];
  popularity: number;
}

export interface FastSearchIndex {
  store: CatalogStore;
  makes: FastMake[];
  models: FastModel[];
  /** Sorted unique model tokens for binary-search prefix matching. */
  sortedTokens: string[];
  /** Posting lists aligned with `sortedTokens`: model indices containing that token in `modelForms`. */
  tokenModels: Int32Array[];
  /** 3-gram inverted index over `modelForms[i].compact`. */
  trigramModels: Map<string, Int32Array>;
  /** Lazily built only on 2-character queries. */
  getBigramModels(): Map<string, Int32Array>;
  /** Lazily built only on 1-character queries. */
  getCharModels(): Map<string, Int32Array>;
  /** Lazily built only on fuzzy fallback queries. */
  getFuzzyTables(): {
    tokensByLength: Map<number, { token: string; mask: number; models: Int32Array }[]>;
    compactsByLength: Map<number, { compact: string; mask: number; models: Int32Array }[]>;
    makeModelsByCompactLen: Map<number, number[]>[];
  };
}

function lettersOf(text: string): number {
  let mask = 0;
  for (let i = 0; i < text.length; i++) mask |= 1 << (text.charCodeAt(i) % 36);
  return mask;
}

function bitCount(value: number): number {
  let bits = value - ((value >>> 1) & 0x55555555);
  bits = (bits & 0x33333333) + ((bits >>> 2) & 0x33333333);
  return Math.imul((bits + (bits >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

function uniqueForms(forms: SearchText[]): SearchText[] {
  if (forms.length < 2) return forms;
  const seen = new Set<string>();
  return forms.filter((form) => {
    const key = `${form.spaced}\u0000${form.compact}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function toInt32Map(source: Map<string, number[]>): Map<string, Int32Array> {
  const out = new Map<string, Int32Array>();
  for (const [k, list] of source) out.set(k, Int32Array.from(list));
  return out;
}

/**
 * Builds the inverted search index directly over `CatalogStore` without materializing
 * `data.models` (235K row tuples) or Cartesian `combinedForms`.
 */
export function buildFastSearchIndex(store: CatalogStore = getCatalogStore()): FastSearchIndex {
  const { raw, typeIds } = store;
  const M = raw.makes.length;
  const T = raw.vehicleTypes.length;

  // Normalize each distinct model name once.
  const nameCount = raw.modelNames.length;
  const nameForms: (SearchText | undefined)[] = new Array(nameCount);
  const nameCompactIds = new Int32Array(nameCount).fill(-1);
  const compactToId = new Map<string, number>();

  const makes: FastMake[] = new Array(M);
  const models: FastModel[] = [];

  const tokenLists = new Map<string, number[]>();
  const trigramLists = new Map<string, number[]>();

  const pushUnique = (map: Map<string, number[]>, key: string, modelId: number) => {
    let list = map.get(key);
    if (!list) {
      map.set(key, [modelId]);
    } else if (list[list.length - 1] !== modelId) {
      list.push(modelId);
    }
  };

  for (let mIdx = 0; mIdx < M; mIdx++) {
    const mk = raw.makes[mIdx]!;
    const baseForm = normalizeSearchText(mk.make_name);
    const aliases = MAKE_SEARCH_ALIASES.get(baseForm.spaced) ?? [];
    const forms = uniqueForms([baseForm, ...aliases.map(normalizeSearchText)]);
    const formMasks = forms.map((f) => lettersOf(f.compact));
    const groupFrom = raw.makeOffsets[mIdx]!;
    const groupTo = raw.makeOffsets[mIdx + 1]!;
    const modelFrom = models.length;

    const byModelKey = new Map<number, { model: FastModel; nameSet: Set<number> }>();

    for (let g = groupFrom; g < groupTo; g++) {
      const ni = raw.nameIdx[g]!;
      const tIdx = raw.typeIdx[g]!;
      let form = nameForms[ni];
      let cId = nameCompactIds[ni]!;
      if (form === undefined) {
        form = normalizeSearchText(raw.modelNames[ni]!);
        nameForms[ni] = form;
        const found = compactToId.get(form.compact);
        if (found !== undefined) {
          cId = found;
        } else {
          cId = compactToId.size;
          compactToId.set(form.compact, cId);
        }
        nameCompactIds[ni] = cId;
      }

      const key = cId * T + tIdx;
      let entry = byModelKey.get(key);
      if (!entry) {
        const model: FastModel = {
          id: models.length,
          makeIdx: mIdx,
          makeId: mk.make_id,
          makeName: mk.make_name,
          typeIdx: tIdx,
          vehicleTypeId: typeIds[tIdx]!,
          vehicleTypeName: raw.vehicleTypes[tIdx]!.vehicle_type_name,
          makeForms: forms,
          makeFormMasks: formMasks,
          modelForms: [],
          modelFormMasks: [],
          groupIds: [],
          popularity: 0,
        };
        entry = { model, nameSet: new Set() };
        byModelKey.set(key, entry);
        models.push(model);
      }

      entry.nameSet.add(ni);
      entry.model.groupIds.push(g);
      const pop = raw.groupPopularity[g]!;
      if (pop > entry.model.popularity) entry.model.popularity = pop;
    }

    // Finalize forms and inverted postings for this make's models.
    for (let id = modelFrom; id < models.length; id++) {
      const model = models[id]!;
      const key = nameCompactIds[raw.nameIdx[model.groupIds[0]!]!]! * T + model.typeIdx;
      const nameSet = byModelKey.get(key)!.nameSet;
      const mForms: SearchText[] = [];
      for (const ni of nameSet) mForms.push(nameForms[ni]!);
      model.modelForms = uniqueForms(mForms);
      model.modelFormMasks = model.modelForms.map((f) => lettersOf(f.compact));

      for (const mf of model.modelForms) {
        for (const tok of mf.tokens) pushUnique(tokenLists, tok, id);
        const c = mf.compact;
        for (let i = 0; i + 3 <= c.length; i++) pushUnique(trigramLists, c.slice(i, i + 3), id);
      }
    }

    makes[mIdx] = {
      makeIdx: mIdx,
      makeId: mk.make_id,
      makeName: mk.make_name,
      forms,
      formMasks,
      groupFrom,
      groupTo,
      modelFrom,
      modelTo: models.length,
      popularity: raw.makePopularity[mIdx] ?? 0,
    };
  }

  const sortedTokens = [...tokenLists.keys()].sort();
  const tokenModels: Int32Array[] = new Array(sortedTokens.length);
  for (let i = 0; i < sortedTokens.length; i++) {
    tokenModels[i] = Int32Array.from(tokenLists.get(sortedTokens[i]!)!);
  }

  let bigramModels: Map<string, Int32Array> | undefined;
  let charModels: Map<string, Int32Array> | undefined;
  let fuzzyTables:
    | {
        tokensByLength: Map<number, { token: string; mask: number; models: Int32Array }[]>;
        compactsByLength: Map<number, { compact: string; mask: number; models: Int32Array }[]>;
        makeModelsByCompactLen: Map<number, number[]>[];
      }
    | undefined;

  return {
    store,
    makes,
    models,
    sortedTokens,
    tokenModels,
    trigramModels: toInt32Map(trigramLists),
    getBigramModels() {
      if (!bigramModels) {
        const lists = new Map<string, number[]>();
        for (let id = 0; id < models.length; id++) {
          for (const mf of models[id]!.modelForms) {
            const c = mf.compact;
            for (let i = 0; i + 2 <= c.length; i++) pushUnique(lists, c.slice(i, i + 2), id);
          }
        }
        bigramModels = toInt32Map(lists);
      }
      return bigramModels;
    },
    getCharModels() {
      if (!charModels) {
        const lists = new Map<string, number[]>();
        for (let id = 0; id < models.length; id++) {
          for (const mf of models[id]!.modelForms) {
            const c = mf.compact;
            for (let i = 0; i < c.length; i++) pushUnique(lists, c[i]!, id);
          }
        }
        charModels = toInt32Map(lists);
      }
      return charModels;
    },
    getFuzzyTables() {
      if (!fuzzyTables) {
        const tokensByLength = new Map<number, { token: string; mask: number; models: Int32Array }[]>();
        for (let i = 0; i < sortedTokens.length; i++) {
          const tok = sortedTokens[i]!;
          let bucket = tokensByLength.get(tok.length);
          if (!bucket) tokensByLength.set(tok.length, (bucket = []));
          bucket.push({ token: tok, mask: lettersOf(tok), models: tokenModels[i]! });
        }
        const compactLists = new Map<string, number[]>();
        const makeModelsByCompactLen: Map<number, number[]>[] = Array.from({ length: M }, () => new Map());
        for (let id = 0; id < models.length; id++) {
          const model = models[id]!;
          const byLen = makeModelsByCompactLen[model.makeIdx]!;
          const seenLengths = new Set<number>();
          for (const mf of model.modelForms) {
            const c = mf.compact;
            if (!c.length) continue;
            pushUnique(compactLists, c, id);
            if (!seenLengths.has(c.length)) {
              seenLengths.add(c.length);
              let list = byLen.get(c.length);
              if (!list) byLen.set(c.length, (list = []));
              list.push(id);
            }
          }
        }
        const compactsByLength = new Map<number, { compact: string; mask: number; models: Int32Array }[]>();
        for (const [compact, list] of compactLists) {
          let bucket = compactsByLength.get(compact.length);
          if (!bucket) compactsByLength.set(compact.length, (bucket = []));
          bucket.push({ compact, mask: lettersOf(compact), models: Int32Array.from(list) });
        }
        fuzzyTables = { tokensByLength, compactsByLength, makeModelsByCompactLen };
      }
      return fuzzyTables;
    },
  };
}

/** Lower bound index of `prefix` in a sorted string array. */
function lowerBound(arr: readonly string[], prefix: string): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (arr[mid]! < prefix) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Intersects sorted `Int32Array` posting lists, shortest first. */
function intersectSorted(lists: Int32Array[]): number[] {
  if (lists.length === 0) return [];
  lists.sort((a, b) => a.length - b.length);
  const first = lists[0]!;
  if (first.length === 0) return [];
  if (lists.length === 1) return Array.from(first);

  let current: number[] = Array.from(first);
  for (let l = 1; l < lists.length && current.length > 0; l++) {
    const other = lists[l]!;
    const next: number[] = [];
    let i = 0;
    let j = 0;
    while (i < current.length && j < other.length) {
      const a = current[i]!;
      const b = other[j]!;
      if (a === b) {
        next.push(a);
        i++;
        j++;
      } else if (a < b) {
        i++;
      } else {
        j++;
      }
    }
    current = next;
  }
  return current;
}

/**
 * Returns a guaranteed-complete candidate set of model indices that could match `query`
 * (via `modelForms` or `combinedForms`) when `fuzzyOnly === false`.
 */
export function nonFuzzyCandidateModels(
  index: FastSearchIndex,
  query: SearchText,
  matchedMakeFlags: Uint8Array,
): Set<number> {
  const candidates = new Set<number>();
  const qCompact = query.compact;

  // 1. Substring/prefix/exact matches on `modelForms` (spaced substring implies compact substring).
  if (qCompact.length >= 3) {
    const lists: Int32Array[] = [];
    let missing = false;
    // Sample up to 6 distinct trigrams (start, end, and evenly spaced) for fast intersection.
    const seen = new Set<string>();
    const maxPos = qCompact.length - 3;
    const step = maxPos <= 5 ? 1 : Math.max(1, Math.floor(maxPos / 5));
    for (let i = 0; i <= maxPos; i += step) {
      const gram = qCompact.slice(i, i + 3);
      if (seen.has(gram)) continue;
      seen.add(gram);
      const list = index.trigramModels.get(gram);
      if (!list) {
        missing = true;
        break;
      }
      lists.push(list);
    }
    if (!missing) {
      const tail = qCompact.slice(maxPos, maxPos + 3);
      if (!seen.has(tail)) {
        const list = index.trigramModels.get(tail);
        if (!list) missing = true;
        else lists.push(list);
      }
    }
    if (!missing) {
      for (const id of intersectSorted(lists)) candidates.add(id);
    }
  } else if (qCompact.length === 2) {
    const list = index.getBigramModels().get(qCompact);
    if (list) for (let i = 0; i < list.length; i++) candidates.add(list[i]!);
  } else if (qCompact.length === 1) {
    const list = index.getCharModels().get(qCompact);
    if (list) for (let i = 0; i < list.length; i++) candidates.add(list[i]!);
  }

  // 2. Token prefix matches on `modelForms` (and `combinedForms` when >= 2 tokens).
  if (query.tokens.length >= 2) {
    // Each query token must prefix a token in either `makeForms` or `modelForms`.
    const tokenSets: { models: Set<number>; makeIndices: number[]; totalSize: number }[] = [];
    for (const qTok of query.tokens) {
      const mSet = new Set<number>();
      let idx = lowerBound(index.sortedTokens, qTok);
      while (idx < index.sortedTokens.length && index.sortedTokens[idx]!.startsWith(qTok)) {
        const list = index.tokenModels[idx]!;
        for (let i = 0; i < list.length; i++) mSet.add(list[i]!);
        idx++;
      }
      const makeIndices: number[] = [];
      let makeModelCount = 0;
      for (let m = 0; m < index.makes.length; m++) {
        const mk = index.makes[m]!;
        let hit = false;
        for (const form of mk.forms) {
          for (const t of form.tokens) {
            if (t.startsWith(qTok)) {
              hit = true;
              break;
            }
          }
          if (hit) break;
        }
        if (hit) {
          makeIndices.push(m);
          makeModelCount += mk.modelTo - mk.modelFrom;
        }
      }
      tokenSets.push({ models: mSet, makeIndices, totalSize: mSet.size + makeModelCount });
    }

    // Start from the smallest token candidate set and filter by all remaining tokens.
    tokenSets.sort((a, b) => a.totalSize - b.totalSize);
    const smallest = tokenSets[0]!;
    if (smallest.totalSize > 0) {
      const restMakeFlags = tokenSets.slice(1).map((ts) => {
        const flags = new Uint8Array(index.makes.length);
        for (const m of ts.makeIndices) flags[m] = 1;
        return flags;
      });
      const passesRest = (modelId: number): boolean => {
        const mIdx = index.models[modelId]!.makeIdx;
        for (let r = 1; r < tokenSets.length; r++) {
          if (restMakeFlags[r - 1]![mIdx] === 0 && !tokenSets[r]!.models.has(modelId)) return false;
        }
        return true;
      };

      for (const id of smallest.models) {
        if (passesRest(id)) candidates.add(id);
      }
      for (const m of smallest.makeIndices) {
        const mk = index.makes[m]!;
        for (let id = mk.modelFrom; id < mk.modelTo; id++) {
          if (passesRest(id)) candidates.add(id);
        }
      }
    }
  } else if (query.tokens.length === 1) {
    // Single-token query matching `modelForms` via token prefix (when `qCompact` wasn't already covered).
    // Note: every single-token prefix match has `qCompact === query.tokens[0]` as a substring of `modelForm.compact`,
    // so step 1 already captures 100% of single-token `modelForm` matches!
  }

  // 3. Boundary-straddling substring/prefix/exact matches on `combinedForms` (`makeCompact + modelCompact`).
  //    Only models whose make itself did NOT match (`matchedMakeFlags[m] === 0`) can match via combinedForms.
  if (qCompact.length >= 2) {
    for (let m = 0; m < index.makes.length; m++) {
      if (matchedMakeFlags[m] === 1) continue;
      const mk = index.makes[m]!;
      if (mk.modelFrom === mk.modelTo) continue;

      let requiredSuffixes: string[] | undefined;
      for (const mf of mk.forms) {
        const mc = mf.compact;
        if (!mc.length) continue;
        const maxSplit = Math.min(mc.length, qCompact.length - 1);
        for (let k = 1; k <= maxSplit; k++) {
          if (mc.endsWith(qCompact.slice(0, k))) {
            (requiredSuffixes ??= []).push(qCompact.slice(k));
          }
        }
      }
      if (!requiredSuffixes) continue;
      for (let id = mk.modelFrom; id < mk.modelTo; id++) {
        const model = index.models[id]!;
        let hit = false;
        for (const mf of model.modelForms) {
          for (const suf of requiredSuffixes) {
            if (mf.compact.startsWith(suf)) {
              hit = true;
              break;
            }
          }
          if (hit) break;
        }
        if (hit) candidates.add(id);
      }
    }
  }

  return candidates;
}

/**
 * Returns a guaranteed-complete candidate set of model indices that could match `query`
 * fuzzily (`editDistance` on compact or `typoTokenDistance` on tokens).
 */
export function fuzzyCandidateModels(
  index: FastSearchIndex,
  query: SearchText,
  matchedMakeFlags: Uint8Array,
): Set<number> {
  const { tokensByLength, compactsByLength, makeModelsByCompactLen } = index.getFuzzyTables();
  const candidates = new Set<number>();
  const qCompact = query.compact;
  const fullLimit = allowedEdits(qCompact.length);
  const qMask = lettersOf(qCompact);

  // 1. Compact fuzzy match on `modelForms`.
  if (fullLimit > 0) {
    const minLen = Math.max(1, qCompact.length - fullLimit);
    const maxLen = qCompact.length + fullLimit;
    for (let len = minLen; len <= maxLen; len++) {
      const entries = compactsByLength.get(len);
      if (!entries) continue;
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i]!;
        if (
          bitCount(qMask & ~e.mask) > fullLimit ||
          bitCount(e.mask & ~qMask) > fullLimit
        ) {
          continue;
        }
        if (editDistance(qCompact, e.compact, fullLimit) <= fullLimit) {
          for (let j = 0; j < e.models.length; j++) candidates.add(e.models[j]!);
        }
      }
    }

    // 2. Compact fuzzy match on `combinedForms` (`makeForm.compact + modelForm.compact`), pruned by letter bitmask + length.
    for (let m = 0; m < index.makes.length; m++) {
      if (matchedMakeFlags[m] === 1) continue;
      const mk = index.makes[m]!;
      if (mk.modelFrom === mk.modelTo) continue;
      const byLen = makeModelsByCompactLen[m]!;
      for (let fi = 0; fi < mk.forms.length; fi++) {
        const makeMask = mk.formMasks[fi]!;
        // Every letter in `makeForm` is in `combinedForm`, so `makeForm` alone cannot exceed `fullLimit` extra letters.
        if (bitCount(makeMask & ~qMask) > fullLimit) continue;
        const makeLen = mk.forms[fi]!.compact.length;
        const mMin = Math.max(0, qCompact.length - fullLimit - makeLen);
        const mMax = qCompact.length + fullLimit - makeLen;
        if (mMax < 0) continue;
        for (let len = mMin; len <= mMax; len++) {
          const list = byLen.get(len);
          if (!list) continue;
          for (let j = 0; j < list.length; j++) {
            const id = list[j]!;
            const model = index.models[id]!;
            for (let mi = 0; mi < model.modelFormMasks.length; mi++) {
              const combinedMask = makeMask | model.modelFormMasks[mi]!;
              if (
                bitCount(qMask & ~combinedMask) <= fullLimit &&
                bitCount(combinedMask & ~qMask) <= fullLimit
              ) {
                candidates.add(id);
                break;
              }
            }
          }
        }
      }
    }
  }

  // 3. Token fuzzy match (`typoTokenDistance` on `modelForms` or `combinedForms`).
  //    Every query token must have `allowedEdits(tok.length) > 0` (i.e. length >= 4).
  if (query.tokens.length > 0 && query.tokens.every((t) => allowedEdits(t.length) > 0)) {
    const tokenSets: { models: Set<number>; makeIndices: number[]; totalSize: number }[] = [];
    let impossible = false;
    for (const qTok of query.tokens) {
      const limit = allowedEdits(qTok.length);
      const tokMask = lettersOf(qTok);
      const mSet = new Set<number>();
      for (let len = Math.max(1, qTok.length - limit); len <= qTok.length + limit; len++) {
        const entries = tokensByLength.get(len);
        if (!entries) continue;
        for (let i = 0; i < entries.length; i++) {
          const e = entries[i]!;
          if (bitCount(tokMask & ~e.mask) > limit || bitCount(e.mask & ~tokMask) > limit) continue;
          if (editDistance(qTok, e.token, limit) <= limit) {
            for (let j = 0; j < e.models.length; j++) mSet.add(e.models[j]!);
          }
        }
      }

      const makeIndices: number[] = [];
      let makeModelCount = 0;
      if (query.tokens.length >= 2) {
        for (let m = 0; m < index.makes.length; m++) {
          if (matchedMakeFlags[m] === 1) continue;
          const mk = index.makes[m]!;
          let hit = false;
          for (const form of mk.forms) {
            for (const t of form.tokens) {
              if (Math.abs(t.length - qTok.length) <= limit && editDistance(qTok, t, limit) <= limit) {
                hit = true;
                break;
              }
            }
            if (hit) break;
          }
          if (hit) {
            makeIndices.push(m);
            makeModelCount += mk.modelTo - mk.modelFrom;
          }
        }
      }

      const totalSize = mSet.size + makeModelCount;
      if (totalSize === 0) {
        impossible = true;
        break;
      }
      tokenSets.push({ models: mSet, makeIndices, totalSize });
    }

    if (!impossible) {
      tokenSets.sort((a, b) => a.totalSize - b.totalSize);
      const smallest = tokenSets[0]!;
      const restMakeFlags = tokenSets.slice(1).map((ts) => {
        const flags = new Uint8Array(index.makes.length);
        for (const m of ts.makeIndices) flags[m] = 1;
        return flags;
      });
      const passesRest = (modelId: number): boolean => {
        const mIdx = index.models[modelId]!.makeIdx;
        for (let r = 1; r < tokenSets.length; r++) {
          if (restMakeFlags[r - 1]![mIdx] === 0 && !tokenSets[r]!.models.has(modelId)) return false;
        }
        return true;
      };
      for (const id of smallest.models) {
        if (passesRest(id)) candidates.add(id);
      }
      for (const m of smallest.makeIndices) {
        const mk = index.makes[m]!;
        for (let id = mk.modelFrom; id < mk.modelTo; id++) {
          if (passesRest(id)) candidates.add(id);
        }
      }
    }
  }

  return candidates;
}

/** Joins `makeForm` and `modelForm` on demand (only for matched candidates, never pre-materialized). */
export function makeCombinedForm(makeForm: SearchText, modelForm: SearchText): SearchText {
  return {
    spaced:
      makeForm.spaced.length > 0 && modelForm.spaced.length > 0
        ? `${makeForm.spaced} ${modelForm.spaced}`
        : makeForm.spaced + modelForm.spaced,
    compact: makeForm.compact + modelForm.compact,
    tokens: makeForm.tokens.concat(modelForm.tokens),
  };
}

export { tokenPrefixCloseness, typoTokenDistance, allowedEdits, editDistance };
