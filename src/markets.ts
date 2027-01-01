import { getCatalogStore, type CatalogStore } from "./store";
import { reviewedMarketRows, type ReviewedMarkets } from "./reviewed-markets";
import graph from "./identity-data";
import marketData, { type MarketData } from "./market-data";
import type { IdentityGraph, VehicleIdentity } from "./identity";
export type { MarketData } from "./market-data";

/**
 * Where a catalog row was on the road: per ISO 3166-1 alpha-2 market, `listed`, `absent` or `unknown`.
 *
 * - `listed`: a source of that market holds the row, or another name of the row's model line (reviewed line
 *   linkage), within a year either way; or a reviewed row, a market-scoped identity or a reviewed offer
 *   names the market.
 * - `absent`: the make's line linkage is reviewed for the year, and a register complete for that market,
 *   vehicle type and the row's own year (and the year before) holds no name of the line within a year either
 *   way. A year after a register's last is `unknown`: it cannot know a model launched since.
 * - `unknown`: anything else. A make whose lines are not reviewed never answers `absent`.
 */
export type MarketAnswer = "listed" | "absent" | "unknown";

export interface RowMarketAnswer {
  market: string;
  answer: MarketAnswer;
  /**
   * What the answer rests on: source ids (the listing sources for `listed`, the complete registers consulted
   * for `absent`), `reviewed-offer:<id>` or `identity:<id>`. Empty for `unknown`.
   */
  evidence: string[];
  /** For `listed`: `row` when the row's own name was found, `line` when only another name of its line was. */
  via?: "row" | "line";
}

export interface RowMarketsQuery {
  makeId: number;
  modelId: number;
  year: number;
  /** Restrict to some markets; by default every market any bundled evidence names. */
  markets?: readonly string[];
}

export interface IsOfferedInQuery {
  makeId: number;
  modelId: number;
  year: number;
  market: string;
}

export interface MarketLineCoverage {
  makeId: number;
  makeName: string;
  /** Model years in which `absent` may be answered for the make. */
  yearFrom: number;
  yearTo: number;
  reviewedAt: string;
}

export interface MarketCoverage {
  /** Makes whose line linkage is reviewed. Every other make answers `listed` or `unknown`, never `absent`. */
  reviewedMakes: MarketLineCoverage[];
  /** The markets any bundled evidence names, sorted. */
  markets: string[];
  /** The registers that can answer `absent`, with their markets, years and vehicle types. */
  completeSources: { sourceId: string; markets: string[]; yearFrom: number; yearTo: number; vehicleTypeIds: number[] }[];
  /** Reviewed offers for markets without a register. */
  offers: { id: string; makeId: number; modelNames: string[]; yearFrom: number; yearTo: number; markets: string[] }[];
}

interface MarketSource {
  source_id: string;
  year_to: number;
  markets?: string[];
  row_markets?: boolean;
  complete_from?: number;
  complete_to?: number;
  complete_vehicle_type_ids?: number[];
}

interface Catalog {
  makes: { make_id: number; make_name: string }[];
  modelNames: string[];
  models: readonly (readonly number[])[];
  sources: MarketSource[];
  reviewedMarkets?: ReviewedMarkets;
}

/** A register's year is a year of manufacture or first registration, a model year runs ahead of it. */
export const MARKET_YEAR_TOLERANCE = 1;

