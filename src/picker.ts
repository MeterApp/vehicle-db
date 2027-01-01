import { getCatalogStore } from "./store";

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
  const key = name
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/(\d)\.(?=\d)/g, "$1\u0000")
    .replace(/[^\p{L}\p{N}+\u0000]+/gu, "");
  return key || name;
}

let _makeKeys: string[] | undefined;
let _makeIdxByKey: Map<string, number[]> | undefined;
const modelKeys = new Map<number, string>();

function ensureMakeKeys(): { makeKeys: string[]; makeIdxByKey: Map<string, number[]> } {
  if (!_makeKeys) {
    const { makes } = getCatalogStore().raw;
    _makeKeys = new Array(makes.length);
    _makeIdxByKey = new Map();
    for (let i = 0; i < makes.length; i++) {
      const key = nameKey(makes[i]!.make_name);
      _makeKeys[i] = key;
      const list = _makeIdxByKey.get(key);
      if (list) list.push(i);
      else _makeIdxByKey.set(key, [i]);
    }
  }
  return { makeKeys: _makeKeys, makeIdxByKey: _makeIdxByKey! };
}

function modelKey(nameIndex: number): string {
  let key = modelKeys.get(nameIndex);
  if (key === undefined) {
    key = nameKey(getCatalogStore().raw.modelNames[nameIndex]!);
    modelKeys.set(nameIndex, key);
  }
  return key;
}

function normalizeCountry(country: string): string {
  const code = country.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) {
    throw new RangeError(`country must be an ISO 3166-1 alpha-2 code such as "DE", got "${country}"`);
  }
  return code === "UK" ? "GB" : code;
}

function sourcesFor(country: string): PickerSources {
  const { raw } = getCatalogStore();
  const countrySourceIds = raw.sources
    .filter((source) => source.markets.includes(country))
    .map((source) => source.source_id);
  const region = EEA.has(country) ? EEA_SOURCES : country === "JP" ? JP_SOURCES : [];
  return {
    country,
    countrySourceIds,
    reviewedRows: raw.reviewedMarketSets.some((set) => set.includes(country)),
    regionSourceIds: region.filter((id) => !countrySourceIds.includes(id)),
  };
}

interface Scope {
  countryMask: Uint32Array;
  regionMask: Uint32Array;
  hasCountry: boolean;
  hasRegion: boolean;
  /** 1-based `reviewedMarketSetIdx` flags: `reviewedSets[idx] === 1` iff that set includes `country`. */
  reviewedSets: Uint8Array;
  hasReviewed: boolean;
}

const scopes = new Map<string, Scope>();
function scopeOf(country: string): Scope {
  let scope = scopes.get(country);
  if (!scope) {
    const store = getCatalogStore();
    const { raw } = store;
    const sources = sourcesFor(country);
    const toIndices = (ids: readonly string[]) =>
      ids.map((id) => store.sourceIdxById.get(id)).filter((i): i is number => i !== undefined);
    const cIdx = toIndices(sources.countrySourceIds);
    const rIdx = toIndices(sources.regionSourceIds);
    const reviewedSets = new Uint8Array(raw.reviewedMarketSets.length + 1);
    let hasReviewed = false;
    for (let i = 0; i < raw.reviewedMarketSets.length; i++) {
      if (raw.reviewedMarketSets[i]!.includes(country)) {
        reviewedSets[i + 1] = 1;
        hasReviewed = true;
      }
    }
    scope = {
      countryMask: store.makeSourceMaskWords(cIdx),
      regionMask: store.makeSourceMaskWords(rIdx),
      hasCountry: cIdx.length > 0,
      hasRegion: rIdx.length > 0,
      reviewedSets,
      hasReviewed,
    };
    if (scope.hasCountry || scope.hasRegion || hasReviewed) scopes.set(country, scope);
  }
  return scope;
}

function groupRank(g: number, scope: Scope): number {
  const store = getCatalogStore();
  const { raw } = store;
  const ssIdx = raw.sourceSetIdx[g]!;
  if (
    (scope.hasCountry && store.sourceSetMatchesMask(ssIdx, scope.countryMask)) ||
    (scope.hasReviewed && scope.reviewedSets[raw.reviewedMarketSetIdx[g]!] === 1)
  ) {
    return 0;
  }
  return scope.hasRegion && store.sourceSetMatchesMask(ssIdx, scope.regionMask) ? 1 : 2;
}

function allowedTypeFlags(types: readonly number[]): Uint8Array {
  const store = getCatalogStore();
  const flags = new Uint8Array(store.raw.vehicleTypes.length);
  for (const id of types) {
    const idx = store.typeIdxById.get(id);
    if (idx !== undefined) flags[idx] = 1;
  }
  return flags;
}

