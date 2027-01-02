import { getCatalogStore, type CatalogStore } from "./store";
import { reviewedMarketRows, type ReviewedMarkets } from "./reviewed-markets";
import graph from "./identity-data";
import {
  normalizeIdentityText as norm,
  scopeMatches,
  type IdentityGraph,
  type IdentityKind,
  type ScopeContext,
  type VehicleIdentity,
  type VisualCompatibility,
} from "./identity";

export type { IdentityGraph, VehicleIdentity } from "./identity";

export interface ResolveVehicleOptions extends ScopeContext {
  makeId?: number;
  vehicleTypeId?: number;
  sourceId?: string;
  /** Default catalog. Rendering consumers should request visual depth. */
  depth?: "catalog" | IdentityKind;
}

export interface ResolvedCatalogSelection {
  year: number;
  makeId: number;
  modelId: number;
  modelName: string;
  vehicleTypeId: number;
  sourceIds: string[];
}

export interface VehicleResolutionCandidate {
  identityId?: string;
  depth: "catalog" | IdentityKind;
  lineage: Partial<Record<IdentityKind, string>>;
  catalogSelections: ResolvedCatalogSelection[];
  visualIdentityIds: string[];
  evidenceIds: string[];
}

export type VehicleResolutionStatus =
  | "MATCHED"
  | "UNKNOWN_MAKE"
  | "UNKNOWN_MODEL"
  | "UNRESOLVED_TOKENS"
  | "GENERATION_UNRESOLVED"
  | "AMBIGUOUS"
  | "YEAR_UNVERIFIED"
  | "SCOPE_UNVERIFIED"
  | "KNOWN_DERIVATIVE_UNSUPPORTED"
  | "INVALID_INPUT";

/**
 * With `market`: `scoped` when the match rests on evidence for that market (a reviewed row of that market, or an
 * identity whose scope names it); `unscoped` when it rests only on identities or rows with no market scope,
 * which match under any market (the Tesla Cybertruck "matches" in AU). Absent without `market`.
 */
export type MarketEvidence = "scoped" | "unscoped";

export type VehicleResolution =
  | {
      status: "MATCHED";
      selection: VehicleResolutionCandidate;
      candidates: VehicleResolutionCandidate[];
      unresolvedTokens: string[];
      revision: string;
      marketEvidence?: MarketEvidence;
    }
  | {
      status: Exclude<VehicleResolutionStatus, "MATCHED">;
      candidates: VehicleResolutionCandidate[];
      unresolvedTokens: string[];
      revision: string;
    };

interface Catalog {
  makes: { make_id: number; make_name: string }[];
  modelNames: string[];
  models: readonly (readonly number[])[];
  sources: { source_id: string }[];
  /** Markets the reviewed manufacturer rows were evidenced for. */
  reviewedMarkets?: ReviewedMarkets;
}

/** Uniform internal row adapter so both `CatalogStore` (binary) and fixture `Catalog` share one O(1)-indexed engine. */
interface ResolverRow {
  year: number;
  makeId: number;
  modelId: number;
  nameIdx: number;
  modelName: string;
  normName: string;
  vehicleTypeId: number;
  hasSource(sourceIndex: number): boolean;
  sourceIds(): string[];
  reviewedMarkets?: readonly string[];
}

interface CatalogAdapter {
  makes: readonly { make_id: number; make_name: string }[];
  hasMake(makeId: number): boolean;
  sourceIndex(sourceId: string): number;
  /** Lazily indexed rows for one make, by exact normalized model name and full list of distinct names. */
  makeIndex(makeId: number): {
    byNormName: Map<string, ResolverRow[]>;
    distinctNames: string[];
    rowsByTuple(year: number | undefined, vehicleTypeId: number | undefined, sourceIndex: number | undefined, links: readonly { year: number; makeId: number; modelId: number; vehicleTypeId: number }[]): ResolverRow[];
  };
}

