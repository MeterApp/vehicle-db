import { describe, expect, it } from "vitest";
import data from "./data";
import { buildSearchIndex, normalizeSearchText, type SearchIndex, type SearchText } from "./search-index";
import { tokenPrefixCloseness } from "./search-token";
import { allowedEdits, editDistance, typoTokenDistance } from "./search-typo";
import {
  searchVehicles,
  type SearchVehiclesOptions,
  type VehicleSearchMatchKind,
  type VehicleSearchResult,
} from "./search";

/**
 * Exact pre-index brute-force reference implementation over `buildSearchIndex()`,
 * used to verify that `FastSearchIndex` returns 100% identical results across all match kinds.
 */
function referenceSearch(
  index: SearchIndex,
  query: string,
  options: SearchVehiclesOptions = {},
): VehicleSearchResult[] {
  const MATCH_RANK: Record<VehicleSearchMatchKind, number> = {
    exact: 0,
    prefix: 1,
    token: 2,
    contains: 3,
    fuzzy: 4,
  };
  const sourceMaskById = new Map(data.sources.map((s, i) => [s.source_id, 2 ** i]));
  const getSourceIds = (mask: number) =>
    data.sources.filter((_, i) => (mask & 2 ** i) !== 0).map((s) => s.source_id);
  const firstSrc = (mask: number) => {
    for (let i = 0; i < data.sources.length; i++) if ((mask & 2 ** i) !== 0) return i;
    return Number.MAX_SAFE_INTEGER;
  };
  const cmpStr = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const displayRank = (v: string) => (/[a-z]/.test(v) && /[A-Z]/.test(v) ? 0 : 1);

  if (options.year != null && !Number.isInteger(options.year)) return [];
  const fullText = normalizeSearchText(query);
  if (fullText.spaced.length === 0) return [];
  const detectedYears = [...query.matchAll(/\b(?:19|20)\d{2}\b/g)].map((m) => Number(m[0]));
  const uniqueYears = [...new Set(detectedYears)];
  if (fullText.tokens.length > 0 && fullText.tokens.every((t) => uniqueYears.includes(Number(t)))) return [];
  const parsedQueries = [{ text: fullText, year: options.year, interpretationRank: 0 }];
  for (const y of options.year == null ? uniqueYears : uniqueYears.filter((v) => v === options.year)) {
    const text = normalizeSearchText(query.replace(new RegExp(`\\b${y}\\b`, "g"), " "));
    if (text.spaced.length > 0) parsedQueries.push({ text, year: options.year ?? y, interpretationRank: 1 });
  }

  const sourceMask = options.sourceId == null ? undefined : sourceMaskById.get(options.sourceId);
  if (options.sourceId != null && sourceMask == null) return [];
  const limit = options.limit == null ? 10 : Math.min(100, Math.max(0, Math.floor(options.limit)));
  if (limit === 0) return [];

  const nonFuzzy = (q: SearchText, t: SearchText) => {
    if (q.spaced === t.spaced || q.compact === t.compact) return { kind: "exact" as const, rank: 0, closeness: 0 };
    if (t.spaced.startsWith(q.spaced) || t.compact.startsWith(q.compact)) {
      return { kind: "prefix" as const, rank: 1, closeness: Math.max(0, t.compact.length - q.compact.length) };
    }
    const tc = tokenPrefixCloseness(q.tokens, t.tokens);
    if (tc != null) return { kind: "token" as const, rank: 2, closeness: tc };
    const si = t.spaced.indexOf(q.spaced);
    const ci = t.compact.indexOf(q.compact);
    if (si >= 0 || ci >= 0) {
      const idx = Math.min(si < 0 ? Number.MAX_SAFE_INTEGER : si, ci < 0 ? Number.MAX_SAFE_INTEGER : ci);
      return { kind: "contains" as const, rank: 3, closeness: idx + t.compact.length - q.compact.length };
    }
    return undefined;
  };
  const fuzzy = (q: SearchText, t: SearchText) => {
    const fl = allowedEdits(q.compact.length);
    if (fl > 0 && Math.abs(q.compact.length - t.compact.length) <= fl) {
      const d = editDistance(q.compact, t.compact, fl);
      if (d <= fl) return { kind: "fuzzy" as const, rank: 4, closeness: d };
    }
    const td = typoTokenDistance(q.tokens, t.tokens);
    return td == null ? undefined : { kind: "fuzzy" as const, rank: 4, closeness: td };
  };
  const matchForms = (q: SearchText, forms: SearchText[], fuzzyOnly: boolean) => {
    let best: { kind: VehicleSearchMatchKind; rank: number; closeness: number } | undefined;
    for (const f of forms) {
      const m = fuzzyOnly ? fuzzy(q, f) : nonFuzzy(q, f);
      if (m && (!best || m.rank < best.rank || (m.rank === best.rank && m.closeness < best.closeness))) best = m;
    }
    return best;
  };

  type Ranked = { key: string; result: VehicleSearchResult; rank: number; interpretationRank: number; closeness: number };
  const cmpRanked = (l: Ranked, r: Ranked) =>
    l.rank - r.rank ||
    l.interpretationRank - r.interpretationRank ||
    (l.rank === MATCH_RANK.exact || l.rank === MATCH_RANK.fuzzy ? 0 : r.result.popularity - l.result.popularity) ||
    l.closeness - r.closeness ||
    (l.result.kind === r.result.kind ? 0 : l.result.kind === "make" ? -1 : 1) ||
    r.result.popularity - l.result.popularity ||
    cmpStr(l.result.makeName, r.result.makeName) ||
    cmpStr(l.result.kind === "model" ? l.result.modelName : "", r.result.kind === "model" ? r.result.modelName : "") ||
    (l.result.kind === "model" ? l.result.vehicleTypeId : 0) - (r.result.kind === "model" ? r.result.vehicleTypeId : 0) ||
    cmpStr(l.key, r.key);

  const collect = (fuzzyOnly: boolean) => {
    const out = new Map<string, Ranked>();
    for (const parsed of parsedQueries) {
      const included = new Set<string>();
      for (const make of index.makes) {
        const key = `make\0${make.makeId}`;
        if (included.has(key)) continue;
        const m = matchForms(parsed.text, make.forms, fuzzyOnly);
        if (!m || (fuzzyOnly && m.kind !== "fuzzy")) continue;
        const yrs = new Set<number>();
        let mask = 0;
        for (const r of make.rows) {
          if (parsed.year != null && r.year !== parsed.year) continue;
          if (options.vehicleTypeId != null && r.vehicleTypeId !== options.vehicleTypeId) continue;
          if (sourceMask != null && (r.sourceMask & sourceMask) === 0) continue;
          yrs.add(r.year);
          mask |= r.sourceMask;
        }
        if (yrs.size === 0) continue;
        included.add(key);
        const item: Ranked = {
          key,
          rank: m.rank,
          interpretationRank: parsed.interpretationRank,
          closeness: m.closeness,
          result: {
            kind: "make",
            makeId: make.makeId,
            makeName: make.makeName,
            years: [...yrs].sort((a, b) => a - b),
            sourceIds: getSourceIds(mask),
            matchKind: m.kind,
            popularity: make.popularity,
          },
        };
        const prev = out.get(key);
        if (!prev || cmpRanked(item, prev) < 0) out.set(key, item);
      }

      const makeMatches = new Map<SearchText[], ReturnType<typeof matchForms>>();
      for (const model of index.models) {
        if (options.vehicleTypeId != null && model.vehicleTypeId !== options.vehicleTypeId) continue;
        let m = matchForms(parsed.text, model.modelForms, fuzzyOnly);
        if (!m) {
          if (!makeMatches.has(model.makeForms)) makeMatches.set(model.makeForms, matchForms(parsed.text, model.makeForms, fuzzyOnly));
          if (!makeMatches.get(model.makeForms)) m = matchForms(parsed.text, model.combinedForms, fuzzyOnly);
        }
        if (!m || (fuzzyOnly && m.kind !== "fuzzy")) continue;
        const key = `model\0${model.makeId}\0${model.modelForms[0]!.compact}\0${model.vehicleTypeId}`;
        if (included.has(key)) continue;

        type V = { year: number; modelId: number; modelName: string; sourceMask: number; sourceIds: string[] };
        const byYear = new Map<number, V>();
        const cmpVar = (a: V, b: V) =>
          firstSrc(a.sourceMask) - firstSrc(b.sourceMask) ||
          displayRank(a.modelName) - displayRank(b.modelName) ||
          a.modelName.length - b.modelName.length ||
          cmpStr(a.modelName, b.modelName) ||
          a.modelId - b.modelId;

        for (const r of model.rows) {
          if (parsed.year != null && r[0] !== parsed.year) continue;
          if (sourceMask != null && (r[5] & sourceMask) === 0) continue;
          const cand: V = { year: r[0], modelId: r[2], modelName: data.modelNames[r[3]]!, sourceMask: r[5], sourceIds: getSourceIds(r[5]) };
          const ex = byYear.get(r[0]);
          if (!ex) byYear.set(r[0], cand);
          else {
            const mask = ex.sourceMask | r[5];
            const pref = cmpVar(cand, ex) < 0 ? cand : ex;
            byYear.set(r[0], { ...pref, sourceMask: mask, sourceIds: getSourceIds(mask) });
          }
        }
        if (byYear.size === 0) continue;
        const variants = [...byYear.values()].sort((a, b) => a.year - b.year);
        const rep = variants.reduce((b, v) => (cmpVar(v, b) < 0 ? v : b));
        const combMask = variants.reduce((acc, v) => acc | v.sourceMask, 0);
        included.add(key);
        const item: Ranked = {
          key,
          rank: m.rank,
          interpretationRank: parsed.interpretationRank,
          closeness: m.closeness,
          result: {
            kind: "model",
            makeId: model.makeId,
            makeName: model.makeName,
            modelName: rep.modelName,
            vehicleTypeId: model.vehicleTypeId,
            vehicleTypeName: model.vehicleTypeName,
            years: variants.map((v) => v.year),
            sourceIds: getSourceIds(combMask),
            matchKind: m.kind,
            popularity: model.popularity,
            variants: variants.map(({ year, modelId, sourceIds }) => ({ year, modelId, sourceIds })),
          },
        };
        const prev = out.get(key);
        if (!prev || cmpRanked(item, prev) < 0) out.set(key, item);
      }
    }
    if ([...out.values()].some((r) => r.interpretationRank === 0)) {
      for (const [k, v] of out) if (v.interpretationRank > 0) out.delete(k);
    }
    return out;
  };

  let results = collect(false);
  if (options.fuzzy !== false && results.size === 0) results = collect(true);
  return [...results.values()].sort(cmpRanked).slice(0, limit).map((r) => r.result);
}

