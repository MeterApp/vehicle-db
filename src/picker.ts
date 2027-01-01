import data from "./data";
import { reviewedMarketRows } from "./reviewed-markets";

/**
 * Year → make → model lists ready for a form: one entry per name (sources spell and classify the same car
 * differently), with the entries known in the user's country or region first.
 *
 * Nothing is ever hidden for lack of evidence: a car that no register of the country holds is still in the
 * list, marked `elsewhere`. Offer free text too; no catalog holds every car.
 */
export type PickerAvailability = "country" | "region" | "elsewhere";

export interface PickerOptions {
  /** ISO 3166-1 alpha-2 country of the user, for example "DE". `UK` is read as `GB`. */
  country?: string;
  /** Defaults to cars, SUVs/MPVs, pickups and vans: 2, 7 and 3. Motorcycles are 1; see `getVehicleTypes()`. */
  vehicleTypeIds?: readonly number[];
}

export interface PickerMakesOptions extends PickerOptions {
  year: number;
}

export interface PickerModelsOptions extends PickerMakesOptions {
  makeId: number;
}

export interface PickerMake {
  makeId: number;
  makeName: string;
  /** Best of the make's models that year. Present only when `country` is given. */
  availability?: PickerAvailability;
}

export interface PickerModel {
  /** With `year`, `makeId` and `vehicleTypeId`, the selection to store. */
  modelId: number;
  modelName: string;
  makeId: number;
  makeName: string;
  vehicleTypeId: number;
  /**
   * `country`: a source of that country holds the name within a year either way. `region`: a neighbouring
   * source does (see `getPickerSources`). `elsewhere`: neither, which does not mean it was not sold there.
   * Present only when `country` is given.
   */
  availability?: PickerAvailability;
}

export interface PickerSources {
  country: string;
  /** Sources that prove presence in the country. */
  countrySourceIds: string[];
  /** Reviewed manufacturer sources hold at least one row for the country, in addition to `countrySourceIds`. */
  reviewedRows: boolean;
  /** Sources used for `region`. */
  regionSourceIds: string[];
}

type Row = (typeof data.models)[number];

const DEFAULT_TYPES: readonly number[] = [2, 7, 3];
const YEAR_TOLERANCE = 1;
const ORDER: PickerAvailability[] = ["country", "region", "elsewhere"];

// The EU-wide register keeps no country per row: EU members, Iceland and Norway report to it.
const EEA = new Set("AT BE BG CY CZ DE DK EE ES FI FR GR HR HU IE IS IT LT LU LV MT NL NO PL PT RO SE SI SK".split(" "));
const EEA_SOURCES = ["eea-co2-monitoring", "rdw-nl-vehicle-register"];
// No Japanese register is bundled. New Zealand's holds Asian-origin vehicles, Japanese-market imports among them.
const JP_SOURCES = ["nzta-asia-pacific-mvr"];

/** Case, accents, spaces and punctuation ignored; `+` and a decimal point carry meaning (03+, 1.5). */
function nameKey(name: string): string {
  const key = name.normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase()
    .replace(/(\d)\.(?=\d)/g, "$1\u0000").replace(/[^\p{L}\p{N}+\u0000]+/gu, "");
  return key || name;
}

const makeNames = new Map(data.makes.map((make) => [make.make_id, make.make_name]));
const makeKeys = new Map(data.makes.map((make) => [make.make_id, nameKey(make.make_name)]));
const modelKeys = new Map<number, string>();
function modelKey(row: Row): string {
  let key = modelKeys.get(row[3]);
  if (key === undefined) modelKeys.set(row[3], (key = nameKey(data.modelNames[row[3]])));
  return key;
}

let rowsByYear: Map<number, Row[]> | undefined;
function yearRows(year: number): Row[] {
  if (!rowsByYear) {
    rowsByYear = new Map();
    for (const row of data.models) {
      const rows = rowsByYear.get(row[0]);
      if (rows) rows.push(row);
      else rowsByYear.set(row[0], [row]);
    }
  }
  return rowsByYear.get(year) ?? [];
}

function normalizeCountry(country: string): string {
  const code = country.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) throw new RangeError(`country must be an ISO 3166-1 alpha-2 code such as "DE", got "${country}"`);
  return code === "UK" ? "GB" : code;
}

const maskOf = (ids: readonly string[]) =>
  data.sources.reduce((mask, source, index) => (ids.includes(source.source_id) ? mask | (2 ** index) : mask), 0);

function sourcesFor(country: string): PickerSources {
  const countrySourceIds = data.sources.filter((source) => source.markets.includes(country)).map((source) => source.source_id);
  const region = EEA.has(country) ? EEA_SOURCES : country === "JP" ? JP_SOURCES : [];
  return {
    country,
    countrySourceIds,
    reviewedRows: data.reviewedMarkets.sets.some((set) => set.includes(country)),
    regionSourceIds: region.filter((id) => !countrySourceIds.includes(id)),
  };
}

