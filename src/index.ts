import { getCatalogStore } from "./store";

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------
export interface VehicleType {
  vehicleTypeId: number;
  vehicleTypeName: string;
}

export interface DataSource {
  sourceId: string;
  sourceName: string;
  sourceUrl: string;
  license: string;
  licenseUrl?: string;
  region: string;
  description: string;
  retrievedAt: string;
  /** Present on reviewed catalogs; catalog-year means marketed during that year, not model year. */
  yearBasis?: "model-year" | "catalog-year";
  vehicleTypeIds: number[];
  yearFrom: number;
  yearTo: number;
  makeCount: number;
  modelCount: number;
  /**
   * ISO 3166-1 alpha-2 markets a row of this source proves presence in. Empty when the source names no single
   * country (the EU-wide register) or records the market per row (`rowMarkets`).
   */
  markets: string[];
  /** The market is recorded per row (reviewed manufacturer sources); see `@meterapp/vehicle-db/markets`. */
  rowMarkets?: boolean;
  /**
   * Present when the source holds every make and model of its markets in these years and vehicle types, so a
   * model line it does not hold was not on the road there (used only for makes with reviewed line linkage).
   */
  complete?: { yearFrom: number; yearTo: number; vehicleTypeIds: number[] };
}

export interface Make {
  makeId: number;
  makeName: string;
}

export interface Model {
  modelId: number;
  modelName: string;
  makeId: number;
  makeName: string;
  vehicleTypeId: number;
  vehicleTypeName: string;
  sourceIds: string[];
}

export interface GetMakesOptions {
  year?: number;
  vehicleTypeId?: number;
  sourceId?: string;
}

export interface GetModelsOptions {
  year?: number;
  vehicleTypeId?: number;
  makeId?: number;
  modelId?: number;
  sourceId?: string;
}

export interface GetAvailableYearsOptions {
  vehicleTypeId?: number;
  makeId?: number;
  modelId?: number;
  sourceId?: string;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Returns all vehicle types in the database.
 */
export function getVehicleTypes(): VehicleType[] {
  return getCatalogStore().raw.vehicleTypes.map((t) => ({
    vehicleTypeId: t.vehicle_type_id,
    vehicleTypeName: t.vehicle_type_name,
  }));
}

/**
 * Returns provenance and coverage metadata for every bundled source.
 */
export function getDataSources(): DataSource[] {
  return getCatalogStore().raw.sources.map((source) => ({
    sourceId: source.source_id,
    sourceName: source.source_name,
    sourceUrl: source.source_url,
    license: source.license,
    ...(source.license_url ? { licenseUrl: source.license_url } : {}),
    region: source.region,
    description: source.description,
    retrievedAt: source.retrieved_at,
    ...(source.year_basis ? { yearBasis: source.year_basis } : {}),
    vehicleTypeIds: [...source.vehicle_type_ids],
    yearFrom: source.year_from,
    yearTo: source.year_to,
    makeCount: source.make_count,
    modelCount: source.model_count,
    markets: [...source.markets],
    ...(source.row_markets ? { rowMarkets: true } : {}),
    ...(source.complete_from !== undefined
      ? {
          complete: {
            yearFrom: source.complete_from,
            yearTo: source.complete_to!,
            vehicleTypeIds: [...source.complete_vehicle_type_ids!],
          },
        }
      : {}),
  }));
}

/**
 * Returns makes, optionally filtered by year and/or vehicle type.
 */
export function getMakes(options: GetMakesOptions = {}): Make[] {
  const store = getCatalogStore();
  const { raw } = store;
  const { year, vehicleTypeId, sourceId } = options;

  if (year == null && vehicleTypeId == null && sourceId == null) {
    return raw.makes.map((m) => ({ makeId: m.make_id, makeName: m.make_name }));
  }

  const typeIdx = vehicleTypeId == null ? undefined : store.typeIdxById.get(vehicleTypeId);
  if (vehicleTypeId != null && typeIdx == null) return [];

  const sourceIdx = sourceId == null ? undefined : store.sourceIdxById.get(sourceId);
  if (sourceId != null && sourceIdx == null) return [];

  const seen = new Uint8Array(raw.makes.length);
  if (year != null) {
    const groups = store.getYearGroups(year);
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i]!;
      if (typeIdx != null && raw.typeIdx[g] !== typeIdx) continue;
      if (sourceIdx != null && !store.sourceSetHas(raw.sourceSetIdx[g]!, sourceIdx)) continue;
      seen[raw.makeIdx[g]!] = 1;
    }
  } else {
    for (let g = 0; g < raw.groupCount; g++) {
      if (typeIdx != null && raw.typeIdx[g] !== typeIdx) continue;
      if (sourceIdx != null && !store.sourceSetHas(raw.sourceSetIdx[g]!, sourceIdx)) continue;
      seen[raw.makeIdx[g]!] = 1;
    }
  }

  // `raw.makes` is already sorted ascending by `make_name`.
  const results: Make[] = [];
  for (let m = 0; m < raw.makes.length; m++) {
    if (seen[m] === 1) {
      const make = raw.makes[m]!;
      results.push({ makeId: make.make_id, makeName: make.make_name });
    }
  }
  return results;
}

/**
 * Returns models, optionally filtered by year, vehicle type, and/or make.
 */
