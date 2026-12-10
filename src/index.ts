import data from "./data";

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
// Internal lookup maps (lazy)
// ---------------------------------------------------------------------------
let _makeMap: Map<number, string> | null = null;
let _typeMap: Map<number, string> | null = null;
let _sourceMaskMap: Map<string, number> | null = null;

function getMakeMap(): Map<number, string> {
  if (!_makeMap) {
    _makeMap = new Map(data.makes.map((m) => [m.make_id, m.make_name]));
  }
  return _makeMap;
}

function getTypeMap(): Map<number, string> {
  if (!_typeMap) {
    _typeMap = new Map(data.vehicleTypes.map((t) => [t.vehicle_type_id, t.vehicle_type_name]));
  }
  return _typeMap;
}

function getSourceMaskMap(): Map<string, number> {
  if (!_sourceMaskMap) {
    _sourceMaskMap = new Map(data.sources.map((source, index) => [source.source_id, 2 ** index]));
  }
  return _sourceMaskMap;
}

const _sourceIds = new Map<number, string[]>();

/** The source ids of a mask, a fresh array each call (callers own what `getModels` returns). */
function getSourceIds(sourceMask: number): string[] {
  let sourceIds = _sourceIds.get(sourceMask);
  if (!sourceIds) {
    sourceIds = [];
    for (let index = 0; index < data.sources.length; index++) {
      if ((sourceMask & 2 ** index) !== 0) sourceIds.push(data.sources[index].source_id);
    }
    _sourceIds.set(sourceMask, sourceIds);
  }
  return sourceIds.slice();
}

type CompactModel = (typeof data.models)[number];

/** Model name, then vehicle type: the order `getModels` answers in. */
function compareCompactModels(a: CompactModel, b: CompactModel): number {
  const an = data.modelNames[a[3]];
  const bn = data.modelNames[b[3]];
  return (an < bn ? -1 : an > bn ? 1 : 0) || a[4] - b[4];
}

let _modelsByYear: Map<number, CompactModel[]> | null = null;
const _sortedYears = new Set<number>();

/** The compact rows of each year, in the table's order: one pass over the table. */
function getModelsByYear(): Map<number, CompactModel[]> {
  if (!_modelsByYear) {
    _modelsByYear = new Map();
    for (const m of data.models) {
      const rows = _modelsByYear.get(m[0]);
      if (rows) rows.push(m);
      else _modelsByYear.set(m[0], [m]);
    }
  }
  return _modelsByYear;
}

/**
 * The compact rows of one year in answer order. A consumer that walks the catalog asks
 * `getModels({ year })` once per year; scanning every row for each of them read the whole table
 * some seventy times over (15 million row checks to return 220,000 rows). A year is put in order
 * the first time it is asked for, so a caller that needs one year does not pay for the rest.
 */
function getYearModels(year: number): CompactModel[] {
  const rows = getModelsByYear().get(year);
  if (!rows) return [];
  if (!_sortedYears.has(year)) {
    // Array.prototype.sort is stable, so ties keep the table's order, as sorting the answer did.
    rows.sort(compareCompactModels);
    _sortedYears.add(year);
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Returns all vehicle types in the database.
 */
export function getVehicleTypes(): VehicleType[] {
  return data.vehicleTypes.map((t) => ({
    vehicleTypeId: t.vehicle_type_id,
    vehicleTypeName: t.vehicle_type_name,
  }));
}

/**
 * Returns provenance and coverage metadata for every bundled source.
 */
export function getDataSources(): DataSource[] {
  return data.sources.map((source) => ({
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
      ? { complete: { yearFrom: source.complete_from, yearTo: source.complete_to!, vehicleTypeIds: [...source.complete_vehicle_type_ids!] } }
      : {}),
  }));
}

/**
 * Returns makes, optionally filtered by year and/or vehicle type.
 */
export function getMakes(options: GetMakesOptions = {}): Make[] {
  const { year, vehicleTypeId, sourceId } = options;

  if (year == null && vehicleTypeId == null && sourceId == null) {
    return data.makes.map((m) => ({ makeId: m.make_id, makeName: m.make_name }));
  }

  const sourceMask = sourceId == null ? undefined : getSourceMaskMap().get(sourceId);
  if (sourceId != null && sourceMask == null) return [];

  const makeIds = new Set<number>();
  for (const m of data.models) {
    if (year != null && m[0] !== year) continue;
    if (vehicleTypeId != null && m[4] !== vehicleTypeId) continue;
    if (sourceMask != null && (m[5] & sourceMask) === 0) continue;
    makeIds.add(m[1]);
  }

  const makeMap = getMakeMap();
  return [...makeIds]
    .map((id) => ({ makeId: id, makeName: makeMap.get(id)! }))
    .sort((a, b) => (a.makeName < b.makeName ? -1 : a.makeName > b.makeName ? 1 : 0));
}

/**
 * Returns models, optionally filtered by year, vehicle type, and/or make.
 */
export function getModels(options: GetModelsOptions = {}): Model[] {
  const makeMap = getMakeMap();
  const typeMap = getTypeMap();
  const { year, vehicleTypeId, makeId, modelId, sourceId } = options;
  const sourceMask = sourceId == null ? undefined : getSourceMaskMap().get(sourceId);
  if (sourceId != null && sourceMask == null) return [];

  // One year: read that year's rows, kept in answer order.
  const yearRows = year == null ? undefined : getYearModels(year);
  const results: Model[] = [];
  for (const m of yearRows ?? data.models) {
    if (makeId != null && m[1] !== makeId) continue;
    if (modelId != null && m[2] !== modelId) continue;
    if (vehicleTypeId != null && m[4] !== vehicleTypeId) continue;
    if (sourceMask != null && (m[5] & sourceMask) === 0) continue;
    results.push({
      modelId: m[2],
      modelName: data.modelNames[m[3]],
      makeId: m[1],
      makeName: makeMap.get(m[1])!,
      vehicleTypeId: m[4],
      vehicleTypeName: typeMap.get(m[4])!,
      sourceIds: getSourceIds(m[5]),
    });
  }
  if (yearRows) return results;

  return results.sort(
    (a, b) =>
      (a.modelName < b.modelName ? -1 : a.modelName > b.modelName ? 1 : 0) ||
      a.vehicleTypeId - b.vehicleTypeId,
  );
}

/**
 * Gets available years, optionally filtered by vehicle identity and source.
 */
export function getAvailableYears(options: GetAvailableYearsOptions = {}): number[] {
  const { vehicleTypeId, makeId, modelId, sourceId } = options;
  const sourceMask = sourceId == null ? undefined : getSourceMaskMap().get(sourceId);
  if (sourceId != null && sourceMask == null) return [];

  if (makeId == null && modelId == null && vehicleTypeId == null && sourceMask == null) {
    return [...getModelsByYear().keys()].sort((a, b) => a - b);
  }

  const years = new Set<number>();
  for (const m of data.models) {
    if (makeId != null && m[1] !== makeId) continue;
    if (modelId != null && m[2] !== modelId) continue;
    if (vehicleTypeId != null && m[4] !== vehicleTypeId) continue;
    if (sourceMask != null && (m[5] & sourceMask) === 0) continue;
    years.add(m[0]);
  }
  return [...years].sort((a, b) => a - b);
}