interface Scope { country: number; region: number; reviewed: Set<Row> }
const scopes = new Map<string, Scope>();
function scopeOf(country: string): Scope {
  let scope = scopes.get(country);
  if (!scope) {
    const sources = sourcesFor(country);
    const reviewed = new Set<Row>();
    for (const [row, markets] of reviewedMarketRows(data.reviewedMarkets)) if (markets.includes(country)) reviewed.add(data.models[row]);
    scope = { country: maskOf(sources.countrySourceIds), region: maskOf(sources.regionSourceIds), reviewed };
    // Codes come from callers' input: only remember countries that some source covers.
    if (scope.country || scope.region || reviewed.size) scopes.set(country, scope);
  }
  return scope;
}

function rowRank(row: Row, scope: Scope): number {
  if (row[5] & scope.country || scope.reviewed.has(row)) return 0;
  return row[5] & scope.region ? 1 : 2;
}

/** Best evidence per make and model name around a year. */
function evidence(year: number, types: readonly number[], scope: Scope, make?: string): Map<string, number> {
  const best = new Map<string, number>();
  for (let y = year - YEAR_TOLERANCE; y <= year + YEAR_TOLERANCE; y++) {
    for (const row of yearRows(y)) {
      if (!types.includes(row[4]) || (make !== undefined && makeKeys.get(row[1]) !== make)) continue;
      const rank = rowRank(row, scope);
      if (rank === 2) continue;
      const key = `${makeKeys.get(row[1])}:${modelKey(row)}`;
      if (rank < (best.get(key) ?? 2)) best.set(key, rank);
    }
  }
  return best;
}

const byName = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
/** Country and region lead together, by name: one reviewed row must not put a make above the rest of the region. */
const known = (rank: number) => (rank < 2 ? 0 : 1);
const hasLowerCase = (name: string) => /\p{Ll}/u.test(name);

/** Years that have at least one vehicle, newest first. Years are worldwide: a country only orders the lists. */
export function getPickerYears(options: Pick<PickerOptions, "vehicleTypeIds"> = {}): number[] {
  const types = options.vehicleTypeIds ?? DEFAULT_TYPES;
  yearRows(0);
  return [...rowsByYear!].filter(([, rows]) => rows.some((row) => types.includes(row[4]))).map(([year]) => year).sort((a, b) => b - a);
}

/** The makes of a year, one entry per name; with `country`, those known there or in its region first. */
export function getPickerMakes(options: PickerMakesOptions): PickerMake[] {
  const types = options.vehicleTypeIds ?? DEFAULT_TYPES;
  const scope = options.country === undefined ? undefined : scopeOf(normalizeCountry(options.country));
  const found = scope && evidence(options.year, types, scope);
  const makes = new Map<string, { makeId: number; rank: number }>();
  for (const row of yearRows(options.year)) {
    if (!types.includes(row[4])) continue;
    const make = makeKeys.get(row[1])!;
    const rank = found?.get(`${make}:${modelKey(row)}`) ?? 2;
    const entry = makes.get(make);
    if (!entry) makes.set(make, { makeId: row[1], rank });
    else {
      entry.rank = Math.min(entry.rank, rank);
      entry.makeId = Math.min(entry.makeId, row[1]);
    }
  }
  return [...makes.values()]
    .map(({ makeId, rank }) => ({ makeId, makeName: makeNames.get(makeId)!, rank }))
    .sort((a, b) => known(a.rank) - known(b.rank) || byName.compare(a.makeName, b.makeName))
    .map(({ rank, ...make }) => (scope ? { ...make, availability: ORDER[rank] } : make));
}

/** The models of a make and year, one entry per name; with `country`, those known there or in its region first. */
export function getPickerModels(options: PickerModelsOptions): PickerModel[] {
  const types = options.vehicleTypeIds ?? DEFAULT_TYPES;
  const scope = options.country === undefined ? undefined : scopeOf(normalizeCountry(options.country));
  const make = makeKeys.get(options.makeId);
  if (make === undefined) return [];
  const found = scope && evidence(options.year, types, scope, make);
  const groups = new Map<string, Row[]>();
  for (const row of yearRows(options.year)) {
    if (!types.includes(row[4]) || makeKeys.get(row[1]) !== make) continue;
    const rows = groups.get(modelKey(row));
    if (rows) rows.push(row);
    else groups.set(modelKey(row), [row]);
  }
  return [...groups]
    .map(([key, rows]) => {
      // The row to store: the country's own first, then the caller's type order, then the lowest id.
      const [row] = rows.sort((a, b) =>
        (scope ? rowRank(a, scope) - rowRank(b, scope) : 0) || types.indexOf(a[4]) - types.indexOf(b[4]) || a[2] - b[2]);
      const names = rows.map((r) => data.modelNames[r[3]]);
      return {
        rank: found?.get(`${make}:${key}`) ?? 2,
        modelId: row[2],
        modelName: names.find(hasLowerCase) ?? names[0],
        makeId: row[1],
        makeName: makeNames.get(row[1])!,
        vehicleTypeId: row[4],
      };
    })
    .sort((a, b) => known(a.rank) - known(b.rank) || byName.compare(a.modelName, b.modelName))
    .map(({ rank, ...model }) => (scope ? { ...model, availability: ORDER[rank] } : model));
}

/** What the order of a country's lists rests on. Three empty answers mean the catalog knows nothing about it. */
export function getPickerSources(country: string): PickerSources {
  return sourcesFor(normalizeCountry(country));
}