function adapterFromFixture(catalog: Catalog): CatalogAdapter {
  const byMake = new Map<number, (readonly number[])[]>();
  for (const r of catalog.models) {
    const list = byMake.get(r[1]!) ?? [];
    list.push(r);
    byMake.set(r[1]!, list);
  }
  const reviewed = new Map<readonly number[], readonly string[]>();
  if (catalog.reviewedMarkets) {
    for (const [row, listed] of reviewedMarketRows(catalog.reviewedMarkets)) {
      reviewed.set(catalog.models[row]!, listed);
    }
  }
  const normNames = catalog.modelNames.map(norm);
  const sourceIdxById = new Map(catalog.sources.map((s, i) => [s.source_id, i]));
  const cache = new Map<number, ReturnType<CatalogAdapter["makeIndex"]>>();

  return {
    makes: catalog.makes,
    hasMake: (id) => byMake.has(id),
    sourceIndex: (id) => sourceIdxById.get(id) ?? -1,
    makeIndex(makeId) {
      let cached = cache.get(makeId);
      if (cached) return cached;
      const rawRows = byMake.get(makeId) ?? [];
      const byNormName = new Map<string, ResolverRow[]>();
      const byKey = new Map<string, ResolverRow[]>();
      const distinct = new Set<string>();
      for (const r of rawRows) {
        const mask = r[5]!;
        const normName = normNames[r[3]!]!;
        const row: ResolverRow = {
          year: r[0]!,
          makeId: r[1]!,
          modelId: r[2]!,
          nameIdx: r[3]!,
          modelName: catalog.modelNames[r[3]!]!,
          normName,
          vehicleTypeId: r[4]!,
          hasSource: (i) => (mask & 2 ** i) !== 0,
          sourceIds: () => catalog.sources.filter((_, i) => (mask & 2 ** i) !== 0).map((s) => s.source_id),
          reviewedMarkets: reviewed.get(r),
        };
        distinct.add(normName);
        const list = byNormName.get(normName);
        if (list) list.push(row);
        else byNormName.set(normName, [row]);
        const tk = `${row.year}:${row.modelId}:${row.vehicleTypeId}`;
        const tlist = byKey.get(tk);
        if (tlist) tlist.push(row);
        else byKey.set(tk, [row]);
      }
      cached = {
        byNormName,
        distinctNames: [...distinct],
        rowsByTuple(year, vehicleTypeId, sourceIndex, links) {
          const seen = new Set<ResolverRow>();
          const out: ResolverRow[] = [];
          for (const l of links) {
            if (year !== undefined && l.year !== year) continue;
            if (vehicleTypeId !== undefined && l.vehicleTypeId !== vehicleTypeId) continue;
            for (const row of byKey.get(`${l.year}:${l.modelId}:${l.vehicleTypeId}`) ?? []) {
              if (sourceIndex !== undefined && !row.hasSource(sourceIndex)) continue;
              if (!seen.has(row)) {
                seen.add(row);
                out.push(row);
              }
            }
          }
          return out;
        },
      };
      cache.set(makeId, cached);
      return cached;
    },
  };
}