/** Best evidence per make and model name around a year. */
function evidence(year: number, typeFlags: Uint8Array, scope: Scope, make?: string): Map<string, number> {
  const store = getCatalogStore();
  const { raw } = store;
  const { makeKeys, makeIdxByKey } = ensureMakeKeys();
  const best = new Map<string, number>();

  if (make !== undefined) {
    const indices = makeIdxByKey.get(make) ?? [];
    for (const mIdx of indices) {
      const from = raw.makeOffsets[mIdx]!;
      const to = raw.makeOffsets[mIdx + 1]!;
      for (let g = from; g < to; g++) {
        if (typeFlags[raw.typeIdx[g]!] === 0) continue;
        const rank = groupRank(g, scope);
        if (rank === 2) continue;
        let inWindow = false;
        for (let y = year - YEAR_TOLERANCE; y <= year + YEAR_TOLERANCE; y++) {
          if (store.groupHasYear(g, y)) {
            inWindow = true;
            break;
          }
        }
        if (!inWindow) continue;
        const key = `${make}:${modelKey(raw.nameIdx[g]!)}`;
        if (rank < (best.get(key) ?? 2)) best.set(key, rank);
      }
    }
    return best;
  }

  for (let y = year - YEAR_TOLERANCE; y <= year + YEAR_TOLERANCE; y++) {
    const groups = store.getYearGroups(y);
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i]!;
      if (typeFlags[raw.typeIdx[g]!] === 0) continue;
      const rank = groupRank(g, scope);
      if (rank === 2) continue;
      const key = `${makeKeys[raw.makeIdx[g]!]!}:${modelKey(raw.nameIdx[g]!)}`;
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
  const store = getCatalogStore();
  const { raw } = store;
  const typeFlags = allowedTypeFlags(options.vehicleTypeIds ?? DEFAULT_TYPES);
  const years: number[] = [];
  for (const year of store.yearsSorted) {
    const groups = store.getYearGroups(year);
    for (let i = 0; i < groups.length; i++) {
      if (typeFlags[raw.typeIdx[groups[i]!]!] === 1) {
        years.push(year);
        break;
      }
    }
  }
  return years.sort((a, b) => b - a);
}

/** The makes of a year, one entry per name; with `country`, those known there or in its region first. */
export function getPickerMakes(options: PickerMakesOptions): PickerMake[] {
  const store = getCatalogStore();
  const { raw, makeIds } = store;
  const { makeKeys } = ensureMakeKeys();
  const typeFlags = allowedTypeFlags(options.vehicleTypeIds ?? DEFAULT_TYPES);
  const scope = options.country === undefined ? undefined : scopeOf(normalizeCountry(options.country));
  const found = scope && evidence(options.year, typeFlags, scope);
  const makes = new Map<string, { makeId: number; rank: number }>();

  const groups = store.getYearGroups(options.year);
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i]!;
    if (typeFlags[raw.typeIdx[g]!] === 0) continue;
    const mIdx = raw.makeIdx[g]!;
    const make = makeKeys[mIdx]!;
    const makeId = makeIds[mIdx]!;
    const rank = found?.get(`${make}:${modelKey(raw.nameIdx[g]!)}`) ?? 2;
    const entry = makes.get(make);
    if (!entry) makes.set(make, { makeId, rank });
    else {
      entry.rank = Math.min(entry.rank, rank);
      entry.makeId = Math.min(entry.makeId, makeId);
    }
  }

  return [...makes.values()]
    .map(({ makeId, rank }) => ({ makeId, makeName: store.makeNameById.get(makeId)!, rank }))
    .sort((a, b) => known(a.rank) - known(b.rank) || byName.compare(a.makeName, b.makeName))
    .map(({ rank, ...make }) => (scope ? { ...make, availability: ORDER[rank] } : make));
}

/** The models of a make and year, one entry per name; with `country`, those known there or in its region first. */
export function getPickerModels(options: PickerModelsOptions): PickerModel[] {
  const store = getCatalogStore();
  const { raw, makeIds, typeIds } = store;
  const { makeKeys, makeIdxByKey } = ensureMakeKeys();
  const types = options.vehicleTypeIds ?? DEFAULT_TYPES;
  const typeFlags = allowedTypeFlags(types);
  const scope = options.country === undefined ? undefined : scopeOf(normalizeCountry(options.country));

  const mIdx = store.makeIdxById.get(options.makeId);
  if (mIdx === undefined) return [];
  const make = makeKeys[mIdx]!;
  const found = scope && evidence(options.year, typeFlags, scope, make);

  const grouped = new Map<string, number[]>();
  for (const idx of makeIdxByKey.get(make) ?? []) {
    const from = raw.makeOffsets[idx]!;
    const to = raw.makeOffsets[idx + 1]!;
    for (let g = from; g < to; g++) {
      if (typeFlags[raw.typeIdx[g]!] === 0 || !store.groupHasYear(g, options.year)) continue;
      const key = modelKey(raw.nameIdx[g]!);
      const list = grouped.get(key);
      if (list) list.push(g);
      else grouped.set(key, [g]);
    }
  }

  return [...grouped]
    .map(([key, gs]) => {
      // Preserve legacy tie-break: country rank, caller's type order, lowest modelId.
      gs.sort(
        (a, b) =>
          (scope ? groupRank(a, scope) - groupRank(b, scope) : 0) ||
          types.indexOf(typeIds[raw.typeIdx[a]!]!) - types.indexOf(typeIds[raw.typeIdx[b]!]!) ||
          raw.modelIds[a]! - raw.modelIds[b]!,
      );
      const best = gs[0]!;
      const names = gs.map((g) => raw.modelNames[raw.nameIdx[g]!]!);
      const chosenMakeId = makeIds[raw.makeIdx[best]!]!;
      return {
        rank: found?.get(`${make}:${key}`) ?? 2,
        modelId: raw.modelIds[best]!,
        modelName: names.find(hasLowerCase) ?? names[0]!,
        makeId: chosenMakeId,
        makeName: store.makeNameById.get(chosenMakeId)!,
        vehicleTypeId: typeIds[raw.typeIdx[best]!]!,
      };
    })
    .sort((a, b) => known(a.rank) - known(b.rank) || byName.compare(a.modelName, b.modelName))
    .map(({ rank, ...model }) => (scope ? { ...model, availability: ORDER[rank] } : model));
}

/** What the order of a country's lists rests on. Three empty answers mean the catalog knows nothing about it. */
export function getPickerSources(country: string): PickerSources {
  return sourcesFor(normalizeCountry(country));
}