describe("FastSearchIndex differential equivalence", () => {
  const refIndex = buildSearchIndex();

  const queries: [string, SearchVehiclesOptions?][] = [
    // 1-char, 2-char, prefix, exact
    ["a", { limit: 15 }],
    ["3", { limit: 15 }],
    ["to", { limit: 15 }],
    ["vw", { limit: 15 }],
    ["civ", { limit: 15 }],
    ["gol", { vehicleTypeId: 2, limit: 15 }],
    ["toyota", { limit: 10 }],
    ["camry", { limit: 10 }],
    ["f150", { limit: 15 }],
    ["f-150", { limit: 15 }],
    ["crv", { limit: 15 }],
    ["cr-v", { limit: 15 }],
    ["03+", { limit: 10 }],
    // Multi-token, reversed order, aliases
    ["2020 toy cam", { sourceId: "nhtsa-vpic", vehicleTypeId: 2 }],
    ["camry toyota 2020", { sourceId: "nhtsa-vpic", vehicleTypeId: 2 }],
    ["vw golf gti", { limit: 15 }],
    ["chevy silverado 1500", { limit: 15 }],
    ["merc c class", { limit: 15 }],
    ["beemer 3 series touring", { limit: 15 }],
    ["hero motocorp splendor", { limit: 10 }],
    ["maruti suzuki ciaz", { limit: 10 }],
    ["2024 bmw 4 series gran coupe", { limit: 10 }],
    // Numeric models & year disambiguation
    ["peugeot 2008", { sourceId: "uk-dft-vehicle-licensing", vehicleTypeId: 2 }],
    ["2020 peugeot 2008", { sourceId: "uk-dft-vehicle-licensing", vehicleTypeId: 2 }],
    ["2024", {}],
    // Combined no-space & boundary-straddling substrings
    ["toyotacamry", { limit: 10 }],
    ["yotacam", { limit: 10 }],
    ["hondacivic", { limit: 10 }],
    ["fordmustang", { limit: 10 }],
    ["bmwm3", { limit: 10 }],
    ["audir8", { limit: 10 }],
    // Substring contains
    ["cruiser", { limit: 15 }],
    ["sportback", { limit: 15 }],
    ["convertible", { year: 2022, limit: 15 }],
    // Fuzzy 1-edit, 2-edit, transpositions, combined fuzzy, multi-token fuzzy
    ["cmary", { limit: 10 }],
    ["toyot camryy", { limit: 10 }],
    ["toyotacamryy", { limit: 10 }],
    ["volkswagn passatt", { limit: 10 }],
    ["porshe cayenne", { limit: 10 }],
    ["lambrghini hurcan", { limit: 10 }],
    ["rivain r1s", { limit: 10 }],
    ["glof", { limit: 10 }],
    ["acrd", { limit: 10 }],
    ["2024 subru outbck", { limit: 10 }],
    ["zzzznotavehicle999", { limit: 10 }],
    ["toyot camryy", { fuzzy: false }],
  ];

  it.each(queries)("matches brute-force reference identically for %j (%j)", (query, options) => {
    expect(searchVehicles(query, options)).toEqual(referenceSearch(refIndex, query, options));
  });
});