function adapterFromStore(store: CatalogStore): CatalogAdapter {
  const { raw, typeIds, sourceSetIds } = store;
  const normCache = new Map<number, string>();
  const getNorm = (ni: number) => {
    let v = normCache.get(ni);
    if (v === undefined) normCache.set(ni, (v = norm(raw.modelNames[ni]!)));
    return v;
  };
  const cache = new Map<number, ReturnType<CatalogAdapter["makeIndex"]>>();

  return {
    makes: raw.makes,
    hasMake(makeId) {
      const mIdx = store.makeIdxById.get(makeId);
      return mIdx !== undefined && raw.makeOffsets[mIdx]! < raw.makeOffsets[mIdx + 1]!;
    },
    sourceIndex: (id) => store.sourceIdxById.get(id) ?? -1,
    makeIndex(makeId) {
      let cached = cache.get(makeId);
      if (cached) return cached;
      const mIdx = store.makeIdxById.get(makeId);
      const byNormName = new Map<string, ResolverRow[]>();
      const byModelType = new Map<string, number[]>();
      const distinct = new Set<string>();

      if (mIdx !== undefined) {
        const gFrom = raw.makeOffsets[mIdx]!;
        const gTo = raw.makeOffsets[mIdx + 1]!;
        for (let g = gFrom; g < gTo; g++) {
          const ni = raw.nameIdx[g]!;
          const modelName = raw.modelNames[ni]!;
          const normName = getNorm(ni);
          const modelId = raw.modelIds[g]!;
          const vehicleTypeId = typeIds[raw.typeIdx[g]!]!;
          const ssIdx = raw.sourceSetIdx[g]!;
          const rm = store.reviewedMarketsOfGroup(g);
          distinct.add(normName);

          const mtk = `${modelId}:${vehicleTypeId}`;
          const gList = byModelType.get(mtk);
          if (gList) gList.push(g);
          else byModelType.set(mtk, [g]);

          let list = byNormName.get(normName);
          if (!list) byNormName.set(normName, (list = []));
          const rFrom = raw.rangeOffset[g]!;
          const rTo = raw.rangeOffset[g + 1]!;
          for (let r = rFrom; r < rTo; r++) {
            const start = raw.rangeStart[r]!;
            const len = raw.rangeLen[r]!;
            for (let k = 0; k < len; k++) {
              list.push({
                year: start + k,
                makeId,
                modelId,
                nameIdx: ni,
                modelName,
                normName,
                vehicleTypeId,
                hasSource: (sIdx) => store.sourceSetHas(ssIdx, sIdx),
                sourceIds: () => sourceSetIds[ssIdx]!.slice(),
                reviewedMarkets: rm,
              });
            }
          }
        }
        // Keep rows within each normalized name ordered by `(year, nameIdx, vehicleTypeId)` as in CompactData.
        for (const list of byNormName.values()) {
          list.sort((a, b) => a.year - b.year || a.nameIdx - b.nameIdx || a.vehicleTypeId - b.vehicleTypeId);
        }
      }

      cached = {
        byNormName,
        distinctNames: [...distinct],
        rowsByTuple(year, vehicleTypeId, sourceIndex, links) {
          const seen = new Set<string>();
          const out: ResolverRow[] = [];
          for (const l of links) {
            if (year !== undefined && l.year !== year) continue;
            if (vehicleTypeId !== undefined && l.vehicleTypeId !== vehicleTypeId) continue;
            for (const g of byModelType.get(`${l.modelId}:${l.vehicleTypeId}`) ?? []) {
              const ssIdx = raw.sourceSetIdx[g]!;
              if (sourceIndex !== undefined && !store.sourceSetHas(ssIdx, sourceIndex)) continue;
              if (!store.groupHasYear(g, l.year)) continue;
              const dedup = `${l.year}:${g}`;
              if (seen.has(dedup)) continue;
              seen.add(dedup);
              const ni = raw.nameIdx[g]!;
              out.push({
                year: l.year,
                makeId,
                modelId: l.modelId,
                nameIdx: ni,
                modelName: raw.modelNames[ni]!,
                normName: getNorm(ni),
                vehicleTypeId: l.vehicleTypeId,
                hasSource: (sIdx) => store.sourceSetHas(ssIdx, sIdx),
                sourceIds: () => sourceSetIds[ssIdx]!.slice(),
                reviewedMarkets: store.reviewedMarketsOfGroup(g),
              });
            }
          }
          out.sort((a, b) => a.year - b.year || a.nameIdx - b.nameIdx || a.vehicleTypeId - b.vehicleTypeId);
          return out;
        },
      };
      cache.set(makeId, cached);
      return cached;
    },
  };
}

const rank = { catalog: 0, line: 1, generation: 2, derivative: 3, specification: 4, visual: 5 };

