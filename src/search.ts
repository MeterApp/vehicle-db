import {
  buildFastSearchIndex,
  fuzzyCandidateModels,
  makeCombinedForm,
  nonFuzzyCandidateModels,
  type FastMake,
  type FastModel,
  type FastSearchIndex,
} from "./search-fast";
import { normalizeSearchText, type SearchText } from "./search-index";
import { tokenPrefixCloseness } from "./search-token";
import { allowedEdits, editDistance, typoTokenDistance } from "./search-typo";
import { getCatalogStore } from "./store";

export type VehicleSearchMatchKind = "exact" | "prefix" | "token" | "contains" | "fuzzy";

export interface SearchVehiclesOptions {
  /** Restrict results to one catalog year. A year in the query is detected automatically. */
  year?: number;
  vehicleTypeId?: number;
  sourceId?: string;
  /** Maximum number of results. Defaults to 10 and is capped at 100. */
  limit?: number;
  /** Enables conservative typo matching. Defaults to true. */
  fuzzy?: boolean;
}

interface VehicleSearchResultBase {
  makeId: number;
  makeName: string;
  /** Available years after applying the supplied filters, sorted ascending. */
  years: number[];
  sourceIds: string[];
  matchKind: VehicleSearchMatchKind;
  /**
   * How common the make or model is on the road, from 0 to 15: the vehicles public registers count
   * under it, against the most counted of the same register (15), one step lower per halving. A
   * model takes its best register. 0 means no register with counts lists it, which says nothing
   * about markets without one (the United States among them).
   */
  popularity: number;
}

export interface VehicleMakeSearchResult extends VehicleSearchResultBase {
  kind: "make";
}

export interface VehicleSearchVariant {
  year: number;
  /** The preferred catalog model ID for this canonical make/model/type/year. */
  modelId: number;
  sourceIds: string[];
}

/** Clearer name for the existing year-specific selection; variants remains compatible. */
export type VehicleSearchSelection = VehicleSearchVariant;

export interface VehicleModelSearchResult extends VehicleSearchResultBase {
  kind: "model";
  modelName: string;
  vehicleTypeId: number;
  vehicleTypeName: string;
  /** One directly selectable catalog identity per available year. */
  variants: VehicleSearchVariant[];
}

export type VehicleSearchResult = VehicleMakeSearchResult | VehicleModelSearchResult;

interface LexicalMatch {
  kind: VehicleSearchMatchKind;
  rank: number;
  closeness: number;
}

interface RankedResult {
  key: string;
  result: VehicleSearchResult;
  rank: number;
  interpretationRank: number;
  closeness: number;
}

interface ParsedQuery {
  text: SearchText;
  year?: number;
  /** Prefer an unmodified exact model phrase over interpreting its number as a year. */
  interpretationRank: number;
}

interface SelectedModelVariant {
  year: number;
  modelId: number;
  modelName: string;
  firstSourceIndex: number;
  sourceWords: Uint32Array;
}

const MATCH_RANK: Record<VehicleSearchMatchKind, number> = {
  exact: 0,
  prefix: 1,
  token: 2,
  contains: 3,
  fuzzy: 4,
};

let _fastIndex: FastSearchIndex | null = null;

function getSearchIndex(): FastSearchIndex {
  if (!_fastIndex) _fastIndex = buildFastSearchIndex(getCatalogStore());
  return _fastIndex;
}

/**
 * Finds canonical make and model candidates for a driver-entered query.
 *
 * Matching is deterministic: exact, prefix, token, substring, then
 * conservative typo matching. Within prefix, token and substring matches the
 * more common vehicle leads (`popularity`, from public register counts); exact
 * and typo matches use it only to break ties. Applications can request a
 * larger candidate set and rerank within the returned `matchKind` using local
 * recents or regional telemetry.
 */