const compact = (name: string) => name.normalize("NFKD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, "");

/** Build an answerer over a catalog, its market data and an identity graph (tests use fixtures). */
export function createMarketAnswerer(catalog: Catalog, markets: MarketData, identities: Pick<IdentityGraph, "identities" | "catalogLinks">) {
  const rowsByMake = new Map<number, (readonly number[])[]>();
  for (const row of catalog.models) {
    const list = rowsByMake.get(row[1]) ?? [];
    list.push(row);
    rowsByMake.set(row[1], list);
  }
  const marketMask = new Map<string, number>();
  for (const [index, source] of catalog.sources.entries()) {
    for (const market of source.markets ?? []) marketMask.set(market, (marketMask.get(market) ?? 0) | 2 ** index);
  }
  // Reviewed rows: the market each was evidenced for.
  const reviewedRow = new Map<readonly number[], readonly string[]>();
  const mask = catalog.reviewedMarkets;
  if (mask) for (const [row, listed] of reviewedMarketRows(mask)) reviewedRow.set(catalog.models[row], listed);
  // Market-scoped identities: a row linked to an identity whose chain names markets is listed there.
  const nodes = new Map(identities.identities.map((n) => [n.id, n]));
  const scopedRow = new Map<string, { markets: string[]; identityId: string }[]>();
  for (const link of identities.catalogLinks) {
    if (link.relation === "offered-on") continue;
    const chain: VehicleIdentity[] = [];
    for (let node = nodes.get(link.identityId); node && !chain.includes(node); node = node.parentId ? nodes.get(node.parentId) : undefined) chain.push(node);
    // A dating scope (`marketBasis: "registers"`) limits where the dates apply; it is no evidence of a sale.
    if (chain.some((n) => n.markets?.length && n.marketBasis === "registers")) continue;
    const scoped = chain.filter((n) => n.markets?.length);
    if (!scoped.length) continue;
    const allowed = scoped.reduce<string[]>((acc, n) => acc.filter((m) => n.markets!.includes(m)), [...scoped[0].markets!]);
    if (!allowed.length) continue;
    const key = `${link.year}:${link.makeId}:${link.modelId}`;
    const list = scopedRow.get(key) ?? [];
    list.push({ markets: allowed, identityId: link.identityId });
    scopedRow.set(key, list);
  }
  // Reviewed line linkage: name index → the name indexes of its line, per make.
  const lineOf = new Map<string, readonly number[]>();
  for (const [makeId, ...names] of markets.lines) for (const name of names) lineOf.set(`${makeId}:${name}`, names);
  const reviewed = new Map(markets.reviewedMakes.map(([makeId, from, to, at]) => [makeId, { from, to, at }]));
  // Names a reviewed make gained after its review: not reviewed, so never absent.
  const pending = new Set(markets.pending.flatMap(([makeId, ...names]) => names.map((n) => `${makeId}:${n}`)));
  const offers = markets.offers.map(([id, makeId, from, to, marketList, ...names]) => ({ id, makeId, from, to, markets: marketList.split(","), names: new Set(names) }));
  const complete = catalog.sources
    .map((source, index) => ({ source, index }))
    .filter(({ source }) => source.complete_from !== undefined && (source.markets?.length ?? 0) > 0);
  const allMarkets = [...new Set([
    ...catalog.sources.flatMap((s) => s.markets ?? []),
    ...(mask?.sets.flat() ?? []),
    ...[...scopedRow.values()].flat().flatMap((s) => s.markets),
    ...offers.flatMap((o) => o.markets),
  ])].sort();
  const compactCache = new Map<number, string>();
  const compactName = (index: number) => {
    let value = compactCache.get(index);
    if (value === undefined) compactCache.set(index, (value = compact(catalog.modelNames[index])));
    return value;
  };

  function answer(query: RowMarketsQuery): RowMarketAnswer[] | null {
    const { makeId, modelId, year } = query;
    const makeRows = rowsByMake.get(makeId) ?? [];
    const own = makeRows.filter((r) => r[2] === modelId && r[0] === year);
    if (!own.length) return null;
    const ownNames = new Set(own.map((r) => r[3]));
    // The row's names: its own, the same name up to spaces and punctuation, and its reviewed line.
    const ownCompact = new Set([...ownNames].map(compactName));
    const lineNames = new Set<number>();
    for (const name of ownNames) for (const other of lineOf.get(`${makeId}:${name}`) ?? []) lineNames.add(other);
    const near = makeRows.filter((r) => Math.abs(r[0] - year) <= MARKET_YEAR_TOLERANCE);
    const sameName = (r: readonly number[]) => ownNames.has(r[3]) || ownCompact.has(compactName(r[3]));
    const rowCandidates = near.filter(sameName);
    const lineCandidates = near.filter((r) => !sameName(r) && lineNames.has(r[3]));
    const types = new Set(own.map((r) => r[4]));
    const review = [...ownNames].some((n) => pending.has(`${makeId}:${n}`)) ? undefined : reviewed.get(makeId);
    const wanted = query.markets ?? allMarkets;
    return wanted.map((market) => {
      for (const [via, rows] of [["row", rowCandidates], ["line", lineCandidates]] as const) {
        const evidence = new Set<string>();
        const sourceMask = marketMask.get(market) ?? 0;
        for (const r of rows) {
          if (r[5] & sourceMask) for (const [i, s] of catalog.sources.entries()) if (r[5] & sourceMask & 2 ** i) evidence.add(s.source_id);
          if (reviewedRow.get(r)?.includes(market)) for (const [i, s] of catalog.sources.entries()) if (r[5] & 2 ** i && s.row_markets) evidence.add(s.source_id);
          for (const scoped of scopedRow.get(`${r[0]}:${r[1]}:${r[2]}`) ?? []) if (scoped.markets.includes(market)) evidence.add(`identity:${scoped.identityId}`);
        }
        // Reviewed offers are dated by the row's own year, with no tolerance.
        if (via === "row") for (const offer of offers) {
          if (offer.makeId === makeId && offer.markets.includes(market) && year >= offer.from && year <= offer.to && [...ownNames].some((n) => offer.names.has(n))) evidence.add(`reviewed-offer:${offer.id}`);
        }
        if (evidence.size) return { market, answer: "listed" as const, evidence: [...evidence].sort(), via };
      }
      if (review && year >= review.from && year <= review.to) {
        const registers = complete.filter(({ source }) =>
          source.markets!.includes(market) &&
          year - MARKET_YEAR_TOLERANCE >= source.complete_from! &&
          year <= (source.complete_to ?? source.year_to) &&
          [...types].some((t) => source.complete_vehicle_type_ids!.includes(t)));
        if (registers.length) return { market, answer: "absent" as const, evidence: registers.map(({ source }) => source.source_id) };
      }
      return { market, answer: "unknown" as const, evidence: [] };
    });
  }

  function coverage(): MarketCoverage {
    const makeName = new Map(catalog.makes.map((m) => [m.make_id, m.make_name]));
    return {
      reviewedMakes: markets.reviewedMakes.map(([makeId, yearFrom, yearTo, reviewedAt]) => ({ makeId, makeName: makeName.get(makeId) ?? "", yearFrom, yearTo, reviewedAt })),
      markets: allMarkets,
      completeSources: complete.map(({ source }) => ({ sourceId: source.source_id, markets: [...source.markets!], yearFrom: source.complete_from!, yearTo: source.complete_to ?? source.year_to, vehicleTypeIds: [...source.complete_vehicle_type_ids!] })),
      offers: offers.map((o) => ({ id: o.id, makeId: o.makeId, modelNames: [...o.names].map((n) => catalog.modelNames[n]), yearFrom: o.from, yearTo: o.to, markets: [...o.markets] })),
    };
  }
  return { answer, coverage };
}

/**
 * Store-backed answerer used by the bundled exports so market lookups never materialize `data.models`
 * and work with any number of sources (>30).
 */
function createStoreMarketAnswerer(store: CatalogStore, markets: MarketData, identities: Pick<IdentityGraph, "identities" | "catalogLinks">) {
  const { raw, typeIds } = store;
  const marketSourceIndices = new Map<string, number[]>();
  for (const [index, source] of raw.sources.entries()) {
    for (const market of source.markets ?? []) {
      const list = marketSourceIndices.get(market);
      if (list) list.push(index);
      else marketSourceIndices.set(market, [index]);
    }
  }
  const marketMasks = new Map<string, { mask: Uint32Array; indices: number[] }>();
  for (const [market, indices] of marketSourceIndices) {
    marketMasks.set(market, { mask: store.makeSourceMaskWords(indices), indices });
  }
  const rowMarketSourceIndices = raw.sources
    .map((s, i) => (s.row_markets ? i : -1))
    .filter((i) => i >= 0);

  const nodes = new Map(identities.identities.map((n) => [n.id, n]));
  const scopedRow = new Map<string, { markets: string[]; identityId: string }[]>();
  for (const link of identities.catalogLinks) {
    if (link.relation === "offered-on") continue;
    const chain: VehicleIdentity[] = [];
    for (let node = nodes.get(link.identityId); node && !chain.includes(node); node = node.parentId ? nodes.get(node.parentId) : undefined) chain.push(node);
    if (chain.some((n) => n.markets?.length && n.marketBasis === "registers")) continue;
    const scoped = chain.filter((n) => n.markets?.length);
    if (!scoped.length) continue;
    const allowed = scoped.reduce<string[]>((acc, n) => acc.filter((m) => n.markets!.includes(m)), [...scoped[0]!.markets!]);
    if (!allowed.length) continue;
    const key = `${link.year}:${link.makeId}:${link.modelId}`;
    const list = scopedRow.get(key) ?? [];
    list.push({ markets: allowed, identityId: link.identityId });
    scopedRow.set(key, list);
  }

  const lineOf = new Map<string, readonly number[]>();
  for (const [makeId, ...names] of markets.lines) for (const name of names) lineOf.set(`${makeId}:${name}`, names);
  const reviewed = new Map(markets.reviewedMakes.map(([makeId, from, to, at]) => [makeId, { from, to, at }]));
  const pending = new Set(markets.pending.flatMap(([makeId, ...names]) => names.map((n) => `${makeId}:${n}`)));
  const offers = markets.offers.map(([id, makeId, from, to, marketList, ...names]) => ({ id, makeId, from, to, markets: marketList.split(","), names: new Set(names) }));
  const complete = raw.sources
    .map((source, index) => ({ source, index }))
    .filter(({ source }) => source.complete_from !== undefined && (source.markets?.length ?? 0) > 0);
  const allMarkets = [...new Set([
    ...raw.sources.flatMap((s) => s.markets ?? []),
    ...raw.reviewedMarketSets.flat(),
    ...[...scopedRow.values()].flat().flatMap((s) => s.markets),
    ...offers.flatMap((o) => o.markets),
  ])].sort();

  const compactCache = new Map<number, string>();
  const compactName = (index: number) => {
    let value = compactCache.get(index);
    if (value === undefined) compactCache.set(index, (value = compact(raw.modelNames[index]!)));
    return value;
  };

  function answer(query: RowMarketsQuery): RowMarketAnswer[] | null {
    const { makeId, modelId, year } = query;
    const mIdx = store.makeIdxById.get(makeId);
    if (mIdx === undefined) return null;
    const gFrom = raw.makeOffsets[mIdx]!;
    const gTo = raw.makeOffsets[mIdx + 1]!;

    const ownNames = new Set<number>();
    const types = new Set<number>();
    for (let g = gFrom; g < gTo; g++) {
      if (raw.modelIds[g] !== modelId || !store.groupHasYear(g, year)) continue;
      ownNames.add(raw.nameIdx[g]!);
      types.add(typeIds[raw.typeIdx[g]!]!);
    }
    if (!ownNames.size) return null;

    const ownCompact = new Set([...ownNames].map(compactName));
    const lineNames = new Set<number>();
    for (const name of ownNames) for (const other of lineOf.get(`${makeId}:${name}`) ?? []) lineNames.add(other);

    type NearEntry = { g: number; year: number };
    const rowCandidates: NearEntry[] = [];
    const lineCandidates: NearEntry[] = [];
    for (let g = gFrom; g < gTo; g++) {
      const ni = raw.nameIdx[g]!;
      const isRow = ownNames.has(ni) || ownCompact.has(compactName(ni));
      const isLine = !isRow && lineNames.has(ni);
      if (!isRow && !isLine) continue;
      for (let y = year - MARKET_YEAR_TOLERANCE; y <= year + MARKET_YEAR_TOLERANCE; y++) {
        if (!store.groupHasYear(g, y)) continue;
        if (isRow) rowCandidates.push({ g, year: y });
        else lineCandidates.push({ g, year: y });
      }
    }

    const review = [...ownNames].some((n) => pending.has(`${makeId}:${n}`)) ? undefined : reviewed.get(makeId);
    const wanted = query.markets ?? allMarkets;
    return wanted.map((market) => {
      const mInfo = marketMasks.get(market);
      for (const [via, entries] of [["row", rowCandidates], ["line", lineCandidates]] as const) {
        const evidence = new Set<string>();
        for (const { g, year: y } of entries) {
          const ssIdx = raw.sourceSetIdx[g]!;
          if (mInfo && store.sourceSetMatchesMask(ssIdx, mInfo.mask)) {
            for (const sIdx of mInfo.indices) {
              if (store.sourceSetHas(ssIdx, sIdx)) evidence.add(raw.sources[sIdx]!.source_id);
            }
          }
          if (store.reviewedMarketsOfGroup(g)?.includes(market)) {
            for (const sIdx of rowMarketSourceIndices) {
              if (store.sourceSetHas(ssIdx, sIdx)) evidence.add(raw.sources[sIdx]!.source_id);
            }
          }
          for (const scoped of scopedRow.get(`${y}:${makeId}:${raw.modelIds[g]!}`) ?? []) {
            if (scoped.markets.includes(market)) evidence.add(`identity:${scoped.identityId}`);
          }
        }
        if (via === "row") {
          for (const offer of offers) {
            if (offer.makeId === makeId && offer.markets.includes(market) && year >= offer.from && year <= offer.to && [...ownNames].some((n) => offer.names.has(n))) {
              evidence.add(`reviewed-offer:${offer.id}`);
            }
          }
        }
        if (evidence.size) return { market, answer: "listed" as const, evidence: [...evidence].sort(), via };
      }
      if (review && year >= review.from && year <= review.to) {
        const registers = complete.filter(({ source }) =>
          source.markets!.includes(market) &&
          year - MARKET_YEAR_TOLERANCE >= source.complete_from! &&
          year <= (source.complete_to ?? source.year_to) &&
          [...types].some((t) => source.complete_vehicle_type_ids!.includes(t)));
        if (registers.length) return { market, answer: "absent" as const, evidence: registers.map(({ source }) => source.source_id) };
      }
      return { market, answer: "unknown" as const, evidence: [] };
    });
  }

  function coverage(): MarketCoverage {
    return {
      reviewedMakes: markets.reviewedMakes.map(([makeId, yearFrom, yearTo, reviewedAt]) => ({ makeId, makeName: store.makeNameById.get(makeId) ?? "", yearFrom, yearTo, reviewedAt })),
      markets: allMarkets,
      completeSources: complete.map(({ source }) => ({ sourceId: source.source_id, markets: [...source.markets!], yearFrom: source.complete_from!, yearTo: source.complete_to ?? source.year_to, vehicleTypeIds: [...source.complete_vehicle_type_ids!] })),
      offers: offers.map((o) => ({ id: o.id, makeId: o.makeId, modelNames: [...o.names].map((n) => raw.modelNames[n]!), yearFrom: o.from, yearTo: o.to, markets: [...o.markets] })),
    };
  }
  return { answer, coverage };
}

let answerer: ReturnType<typeof createStoreMarketAnswerer> | undefined;
const bundled = () => (answerer ??= createStoreMarketAnswerer(getCatalogStore(), marketData, graph));

/**
 * Per market, whether a catalog row (make, model, year) was on the road there: `listed`, `absent` or
 * `unknown`, with the evidence. `null` when the catalog has no such row.
 */
export function getRowMarkets(query: RowMarketsQuery): RowMarketAnswer[] | null {
  return bundled().answer(query);
}

/** `listed`, `absent` or `unknown` for one market; `unknown` when the catalog has no such row. */
export function isOfferedIn(query: IsOfferedInQuery): MarketAnswer {
  return bundled().answer({ ...query, markets: [query.market] })?.[0]?.answer ?? "unknown";
}

/** Which makes have reviewed line linkage, which registers can answer `absent`, and the reviewed offers. */
export function getMarketCoverage(): MarketCoverage {
  return bundled().coverage();
}