function createIndexedResolver(adapter: CatalogAdapter, identities: IdentityGraph) {
  const nodes = new Map(identities.identities.map((n) => [n.id, n]));
  const catalogLinks = identities.catalogLinks.filter((l) => l.relation !== "offered-on");

  // Precompute ancestry chains and package specs once.
  const ancestryMap = new Map<string, VehicleIdentity[]>();
  for (const node of identities.identities) {
    const chain = [node];
    const seen = new Set([node.id]);
    let parent = node.parentId ? nodes.get(node.parentId) : undefined;
    while (parent && !seen.has(parent.id)) {
      chain.push(parent);
      seen.add(parent.id);
      parent = parent.parentId ? nodes.get(parent.parentId) : undefined;
    }
    ancestryMap.set(node.id, chain);
  }
  const ancestry = (node: VehicleIdentity): VehicleIdentity[] => ancestryMap.get(node.id) ?? [node];

  const packageSpecs = new Set(
    identities.identities
      .filter((n) => n.kind === "visual" && n.exteriorDifferences?.length && n.parentId)
      .map((n) => n.parentId!),
  );

  // Precompute non-package descendants per ancestor (both all descendants and visual descendants).
  const descendantsByAncestor = new Map<string, VehicleIdentity[]>();
  const visualDescendantsByAncestor = new Map<string, VehicleIdentity[]>();
  for (const node of identities.identities) {
    const chain = ancestry(node);
    // Walk upward from `node`: stop once we cross a packageSpec because walking down from an ancestor never lands on a package.
    for (let i = 0; i < chain.length; i++) {
      if (i > 0 && packageSpecs.has(chain[i - 1]!.id)) break;
      const ancId = chain[i]!.id;
      let list = descendantsByAncestor.get(ancId);
      if (!list) descendantsByAncestor.set(ancId, (list = []));
      list.push(node);
      if (node.kind === "visual") {
        let vList = visualDescendantsByAncestor.get(ancId);
        if (!vList) visualDescendantsByAncestor.set(ancId, (vList = []));
        vList.push(node);
      }
    }
  }

  // Pre-index makes by first word (sorted longest first within each bucket) for O(1) make extraction.
  const makesByFirstWord = new Map<string, { id: number; name: string }[]>();
  for (const m of adapter.makes) {
    const name = norm(m.make_name);
    if (!name) continue;
    const space = name.indexOf(" ");
    const first = space < 0 ? name : name.slice(0, space);
    let bucket = makesByFirstWord.get(first);
    if (!bucket) makesByFirstWord.set(first, (bucket = []));
    bucket.push({ id: m.make_id, name });
  }
  for (const bucket of makesByFirstWord.values()) {
    bucket.sort((a, b) => b.name.length - a.name.length);
  }
  const normalizedMakeAliases = (identities.makeAliases ?? []).map((a) => ({
    alias: a,
    name: norm(a.text),
  }));

  // Pre-index identities & aliases by `(makeId, normalizedName)` and all identity names per make.
  const identitiesByMakeName = new Map<number, Map<string, VehicleIdentity[]>>();
  const identityNamesByMake = new Map<number, string[]>();
  for (const n of identities.identities) {
    let byName = identitiesByMakeName.get(n.makeId);
    if (!byName) identitiesByMakeName.set(n.makeId, (byName = new Map()));
    let allNames = identityNamesByMake.get(n.makeId);
    if (!allNames) identityNamesByMake.set(n.makeId, (allNames = []));
    for (const rawName of n.names) {
      const s = norm(rawName);
      allNames.push(s);
      let list = byName.get(s);
      if (!list) byName.set(s, (list = []));
      if (!list.includes(n)) list.push(n);
    }
  }

  const aliasesByMakeText = new Map<number, Map<string, typeof identities.aliases>>();
  for (const a of identities.aliases) {
    const target = nodes.get(a.targetId);
    if (!target) continue;
    let byText = aliasesByMakeText.get(target.makeId);
    if (!byText) aliasesByMakeText.set(target.makeId, (byText = new Map()));
    const s = norm(a.text);
    let list = byText.get(s);
    if (!list) byText.set(s, (list = []));
    list.push(a);
  }

  // Pre-index catalogLinks by row key AND by identityId.
  const rowKey = (year: number, makeId: number, modelId: number, vehicleTypeId: number) =>
    `${year}:${makeId}:${modelId}:${vehicleTypeId}`;
  const linkByRow = new Map<string, VehicleIdentity[]>();
  const linksByIdentity = new Map<string, typeof catalogLinks>();
  for (const l of catalogLinks) {
    const node = nodes.get(l.identityId);
    if (!node) continue;
    const key = rowKey(l.year, l.makeId, l.modelId, l.vehicleTypeId);
    let list = linkByRow.get(key);
    if (!list) linkByRow.set(key, (list = []));
    if (!list.includes(node)) list.push(node);

    let iList = linksByIdentity.get(l.identityId);
    if (!iList) linksByIdentity.set(l.identityId, (iList = []));
    iList.push(l);
  }

  const linkedTo = (r: ResolverRow): VehicleIdentity[] =>
    linkByRow.get(rowKey(r.year, r.makeId, r.modelId, r.vehicleTypeId)) ?? [];

  const select = (r: ResolverRow): ResolvedCatalogSelection => ({
    year: r.year,
    makeId: r.makeId,
    modelId: r.modelId,
    modelName: r.modelName,
    vehicleTypeId: r.vehicleTypeId,
    sourceIds: r.sourceIds(),
  });

  return function resolve(query: string, options: ResolveVehicleOptions = {}): VehicleResolution {
    const result = (
      status: VehicleResolutionStatus,
      candidates: VehicleResolutionCandidate[] = [],
      unresolvedTokens: string[] = [],
      scoped?: boolean,
    ): VehicleResolution =>
      status === "MATCHED"
        ? {
            status,
            selection: candidates[0]!,
            candidates,
            unresolvedTokens,
            revision: identities.revision,
            ...(options.market !== undefined
              ? { marketEvidence: scoped ? ("scoped" as const) : ("unscoped" as const) }
              : {}),
          }
        : { status, candidates, unresolvedTokens, revision: identities.revision };

    const namesMarket = (n: VehicleIdentity) =>
      options.market !== undefined &&
      !ancestry(n).some((p) => p.marketBasis === "registers") &&
      ancestry(n).some((p) => p.markets?.includes(options.market!));

    if (
      !query.trim() ||
      query.length > 512 ||
      (options.year !== undefined && (!Number.isInteger(options.year) || options.year < 1886 || options.year > 2200))
    ) {
      return result("INVALID_INPUT");
    }

    let text = norm(query);
    let year = options.year;
    // Only a leading year is inferred. Model names such as Peugeot 2008 are preserved.
    const prefix = text.match(/^((?:19|20)\d{2})\s+/);
    if (prefix) {
      if (year !== undefined && year !== Number(prefix[1])) return result("INVALID_INPUT");
      year = Number(prefix[1]);
      text = text.slice(prefix[0].length);
    }

    const context = { year, market: options.market, yearBasis: options.yearBasis ?? "model-year" };
    let makeId = options.makeId;

    // O(1) longest-prefix make lookup (checking both catalog makes and scoped makeAliases).
    const firstSpace = text.indexOf(" ");
    const firstWord = firstSpace < 0 ? text : text.slice(0, firstSpace);
    let bestMake: { id: number; name: string } | undefined;
    for (const candidate of makesByFirstWord.get(firstWord) ?? []) {
      if (text === candidate.name || text.startsWith(candidate.name + " ")) {
        bestMake = candidate;
        break; // bucket is pre-sorted longest-first
      }
    }
    for (const { alias, name } of normalizedMakeAliases) {
      if (!scopeMatches(alias, context)) continue;
      if (text === name || text.startsWith(name + " ")) {
        if (!bestMake || name.length > bestMake.name.length) {
          bestMake = { id: alias.makeId, name };
        }
      }
    }
    if (bestMake && (makeId === undefined || bestMake.id === makeId)) {
      makeId = bestMake.id;
      text = text.slice(bestMake.name.length).trim();
    }

    if (makeId === undefined || !adapter.hasMake(makeId)) return result("UNKNOWN_MAKE");
    if (!text) return result("UNKNOWN_MODEL");

    const sourceIndex = options.sourceId === undefined ? undefined : adapter.sourceIndex(options.sourceId);
    if (sourceIndex === -1) return result("SCOPE_UNVERIFIED");

    const mkIndex = adapter.makeIndex(makeId);
    const scopeOk = (n: VehicleIdentity) => ancestry(n).every((p) => scopeMatches(p, context));

    const candidateOf = (n: VehicleIdentity, fromRows?: readonly ResolverRow[]): VehicleResolutionCandidate => {
      const chain = ancestry(n);
      const lineage = Object.fromEntries(chain.map((p) => [p.kind, p.id]));
      const relevantLinks =
        n.kind === "visual"
          ? chain.flatMap((p) => linksByIdentity.get(p.id) ?? [])
          : linksByIdentity.get(n.id) ?? [];
      const catalogSelections = fromRows
        ? fromRows
            .filter((r) =>
              relevantLinks.some(
                (l) =>
                  (year === undefined || l.year === year) &&
                  l.year === r.year &&
                  l.makeId === r.makeId &&
                  l.modelId === r.modelId &&
                  l.vehicleTypeId === r.vehicleTypeId,
              ),
            )
            .map(select)
        : mkIndex.rowsByTuple(year, options.vehicleTypeId, sourceIndex, relevantLinks).map(select);
      const visuals = (visualDescendantsByAncestor.get(n.id) ?? []).filter(scopeOk);
      return {
        identityId: n.id,
        depth: n.kind,
        lineage,
        catalogSelections,
        visualIdentityIds: visuals.map((v) => v.id),
        evidenceIds: [...new Set(chain.flatMap((p) => p.evidenceIds))],
      };
    };

    const allNamed = (identitiesByMakeName.get(makeId)?.get(text) ?? []).filter(
      (n) => options.vehicleTypeId === undefined || options.vehicleTypeId === n.vehicleTypeId,
    );
    const aliases = (aliasesByMakeText.get(makeId)?.get(text) ?? []).filter(
      (a) => options.vehicleTypeId === undefined || nodes.get(a.targetId)?.vehicleTypeId === options.vehicleTypeId,
    );
    const named = [
      ...new Map(
        [...allNamed, ...aliases.filter((a) => scopeMatches(a, context)).map((a) => nodes.get(a.targetId)!)].map(
          (n) => [n.id, n],
        ),
      ).values(),
    ];

    // A reviewed name can belong to one generation while the year asked for is another vehicle's row (the 2004
    // Defender 130 is the old truck). With no market to check, a year row no identity of that name is linked to
    // answers as any plain row does. A row that is linked keeps asking for the scope it was reviewed in.
    const rowIsAnotherVehicle = () => {
      if (year === undefined || options.market !== undefined || (options.depth ?? "catalog") !== "catalog") return false;
      if (named.some(scopeOk)) return false;
      const rows = (mkIndex.byNormName.get(text) ?? []).filter(
        (r) =>
          r.year === year &&
          (options.vehicleTypeId === undefined || r.vehicleTypeId === options.vehicleTypeId) &&
          (sourceIndex === undefined || r.hasSource(sourceIndex)),
      );
      return rows.length > 0 && rows.every((r) => linkedTo(r).length === 0);
    };

    if ((allNamed.length || aliases.length) && !rowIsAnotherVehicle()) {
      let matching = named.filter(scopeOk);
      if (!matching.length) {
        const otherScopeFits = named.some((n) => ancestry(n).every((p) => scopeMatches({ ...p, years: undefined }, context)));
        return result(year !== undefined && otherScopeFits ? "YEAR_UNVERIFIED" : "SCOPE_UNVERIFIED");
      }
      const requestedDepth = options.depth ?? "catalog";
      if (requestedDepth !== "catalog") {
        matching = matching.flatMap((n) =>
          rank[n.kind] >= rank[requestedDepth]
            ? [n]
            : (descendantsByAncestor.get(n.id) ?? []).filter(
                (child) => rank[child.kind] === rank[requestedDepth] && scopeOk(child),
              ),
        );
      }
      matching = [...new Map(matching.map((n) => [n.id, n])).values()];
      if (!matching.length) return result("GENERATION_UNRESOLVED");
      const candidates = matching.map((n) => candidateOf(n));
      if (sourceIndex !== undefined && candidates.every((c) => !c.catalogSelections.length)) {
        return result("SCOPE_UNVERIFIED", candidates);
      }
      if (candidates.length !== 1) return result("AMBIGUOUS", candidates);
      if (requestedDepth === "catalog" && !candidates[0]!.catalogSelections.length) {
        const knownLinks = (linksByIdentity.get(candidates[0]!.identityId!)?.length ?? 0) > 0;
        return result(knownLinks && year !== undefined ? "YEAR_UNVERIFIED" : "KNOWN_DERIVATIVE_UNSUPPORTED", candidates);
      }
      const matchedAlias = aliases.some(
        (a) => a.markets?.includes(options.market ?? "") && scopeMatches(a, context) && a.targetId === candidates[0]!.identityId,
      );
      return result("MATCHED", candidates, [], matchedAlias || namesMarket(nodes.get(candidates[0]!.identityId!)!));
    }

    const exact = (mkIndex.byNormName.get(text) ?? []).filter(
      (r) =>
        (options.vehicleTypeId === undefined || r.vehicleTypeId === options.vehicleTypeId) &&
        (sourceIndex === undefined || r.hasSource(sourceIndex)),
    );
    const yearRows = exact.filter((r) => year === undefined || r.year === year);
    if (exact.length && !yearRows.length) return result("YEAR_UNVERIFIED");
    if (yearRows.length) {
      const groups = new Map<string, ResolverRow[]>();
      for (const r of yearRows) {
        const k = `${r.normName}:${r.vehicleTypeId}`;
        const group = groups.get(k) ?? [];
        group.push(r);
        groups.set(k, group);
      }
      const flat = (rs: readonly ResolverRow[]): VehicleResolutionCandidate => ({
        depth: "catalog",
        lineage: {},
        catalogSelections: rs.map(select),
        visualIdentityIds: [],
        evidenceIds: [],
      });
      const candidates = [...groups.values()].map(flat);
      if (options.market === undefined) {
        if (options.depth && options.depth !== "catalog") return result("GENERATION_UNRESOLVED", candidates);
        return result(candidates.length === 1 ? "MATCHED" : "AMBIGUOUS", candidates);
      }

      const market = options.market;
      const inScope = (r: ResolverRow) => linkedTo(r).filter(scopeOk);
      const verified = yearRows.filter((r) => r.reviewedMarkets?.includes(market) || inScope(r).length);
      if (!verified.length) return result("SCOPE_UNVERIFIED", candidates);
      const depth = options.depth ?? "catalog";
      if (depth === "catalog") {
        const verifiedGroups = [...groups.values()]
          .map((rs) => rs.filter((r) => verified.includes(r)))
          .filter((rs) => rs.length);
        const scoped = verifiedGroups.map((rs) => {
          const linked = [...new Set(rs.flatMap(inScope))];
          const visualSet = new Set<VehicleIdentity>();
          for (const p of linked) {
            for (const v of visualDescendantsByAncestor.get(p.id) ?? []) {
              if (scopeOk(v)) visualSet.add(v);
            }
          }
          return {
            ...flat(rs),
            visualIdentityIds: [...visualSet].map((v) => v.id),
            evidenceIds: [...new Set(linked.flatMap((n) => ancestry(n)).flatMap((p) => p.evidenceIds))],
          };
        });
        const rested = verified.filter((r) => verifiedGroups[0]?.includes(r));
        return result(
          scoped.length === 1 ? "MATCHED" : "AMBIGUOUS",
          scoped,
          [],
          rested.some((r) => r.reviewedMarkets?.includes(market) || inScope(r).some(namesMarket)),
        );
      }
      const linked = [...new Set(verified.flatMap(inScope))];
      const deep = [
        ...new Set(
          linked.flatMap((n) =>
            rank[n.kind] >= rank[depth]
              ? [ancestry(n).find((p) => p.kind === depth) ?? n]
              : (descendantsByAncestor.get(n.id) ?? []).filter((child) => rank[child.kind] === rank[depth] && scopeOk(child)),
          ),
        ),
      ];
      if (!deep.length) {
        return result(
          "GENERATION_UNRESOLVED",
          [...groups.values()].map((rs) => rs.filter((r) => verified.includes(r))).filter((rs) => rs.length).map(flat),
        );
      }
      const scoped = deep.map((n) => ({
        ...candidateOf(n, verified),
        catalogSelections: verified
          .filter((r) =>
            inScope(r).some(
              (x) => ancestry(x).some((p) => p.id === n.id) || ancestry(n).some((p) => p.id === x.id),
            ),
          )
          .map(select),
      }));
      return result(
        scoped.length === 1 ? "MATCHED" : "AMBIGUOUS",
        scoped,
        [],
        deep.length === 1 &&
          (namesMarket(deep[0]!) ||
            linked.some(
              (x) =>
                namesMarket(x) &&
                (ancestry(x).some((p) => p.id === deep[0]!.id) || ancestry(deep[0]!).some((p) => p.id === x.id)),
            )),
      );
    }

    // Unresolved token suffix check: find longest known model/identity phrase prefix for this make.
    let longestPrefix = "";
    for (const candidateName of mkIndex.distinctNames) {
      if (candidateName.length > longestPrefix.length && text.startsWith(candidateName + " ")) {
        const hasFiltered = (mkIndex.byNormName.get(candidateName) ?? []).some(
          (r) =>
            (options.vehicleTypeId === undefined || r.vehicleTypeId === options.vehicleTypeId) &&
            (sourceIndex === undefined || r.hasSource(sourceIndex)),
        );
        if (hasFiltered) longestPrefix = candidateName;
      }
    }
    for (const idName of identityNamesByMake.get(makeId) ?? []) {
      if (idName.length > longestPrefix.length && text.startsWith(idName + " ")) {
        longestPrefix = idName;
      }
    }
    return longestPrefix ? result("UNRESOLVED_TOKENS", [], text.slice(longestPrefix.length).trim().split(" ")) : result("UNKNOWN_MODEL");
  };
}

/** Create an isolated resolver for a validated graph and catalog, including test fixtures. */
export function createVehicleResolver(catalog: Catalog, identities: IdentityGraph) {
  return createIndexedResolver(adapterFromFixture(catalog), identities);
}

let resolver: ReturnType<typeof createIndexedResolver> | undefined;

/** Exact identity resolution, separate from autocomplete and render availability. */
export function resolveVehicle(query: string, options: ResolveVehicleOptions = {}): VehicleResolution {
  resolver ??= createIndexedResolver(adapterFromStore(getCatalogStore()), graph);
  return resolver(query, options);
}

/** The bundled allow/deny rules between visual identities, with rationale and scope: pass them to evaluateVisualCompatibility(). */
export function getVisualCompatibilityRules(): readonly VisualCompatibility[] {
  return graph.visualCompatibility;
}