export function searchVehicles(
  query: string,
  options: SearchVehiclesOptions = {},
): VehicleSearchResult[] {
  if (options.year != null && !Number.isInteger(options.year)) return [];
  const parsedQueries = parseQueries(query, options.year);
  if (parsedQueries.length === 0) return [];

  const store = getCatalogStore();
  const sourceIdx = options.sourceId == null ? undefined : store.sourceIdxById.get(options.sourceId);
  if (options.sourceId != null && sourceIdx == null) return [];

  const typeIdx = options.vehicleTypeId == null ? undefined : store.typeIdxById.get(options.vehicleTypeId);
  if (options.vehicleTypeId != null && typeIdx == null) return [];

  const limit = normalizeLimit(options.limit);
  if (limit === 0) return [];

  const index = getSearchIndex();
  const rankedByKey = collectQueryInterpretations(index, parsedQueries, typeIdx, sourceIdx, false);
  preferUnmodifiedInterpretation(rankedByKey);

  // Typo matching is a fallback, not filler after a good lexical match. This
  // keeps an exact vehicle from being followed by unrelated near-spellings.
  if (options.fuzzy !== false && rankedByKey.size === 0) {
    for (const [key, result] of collectQueryInterpretations(
      index,
      parsedQueries,
      typeIdx,
      sourceIdx,
      true,
    )) {
      rankedByKey.set(key, result);
    }
    preferUnmodifiedInterpretation(rankedByKey);
  }

  const ranked = [...rankedByKey.values()];
  ranked.sort(compareRankedResults);
  return ranked.slice(0, limit).map(({ result }) => result);
}

function preferUnmodifiedInterpretation(results: Map<string, RankedResult>): void {
  if (![...results.values()].some((result) => result.interpretationRank === 0)) return;
  for (const [key, result] of results) {
    if (result.interpretationRank > 0) results.delete(key);
  }
}

function collectQueryInterpretations(
  index: FastSearchIndex,
  parsedQueries: ParsedQuery[],
  typeIdx: number | undefined,
  sourceIdx: number | undefined,
  fuzzyOnly: boolean,
): Map<string, RankedResult> {
  const rankedByKey = new Map<string, RankedResult>();
  for (const parsed of parsedQueries) {
    const interpretationResults: RankedResult[] = [];
    collectMatches(
      index,
      parsed.text,
      parsed.year,
      parsed.interpretationRank,
      typeIdx,
      sourceIdx,
      fuzzyOnly,
      interpretationResults,
      new Set(),
    );
    for (const result of interpretationResults) {
      const existing = rankedByKey.get(result.key);
      if (!existing || compareRankedResults(result, existing) < 0) {
        rankedByKey.set(result.key, result);
      }
    }
  }
  return rankedByKey;
}

function collectMatches(
  index: FastSearchIndex,
  query: SearchText,
  year: number | undefined,
  interpretationRank: number,
  typeIdx: number | undefined,
  sourceIdx: number | undefined,
  fuzzyOnly: boolean,
  results: RankedResult[],
  includedKeys: Set<string>,
): void {
  const { store } = index;
  const matchedMakeFlags = new Uint8Array(index.makes.length);

  for (let m = 0; m < index.makes.length; m++) {
    const make = index.makes[m]!;
    const match = matchForms(query, make.forms, fuzzyOnly);
    if (match) matchedMakeFlags[m] = 1;
    if (!match || (fuzzyOnly && match.kind !== "fuzzy")) continue;

    const key = `make\u0000${make.makeId}`;
    if (includedKeys.has(key)) continue;

    const availability = selectMakeAvailability(index, make, year, typeIdx, sourceIdx);
    if (availability.years.length === 0) continue;

    includedKeys.add(key);
    results.push({
      key,
      rank: match.rank,
      interpretationRank,
      closeness: match.closeness,
      result: {
        kind: "make",
        makeId: make.makeId,
        makeName: make.makeName,
        years: availability.years,
        sourceIds: sourceWordsToIds(store, availability.sourceWords),
        matchKind: match.kind,
        popularity: make.popularity,
      },
    });
  }

  const candidateIds = fuzzyOnly
    ? fuzzyCandidateModels(index, query, matchedMakeFlags)
    : nonFuzzyCandidateModels(index, query, matchedMakeFlags);

  for (const id of candidateIds) {
    const model = index.models[id]!;
    if (typeIdx != null && model.typeIdx !== typeIdx) continue;

    // The make and combined forms only matter when the model name does not match.
    let match = matchForms(query, model.modelForms, fuzzyOnly);
    if (!match && matchedMakeFlags[model.makeIdx] === 0) {
      match = matchCombinedForms(query, model.makeForms, model.modelForms, fuzzyOnly);
    }
    if (!match || (fuzzyOnly && match.kind !== "fuzzy")) continue;

    const key = `model\u0000${model.makeId}\u0000${model.modelForms[0]!.compact}\u0000${model.vehicleTypeId}`;
    if (includedKeys.has(key)) continue;

    const variants = selectModelVariants(index, model, year, sourceIdx);
    if (variants.length === 0) continue;

    const representative = variants.reduce((best, variant) =>
      compareRepresentativeVariants(variant, best) < 0 ? variant : best,
    );
    const combinedWords = new Uint32Array(store.wordsPerSourceSet);
    for (const variant of variants) {
      for (let w = 0; w < combinedWords.length; w++) combinedWords[w]! |= variant.sourceWords[w]!;
    }

    includedKeys.add(key);
    results.push({
      key,
      rank: match.rank,
      interpretationRank,
      closeness: match.closeness,
      result: {
        kind: "model",
        makeId: model.makeId,
        makeName: model.makeName,
        modelName: representative.modelName,
        vehicleTypeId: model.vehicleTypeId,
        vehicleTypeName: model.vehicleTypeName,
        years: variants.map((variant) => variant.year),
        sourceIds: sourceWordsToIds(store, combinedWords),
        matchKind: match.kind,
        popularity: model.popularity,
        variants: variants.map((v) => ({
          year: v.year,
          modelId: v.modelId,
          sourceIds: sourceWordsToIds(store, v.sourceWords),
        })),
      },
    });
  }
}

