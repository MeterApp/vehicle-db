import { getModels, type Model } from "./index";
import graph from "./identity-data";
import { getModelLabelEvidence, type ModelLabelEvidence } from "./labels";
import { getRowMarkets, type RowMarketAnswer } from "./markets";
import { getAppearancePackages, type AppearancePackage } from "./packages";
import type { IdentityKind, VehicleIdentity } from "./identity";

export interface VehicleProfileQuery {
  makeId: number;
  modelId: number;
  year: number;
  /** Optional vehicle type filter; when omitted, every matching vehicle type for that `(makeId, modelId, year)` is included. */
  vehicleTypeId?: number;
  /** Optional ISO 3166-1 alpha-2 market for scoping `markets` and `appearancePackages`. */
  market?: string;
  /** Include appearance packages across every market (passed through to `getAppearancePackages`). */
  anyMarket?: boolean;
}

export interface LinkedVehicleIdentity {
  id: string;
  kind: IdentityKind;
  name: string;
  markets?: string[];
  years?: number[];
  yearBasis?: VehicleIdentity["yearBasis"];
  evidenceIds: string[];
}

export interface VehicleProfile {
  year: number;
  makeId: number;
  makeName: string;
  modelId: number;
  modelName: string;
  /** All matching catalog selections for this `(makeId, modelId, year[, vehicleTypeId])`. */
  selections: Model[];
  /** Per-market availability answers (`listed` / `absent` / `unknown`), filtered to `market` when supplied. */
  markets: RowMarketAnswer[];
  /** Source-specific model label evidence (e.g. UK `model-family`, vPIC `incomplete-vehicle`) across matching selections. */
  labels: ModelLabelEvidence[];
  /** Factory appearance packages (e.g. F SPORT) offered on this vehicle in this year and market scope. */
  appearancePackages: AppearancePackage[];
  /**
   * Generations, bodies and other identities linked directly to this row in the bundled identity graph, without the
   * appearance packages. With `market`, an identity scoped to other markets is left out; without it, read `markets`
   * on each one before use.
   */
  identities: LinkedVehicleIdentity[];
}

let _linksByRow: Map<string, VehicleIdentity[]> | undefined;

function linkedIdentitiesFor(year: number, makeId: number, modelId: number, vehicleTypeId: number): VehicleIdentity[] {
  if (!_linksByRow) {
    const nodes = new Map(graph.identities.map((n) => [n.id, n]));
    _linksByRow = new Map();
    for (const link of graph.catalogLinks) {
      if (link.relation === "offered-on") continue;
      const node = nodes.get(link.identityId);
      if (!node) continue;
      const key = `${link.year}:${link.makeId}:${link.modelId}:${link.vehicleTypeId}`;
      const list = _linksByRow.get(key);
      if (list) {
        if (!list.includes(node)) list.push(node);
      } else {
        _linksByRow.set(key, [node]);
      }
    }
  }
  return _linksByRow.get(`${year}:${makeId}:${modelId}:${vehicleTypeId}`) ?? [];
}

/**
 * Joins every bundled layer for a catalog vehicle selection (`index`, `markets`, `labels`,
 * `packages`, and `identity`) in a single offline lookup. Returns `null` when the catalog
 * carries no matching row.
 */
export function getVehicleProfile(query: VehicleProfileQuery): VehicleProfile | null {
  const selections = getModels({
    year: query.year,
    makeId: query.makeId,
    modelId: query.modelId,
    ...(query.vehicleTypeId !== undefined ? { vehicleTypeId: query.vehicleTypeId } : {}),
  });
  if (selections.length === 0) return null;

  const first = selections[0]!;
  const market = query.market?.trim().toUpperCase();
  const markets =
    getRowMarkets({
      makeId: query.makeId,
      modelId: query.modelId,
      year: query.year,
      ...(market !== undefined ? { markets: [market] } : {}),
    }) ?? [];

  const labelSeen = new Set<string>();
  const labels: ModelLabelEvidence[] = [];
  const identitySeen = new Set<string>();
  const identities: LinkedVehicleIdentity[] = [];

  for (const row of selections) {
    for (const ev of getModelLabelEvidence({
      makeId: row.makeId,
      modelId: row.modelId,
      year: query.year,
      vehicleTypeId: row.vehicleTypeId,
    })) {
      const k = `${ev.sourceId}:${ev.kind}`;
      if (!labelSeen.has(k)) {
        labelSeen.add(k);
        labels.push(ev);
      }
    }
    for (const node of linkedIdentitiesFor(query.year, row.makeId, row.modelId, row.vehicleTypeId)) {
      if (identitySeen.has(node.id)) continue;
      if (market && node.markets && !node.markets.includes(market)) continue;
      identitySeen.add(node.id);
      identities.push({
        id: node.id,
        kind: node.kind,
        name: node.name,
        ...(node.markets ? { markets: [...node.markets] } : {}),
        ...(node.years ? { years: [...node.years] } : {}),
        ...(node.yearBasis ? { yearBasis: node.yearBasis } : {}),
        evidenceIds: [...node.evidenceIds],
      });
    }
  }

  const appearancePackages = getAppearancePackages({
    makeId: query.makeId,
    modelId: query.modelId,
    year: query.year,
    ...(market !== undefined ? { market } : {}),
    ...(query.anyMarket !== undefined ? { anyMarket: query.anyMarket } : {}),
  });

  return {
    year: query.year,
    makeId: first.makeId,
    makeName: first.makeName,
    modelId: first.modelId,
    modelName: first.modelName,
    selections,
    markets,
    labels,
    appearancePackages,
    identities,
  };
}