export function getModels(options: GetModelsOptions = {}): Model[] {
  const store = getCatalogStore();
  const { raw, typeIds, sourceSetIds } = store;
  const { year, vehicleTypeId, makeId, modelId, sourceId } = options;

  const makeIdx = makeId == null ? undefined : store.makeIdxById.get(makeId);
  if (makeId != null && makeIdx == null) return [];

  const typeIdx = vehicleTypeId == null ? undefined : store.typeIdxById.get(vehicleTypeId);
  if (vehicleTypeId != null && typeIdx == null) return [];

  const sourceIdx = sourceId == null ? undefined : store.sourceIdxById.get(sourceId);
  if (sourceId != null && sourceIdx == null) return [];

  const makeModel = (g: number): Model => {
    const mk = raw.makes[raw.makeIdx[g]!]!;
    const vt = raw.vehicleTypes[raw.typeIdx[g]!]!;
    return {
      modelId: raw.modelIds[g]!,
      modelName: raw.modelNames[raw.nameIdx[g]!]!,
      makeId: mk.make_id,
      makeName: mk.make_name,
      vehicleTypeId: vt.vehicle_type_id,
      vehicleTypeName: vt.vehicle_type_name,
      sourceIds: sourceSetIds[raw.sourceSetIdx[g]!]!.slice(),
    };
  };

  // Fast path 1: one make + one year (groups for a make are contiguous and already in answer order).
  if (makeIdx != null && year != null) {
    const from = raw.makeOffsets[makeIdx]!;
    const to = raw.makeOffsets[makeIdx + 1]!;
    const results: Model[] = [];
    for (let g = from; g < to; g++) {
      if (modelId != null && raw.modelIds[g] !== modelId) continue;
      if (typeIdx != null && raw.typeIdx[g] !== typeIdx) continue;
      if (sourceIdx != null && !store.sourceSetHas(raw.sourceSetIdx[g]!, sourceIdx)) continue;
      if (!store.groupHasYear(g, year)) continue;
      results.push(makeModel(g));
    }
    return results;
  }

  // Fast path 2: one year across all makes (sorted once per year in answer order).
  if (year != null) {
    const groups = store.getYearGroupsSorted(year);
    const results: Model[] = [];
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i]!;
      if (modelId != null && raw.modelIds[g] !== modelId) continue;
      if (typeIdx != null && raw.typeIdx[g] !== typeIdx) continue;
      if (sourceIdx != null && !store.sourceSetHas(raw.sourceSetIdx[g]!, sourceIdx)) continue;
      results.push(makeModel(g));
    }
    return results;
  }

  // No year filter: expand matching groups across their years, preserving `(modelName, vehicleTypeId, year, makeId)` order.
  const gFrom = makeIdx == null ? 0 : raw.makeOffsets[makeIdx]!;
  const gTo = makeIdx == null ? raw.groupCount : raw.makeOffsets[makeIdx + 1]!;
  const hits: { g: number; year: number }[] = [];
  for (let g = gFrom; g < gTo; g++) {
    if (modelId != null && raw.modelIds[g] !== modelId) continue;
    if (typeIdx != null && raw.typeIdx[g] !== typeIdx) continue;
    if (sourceIdx != null && !store.sourceSetHas(raw.sourceSetIdx[g]!, sourceIdx)) continue;
    const rFrom = raw.rangeOffset[g]!;
    const rTo = raw.rangeOffset[g + 1]!;
    for (let r = rFrom; r < rTo; r++) {
      const start = raw.rangeStart[r]!;
      const len = raw.rangeLen[r]!;
      for (let k = 0; k < len; k++) hits.push({ g, year: start + k });
    }
  }
  hits.sort(
    (a, b) =>
      raw.nameIdx[a.g]! - raw.nameIdx[b.g]! ||
      typeIds[raw.typeIdx[a.g]!]! - typeIds[raw.typeIdx[b.g]!]! ||
      a.year - b.year ||
      store.makeIds[raw.makeIdx[a.g]!]! - store.makeIds[raw.makeIdx[b.g]!]!,
  );
  return hits.map(({ g }) => makeModel(g));
}

/**
 * Gets available years, optionally filtered by vehicle identity and source.
 */
export function getAvailableYears(options: GetAvailableYearsOptions = {}): number[] {
  const store = getCatalogStore();
  const { raw } = store;
  const { vehicleTypeId, makeId, modelId, sourceId } = options;

  const makeIdx = makeId == null ? undefined : store.makeIdxById.get(makeId);
  if (makeId != null && makeIdx == null) return [];

  const typeIdx = vehicleTypeId == null ? undefined : store.typeIdxById.get(vehicleTypeId);
  if (vehicleTypeId != null && typeIdx == null) return [];

  const sourceIdx = sourceId == null ? undefined : store.sourceIdxById.get(sourceId);
  if (sourceId != null && sourceIdx == null) return [];

  if (makeIdx == null && modelId == null && typeIdx == null && sourceIdx == null) {
    return store.yearsSorted.slice();
  }

  const years = new Set<number>();
  const gFrom = makeIdx == null ? 0 : raw.makeOffsets[makeIdx]!;
  const gTo = makeIdx == null ? raw.groupCount : raw.makeOffsets[makeIdx + 1]!;
  for (let g = gFrom; g < gTo; g++) {
    if (modelId != null && raw.modelIds[g] !== modelId) continue;
    if (typeIdx != null && raw.typeIdx[g] !== typeIdx) continue;
    if (sourceIdx != null && !store.sourceSetHas(raw.sourceSetIdx[g]!, sourceIdx)) continue;
    const rFrom = raw.rangeOffset[g]!;
    const rTo = raw.rangeOffset[g + 1]!;
    for (let r = rFrom; r < rTo; r++) {
      const start = raw.rangeStart[r]!;
      const len = raw.rangeLen[r]!;
      for (let k = 0; k < len; k++) years.add(start + k);
    }
  }
  return [...years].sort((a, b) => a - b);
}