function parseQueries(query: string, optionYear: number | undefined): ParsedQuery[] {
  const fullText = normalizeSearchText(query);
  if (fullText.spaced.length === 0) return [];

  const detectedYears = [...query.matchAll(/\b(?:19|20)\d{2}\b/g)].map((match) =>
    Number(match[0]),
  );
  const uniqueYears = [...new Set(detectedYears)];
  const onlyYearTokens =
    fullText.tokens.length > 0 &&
    fullText.tokens.every((token) => {
      const value = Number(token);
      return Number.isInteger(value) && uniqueYears.includes(value);
    });
  if (onlyYearTokens) return [];

  const interpretations: ParsedQuery[] = [
    { text: fullText, year: optionYear, interpretationRank: 0 },
  ];

  const inferredYears =
    optionYear == null ? uniqueYears : uniqueYears.filter((year) => year === optionYear);
  for (const year of inferredYears) {
    const text = normalizeSearchText(query.replace(new RegExp(`\\b${year}\\b`, "g"), " "));
    if (text.spaced.length === 0) continue;
    interpretations.push({ text, year: optionYear ?? year, interpretationRank: 1 });
  }

  return interpretations;
}

function normalizeLimit(limit: number | undefined): number {
  if (limit == null) return 10;
  if (!Number.isFinite(limit) || limit <= 0) return 0;
  return Math.min(100, Math.floor(limit));
}

function matchForms(
  query: SearchText,
  forms: readonly SearchText[],
  fuzzyOnly: boolean,
): LexicalMatch | undefined {
  let best: LexicalMatch | undefined;
  for (let i = 0; i < forms.length; i++) {
    const form = forms[i]!;
    const match = fuzzyOnly ? fuzzyMatch(query, form) : nonFuzzyMatch(query, form);
    if (match && (!best || compareMatches(match, best) < 0)) best = match;
  }
  return best;
}

function matchCombinedForms(
  query: SearchText,
  makeForms: readonly SearchText[],
  modelForms: readonly SearchText[],
  fuzzyOnly: boolean,
): LexicalMatch | undefined {
  let best: LexicalMatch | undefined;
  for (let i = 0; i < makeForms.length; i++) {
    for (let j = 0; j < modelForms.length; j++) {
      const combined = makeCombinedForm(makeForms[i]!, modelForms[j]!);
      const match = fuzzyOnly ? fuzzyMatch(query, combined) : nonFuzzyMatch(query, combined);
      if (match && (!best || compareMatches(match, best) < 0)) best = match;
    }
  }
  return best;
}

function nonFuzzyMatch(query: SearchText, target: SearchText): LexicalMatch | undefined {
  if (query.spaced === target.spaced || query.compact === target.compact) {
    return lexicalMatch("exact", 0);
  }

  if (target.spaced.startsWith(query.spaced) || target.compact.startsWith(query.compact)) {
    return lexicalMatch("prefix", Math.max(0, target.compact.length - query.compact.length));
  }

  const tokenCloseness = tokenPrefixCloseness(query.tokens, target.tokens);
  if (tokenCloseness != null) return lexicalMatch("token", tokenCloseness);

  const spacedIndex = target.spaced.indexOf(query.spaced);
  const compactIndex = target.compact.indexOf(query.compact);
  if (spacedIndex >= 0 || compactIndex >= 0) {
    const index = Math.min(
      spacedIndex < 0 ? Number.MAX_SAFE_INTEGER : spacedIndex,
      compactIndex < 0 ? Number.MAX_SAFE_INTEGER : compactIndex,
    );
    return lexicalMatch("contains", index + target.compact.length - query.compact.length);
  }

  return undefined;
}

function fuzzyMatch(query: SearchText, target: SearchText): LexicalMatch | undefined {
  const fullLimit = allowedEdits(query.compact.length);
  if (fullLimit > 0 && Math.abs(query.compact.length - target.compact.length) <= fullLimit) {
    const distance = editDistance(query.compact, target.compact, fullLimit);
    if (distance <= fullLimit) return lexicalMatch("fuzzy", distance);
  }

  const tokenDistance = typoTokenDistance(query.tokens, target.tokens);
  return tokenDistance == null ? undefined : lexicalMatch("fuzzy", tokenDistance);
}

function lexicalMatch(kind: VehicleSearchMatchKind, closeness: number): LexicalMatch {
  return { kind, rank: MATCH_RANK[kind], closeness };
}

function compareMatches(left: LexicalMatch, right: LexicalMatch): number {
  return left.rank - right.rank || left.closeness - right.closeness;
}

function selectMakeAvailability(
  index: FastSearchIndex,
  make: FastMake,
  year: number | undefined,
  typeIdx: number | undefined,
  sourceIdx: number | undefined,
): { years: number[]; sourceWords: Uint32Array } {
  const { store } = index;
  const { raw, wordsPerSourceSet, sourceSetWords } = store;
  const years = new Set<number>();
  const combinedWords = new Uint32Array(wordsPerSourceSet);

  for (let g = make.groupFrom; g < make.groupTo; g++) {
    if (typeIdx != null && raw.typeIdx[g] !== typeIdx) continue;
    const ssIdx = raw.sourceSetIdx[g]!;
    if (sourceIdx != null && !store.sourceSetHas(ssIdx, sourceIdx)) continue;
    if (year != null) {
      if (!store.groupHasYear(g, year)) continue;
      years.add(year);
      const base = ssIdx * wordsPerSourceSet;
      for (let w = 0; w < wordsPerSourceSet; w++) combinedWords[w]! |= sourceSetWords[base + w]!;
    } else {
      const rFrom = raw.rangeOffset[g]!;
      const rTo = raw.rangeOffset[g + 1]!;
      for (let r = rFrom; r < rTo; r++) {
        const start = raw.rangeStart[r]!;
        const len = raw.rangeLen[r]!;
        for (let k = 0; k < len; k++) years.add(start + k);
      }
      const base = ssIdx * wordsPerSourceSet;
      for (let w = 0; w < wordsPerSourceSet; w++) combinedWords[w]! |= sourceSetWords[base + w]!;
    }
  }

  return { years: [...years].sort((a, b) => a - b), sourceWords: combinedWords };
}

function selectModelVariants(
  index: FastSearchIndex,
  model: FastModel,
  year: number | undefined,
  sourceIdx: number | undefined,
): SelectedModelVariant[] {
  const { store } = index;
  const { raw, wordsPerSourceSet, sourceSetWords } = store;
  const variantsByYear = new Map<number, SelectedModelVariant>();

  const addYear = (rowYear: number, g: number, ssIdx: number) => {
    const ssBase = ssIdx * wordsPerSourceSet;
    const firstSrc = raw.sourceSets[ssIdx]![0] ?? Number.MAX_SAFE_INTEGER;
    const existing = variantsByYear.get(rowYear);
    if (!existing) {
      const words = new Uint32Array(wordsPerSourceSet);
      for (let w = 0; w < wordsPerSourceSet; w++) words[w] = sourceSetWords[ssBase + w]!;
      variantsByYear.set(rowYear, {
        year: rowYear,
        modelId: raw.modelIds[g]!,
        modelName: raw.modelNames[raw.nameIdx[g]!]!,
        firstSourceIndex: firstSrc,
        sourceWords: words,
      });
      return;
    }

    const combinedWords = new Uint32Array(wordsPerSourceSet);
    for (let w = 0; w < wordsPerSourceSet; w++) {
      combinedWords[w] = existing.sourceWords[w]! | sourceSetWords[ssBase + w]!;
    }
    const candidate: SelectedModelVariant = {
      year: rowYear,
      modelId: raw.modelIds[g]!,
      modelName: raw.modelNames[raw.nameIdx[g]!]!,
      firstSourceIndex: firstSrc,
      sourceWords: combinedWords,
    };
    const preferred = compareRepresentativeVariants(candidate, existing) < 0 ? candidate : existing;
    variantsByYear.set(rowYear, {
      ...preferred,
      firstSourceIndex: Math.min(existing.firstSourceIndex, firstSrc),
      sourceWords: combinedWords,
    });
  };

  for (let i = 0; i < model.groupIds.length; i++) {
    const g = model.groupIds[i]!;
    const ssIdx = raw.sourceSetIdx[g]!;
    if (sourceIdx != null && !store.sourceSetHas(ssIdx, sourceIdx)) continue;
    if (year != null) {
      if (store.groupHasYear(g, year)) addYear(year, g, ssIdx);
    } else {
      const rFrom = raw.rangeOffset[g]!;
      const rTo = raw.rangeOffset[g + 1]!;
      for (let r = rFrom; r < rTo; r++) {
        const start = raw.rangeStart[r]!;
        const len = raw.rangeLen[r]!;
        for (let k = 0; k < len; k++) addYear(start + k, g, ssIdx);
      }
    }
  }

  return [...variantsByYear.values()].sort((left, right) => left.year - right.year);
}

function compareRepresentativeVariants(
  left: SelectedModelVariant,
  right: SelectedModelVariant,
): number {
  return (
    left.firstSourceIndex - right.firstSourceIndex ||
    displayNameRank(left.modelName) - displayNameRank(right.modelName) ||
    left.modelName.length - right.modelName.length ||
    compareStrings(left.modelName, right.modelName) ||
    left.modelId - right.modelId
  );
}

function displayNameRank(value: string): number {
  return /[a-z]/.test(value) && /[A-Z]/.test(value) ? 0 : 1;
}

function sourceWordsToIds(store: ReturnType<typeof getCatalogStore>, words: Uint32Array): string[] {
  const out: string[] = [];
  const { sources } = store.raw;
  for (let i = 0; i < sources.length; i++) {
    if ((words[i >>> 5]! & (1 << (i & 31))) !== 0) out.push(sources[i]!.source_id);
  }
  return out;
}

function compareRankedResults(left: RankedResult, right: RankedResult): number {
  return (
    left.rank - right.rank ||
    left.interpretationRank - right.interpretationRank ||
    // A partial match says little about which completion was meant, so the more common one leads;
    // an exact match and a typo's edit distance are compared on closeness first.
    (left.rank === MATCH_RANK.exact || left.rank === MATCH_RANK.fuzzy
      ? 0
      : right.result.popularity - left.result.popularity) ||
    left.closeness - right.closeness ||
    (left.result.kind === right.result.kind ? 0 : left.result.kind === "make" ? -1 : 1) ||
    right.result.popularity - left.result.popularity ||
    compareStrings(left.result.makeName, right.result.makeName) ||
    compareStrings(
      left.result.kind === "model" ? left.result.modelName : "",
      right.result.kind === "model" ? right.result.modelName : "",
    ) ||
    (left.result.kind === "model" ? left.result.vehicleTypeId : 0) -
      (right.result.kind === "model" ? right.result.vehicleTypeId : 0) ||
    compareStrings(left.key, right.key)
  );
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
