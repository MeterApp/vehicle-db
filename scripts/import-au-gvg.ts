/**
 * Refreshes the normalized Australian Green Vehicle Guide source snapshot.
 *
 * The Green Vehicle Guide (Department of Infrastructure, Transport, Regional
 * Development, Communications, Sport and the Arts) lists the new light
 * vehicles (up to 3.5 t GVM) offered for sale in Australia since 2004, as
 * their fuel consumption labels are filed under ADR 81/02. Each vehicle has
 * the year its model was released in Australia and the year it stopped being
 * current (0 while still on sale), so a model is listed for every year in
 * between. Only make, model and year names are kept: factual names, attributed
 * to the Commonwealth of Australia.
 *
 * Usage:
 *   npx tsx scripts/import-au-gvg.ts                 # fetch every page at 1 request a second
 *   npx tsx scripts/import-au-gvg.ts --input <dir>   # read saved search pages (<n>.json)
 *   npx tsx scripts/import-au-gvg.ts --prune         # drop entries the guide no longer lists
 */
import fs from "fs";
import path from "path";
import {
  assertNoIdCollision,
  compareStrings,
  normalizeName,
  stableSourceId,
  writeSnapshot,
  type SourceCatalog,
} from "./catalog-types";

const SOURCE_PAGE = "https://www.greenvehicleguide.gov.au/";
const SEARCH_URL = "https://greenvehicleguide.gov.au/api/public/vehicles/search";
/** The largest page size the public search accepts. */
const PAGE_SIZE = 200;
const REQUEST_INTERVAL_MS = 1000;
const DEFAULT_OUT_PATH = path.join(__dirname, "..", "data", "sources", "au-gvg.json");

/** The vehicle fields this importer reads from one search result. */
export interface GvgVehicle {
  make: string;
  model: string;
  bodyStyle: string;
  vehicleClassDesc?: string | null;
  modelReleaseYear: number;
  /** The year the vehicle stopped being current; 0 while it is still on sale. */
  nonCurrentOnYear?: number | null;
}

const PASSENGER_CAR = { id: 2, name: "Passenger Car" };
const TRUCK = { id: 3, name: "Truck" };
const MPV = { id: 7, name: "Multipurpose Passenger Vehicle (MPV)" };
/** The types a light vehicle can be filed under: a catalog row of another type (a motorcycle, "Other Vehicle") is not the same vehicle. */
const TYPES_BY_ID = new Map([PASSENGER_CAR, TRUCK, MPV].map((type) => [type.id, type]));

/** Utes, cab-chassis and vans are goods vehicles; SUVs, people movers and light buses are MPVs, as vPIC files them. */
export function vehicleTypeOf(vehicle: Pick<GvgVehicle, "bodyStyle" | "vehicleClassDesc">): { id: number; name: string } {
  const body = vehicle.bodyStyle.trim().toLowerCase();
  if (body === "utility" || body === "cab-chassis" || body === "van") return TRUCK;
  if (body === "suv" || body === "light bus" || /people mover/i.test(vehicle.vehicleClassDesc ?? "")) return MPV;
  return PASSENGER_CAR;
}

/** Placeholders, not names. */
export function isUsefulModelName(value: string): boolean {
  const normalized = normalizeName(value);
  return Boolean(normalized) && !["N/A", "NA", "OTHER", "UNKNOWN"].includes(normalized);
}

/**
 * Words the guide adds to a model name that describe one specification, not
 * the model: drivetrain, engine size, fuel, power, gearbox, door count and
 * Jaguar Land Rover's engine codes ("VELAR D240 2.0L DIESEL").
 */
const SPEC_WORD = /^(?:AWD|FWD|RWD|4WD|2WD|4X4|4X2|ALL4|DIESEL|PETROL|LPG|LPI|CVT|DCT|AUTO|MANUAL|AT\d|MT\d|\d+AT|\d+MT|\d\.\dL?|\dL|\d\.\dT|\d+KW|\d+DR|[DP]\d{3}|-)$/;

/** A body style filed as the whole model name ("UTILITY", "VAN"): no model at all. */
const BODY_ONLY = /^(?:UTILITY|UTE|VAN|WAGON|SEDAN|HATCH|COUPE|CAB CHASSIS)$/;

/**
 * Strips what the guide adds around a model name: a parenthesis, a repeated
 * make, a chassis code after a dash, and specification words. Empty when
 * nothing but those is left ("2.0T 8AT", "MAHINDRA", "UTILITY").
 */
export function cleanModelName(makeName: string, modelName: string): string {
  let name = normalizeName(modelName.replace(/\([^)]*\)/g, " "));
  name = name.replace(/\s+-\s+[A-Z]\d{2}$/, "");
  if (name === makeName) return "";
  if (name.startsWith(`${makeName} `)) name = name.slice(makeName.length + 1);
  const words = name.split(" ").filter(Boolean);
  while (words.length > 0 && SPEC_WORD.test(words[words.length - 1])) words.pop();
  const cleaned = words.join(" ");
  return BODY_ONLY.test(cleaned) ? "" : cleaned;
}

/**
 * A platform or chassis code the guide files in place of a name: Porsche's
 * 970 and 982, Lamborghini's 724, Land Rover's LY, BMW's G26, Chery's J11FL.
 * Read only of names the catalog does not hold, so a real name of that shape
 * (Infiniti Q50, Volvo S60, Peugeot 308) is never dropped.
 */
export function isPlatformCode(name: string): boolean {
  return /^\d{3}$/.test(name) || /^[A-Z]{2}$/.test(name) || /^[A-Z]\d{2}[A-Z]{0,2}$/.test(name);
}

/** A leading chassis code before a model name ("ZE1 LEAF", "L460 RANGE ROVER"). */
const LEADING_CODE = /^[A-Z]+\d+[A-Z]*\d*$/;

/** A name up to spaces and punctuation, as the market answers compare names. */
export const compactName = (name: string) => name.toUpperCase().replace(/[^A-Z0-9]/g, "");

/**
 * The catalog's own spelling of a guide name, when the guide adds words after
 * it ("D-MAX RG", "CERATO HATCH", "TORRES HYBRID"): the longest leading part
 * of the name that the catalog already holds for the make. Null when no part
 * of it is known.
 */
export function knownStem(makeName: string, modelName: string, known: ReadonlyMap<string, ReadonlyMap<string, string>>): string | null {
  const names = known.get(makeName);
  if (!names) return null;
  const words = modelName.split(" ");
  const starts = words.length > 1 && LEADING_CODE.test(words[0]) ? [0, 1] : [0];
  for (const start of starts) {
    for (let end = words.length; end > start; end--) {
      const spelled = names.get(compactName(words.slice(start, end).join(" ")));
      if (spelled) return spelled;
    }
  }
  return null;
}

/**
 * Reviewed corrections of guide names: its misspellings, its own word order and
 * names that are a brand line, not a model (null). Keyed by make, then by the
 * cleaned guide name.
 */
export const RENAMES: Readonly<Record<string, Readonly<Record<string, string | null>>>> = {
  KIA: { SORRENTO: "SORENTO" },
  SSANGYONG: { KORRANDO: "KORANDO" },
  VOLKSWAGEN: { "THE BEETLE": "BEETLE" },
  TOYOTA: { PRADO: "LAND CRUISER PRADO" },
  MG: { "IM IM5": "IM5", "IM IM6": "IM6" },
  HOLDEN: { RODEO2: "RODEO" },
  "MERCEDES-BENZ": { "MERCEDES-MAYBACH": null },
};

/** The name a guide vehicle is listed under, or null when it names no model. */
export function listedName(makeName: string, modelName: string, known: ReadonlyMap<string, ReadonlyMap<string, string>>): string | null {
  if (!isUsefulModelName(modelName)) return null;
  let cleaned: string | null = cleanModelName(makeName, modelName);
  const renamed = RENAMES[makeName]?.[cleaned];
  if (renamed !== undefined) cleaned = renamed;
  if (!cleaned) return null;
  const stem = knownStem(makeName, cleaned, known);
  if (stem) return stem;
  return isPlatformCode(cleaned) ? null : cleaned;
}

/**
 * How many years after its release one guide entry is taken to show the model
 * on sale. The guide's own status lags both ways: it marks entries
 * non-current when it tidies up, sometimes years late (the 2015 DB9 GT in
 * 2024), and keeps hundreds of long-gone models current (a 2014 McLaren 650S,
 * a 2015 Ford Mondeo). A model that stays on sale gets new entries as it is
 * updated, so its later years come from those.
 */
export const MAX_YEARS_AFTER_RELEASE = 2;

/** The years one guide entry shows a model on sale in Australia: from its release to the year it stopped, at most `MAX_YEARS_AFTER_RELEASE` later, current or not. */
export function currentYears(vehicle: Pick<GvgVehicle, "modelReleaseYear" | "nonCurrentOnYear">, lastYear: number): number[] {
  const from = vehicle.modelReleaseYear;
  if (!Number.isInteger(from) || from < 1990 || from > lastYear) return [];
  const stopped = vehicle.nonCurrentOnYear && vehicle.nonCurrentOnYear >= from ? vehicle.nonCurrentOnYear : lastYear;
  const until = Math.min(stopped, from + MAX_YEARS_AFTER_RELEASE, lastYear);
  const years: number[] = [];
  for (let year = from; year <= until; year++) years.push(year);
  return years;
}

interface RawEntry {
  year: number;
  makeName: string;
  modelName: string;
  vehicleTypeId: number;
}

/**
 * The model names the rest of the catalog holds, per make (compact name to
 * spelling), from a built `data/compact.json` without this source's own rows,
 * so a refresh never reads its previous names back as known.
 */
export function knownCatalogNames(compactPath: string): Map<string, Map<string, string>> {
  return readCatalogNames(compactPath).names;
}

/** One row the rest of the catalog already holds for a make and model in a year: its spelling and vehicle type. */
export interface CatalogRow {
  spelling: string;
  vehicleTypeId: number;
}

/**
 * The car, truck and MPV rows the rest of the catalog holds, keyed
 * `MAKE|COMPACTNAME|YEAR`. A guide vehicle whose model the catalog already
 * holds is listed only on these rows: it adds Australian evidence to them,
 * never a year, a spelling or a type the catalog did not have, so it cannot
 * change which name a request resolves to (2.109.0 did: "MX 5", "M-CLASS"
 * in the ML-Class years).
 */
export function knownCatalogRows(compactPath: string): Map<string, CatalogRow[]> {
  return readCatalogNames(compactPath).rows;
}

function readCatalogNames(compactPath: string): { names: Map<string, Map<string, string>>; rows: Map<string, CatalogRow[]> } {
  const catalog = JSON.parse(fs.readFileSync(compactPath, "utf8")) as {
    sources: { source_id: string }[];
    makes: { make_id: number; make_name: string }[];
    modelNames: string[];
    models: number[][];
  };
  const own = catalog.sources.findIndex((source) => source.source_id === "au-gvg");
  const ownBit = own >= 0 ? 2 ** own : 0;
  const makeNames = new Map(catalog.makes.map((make) => [make.make_id, make.make_name]));
  const known = new Map<string, Map<string, string>>();
  const rows = new Map<string, CatalogRow[]>();
  for (const row of catalog.models) {
    if (ownBit && (row[5] & ~ownBit) === 0) continue;
    const makeName = makeNames.get(row[1]);
    if (!makeName) continue;
    const names = known.get(makeName) ?? new Map<string, string>();
    const spelling = catalog.modelNames[row[3]];
    if (!names.has(compactName(spelling))) names.set(compactName(spelling), spelling);
    known.set(makeName, names);
    if (!TYPES_BY_ID.has(row[4])) continue;
    const key = `${makeName}|${compactName(spelling)}|${row[0]}`;
    const list = rows.get(key) ?? [];
    if (!list.some((r) => r.spelling === spelling && r.vehicleTypeId === row[4])) list.push({ spelling, vehicleTypeId: row[4] });
    rows.set(key, list);
  }
  return { names: known, rows };
}

/** The existing row a guide vehicle joins: the one of the guide's type, else the one of the lowest type. */
export function joinedRow(guideTypeId: number, rows: readonly CatalogRow[]): CatalogRow {
  return rows.find((row) => row.vehicleTypeId === guideTypeId) ?? [...rows].sort((a, b) => a.vehicleTypeId - b.vehicleTypeId)[0];
}

/** The model IDs other sources already use in a built `data/compact.json`: this source's hashed IDs must not land on one. */
export function catalogModelIds(compactPath: string): Set<number> {
  const catalog = JSON.parse(fs.readFileSync(compactPath, "utf8")) as { sources: { source_id: string }[]; models: number[][] };
  const own = catalog.sources.findIndex((source) => source.source_id === "au-gvg");
  const ownBit = own >= 0 ? 2 ** own : 0;
  return new Set(catalog.models.filter((row) => !ownBit || (row[5] & ~ownBit) !== 0).map((row) => row[2]));
}

/** A stable ID for a key, salted until it misses every ID in `taken` ("ZEEKR X" hashes onto a Lexus RX330). */
export function freeSourceId(key: string, taken: ReadonlySet<number>): number {
  let id = stableSourceId(key);
  for (let salt = 1; taken.has(id); salt++) id = stableSourceId(`${key}:${salt}`);
  return id;
}

export function buildSourceCatalog(
  vehicles: readonly GvgVehicle[],
  retrievedAt = new Date().toISOString().slice(0, 10),
  lastYear = Number(retrievedAt.slice(0, 4)),
  known: ReadonlyMap<string, ReadonlyMap<string, string>> = new Map(),
  takenModelIds: ReadonlySet<number> = new Set(),
  knownRows: ReadonlyMap<string, readonly CatalogRow[]> = new Map(),
): SourceCatalog {
  const entries = new Map<string, RawEntry>();
  const usedTypes = new Map<number, string>();
  for (const vehicle of vehicles) {
    const makeName = normalizeName(vehicle.make ?? "");
    const modelName = makeName ? listedName(makeName, vehicle.model ?? "", known) : null;
    if (!modelName) continue;
    const guideType = vehicleTypeOf(vehicle);
    const heldByCatalog = known.get(makeName)?.has(compactName(modelName)) ?? false;
    for (const year of currentYears(vehicle, lastYear)) {
      let listed = { modelName, vehicleTypeId: guideType.id };
      if (heldByCatalog) {
        const rows = knownRows.get(`${makeName}|${compactName(modelName)}|${year}`);
        // A year, spelling or type the catalog does not hold for the model would change what a name resolves to.
        if (!rows?.length) continue;
        const joined = joinedRow(guideType.id, rows);
        listed = { modelName: joined.spelling, vehicleTypeId: joined.vehicleTypeId };
      }
      const key = `${year}\u0000${makeName}\u0000${listed.modelName}\u0000${listed.vehicleTypeId}`;
      if (entries.has(key)) continue;
      entries.set(key, { year, makeName, modelName: listed.modelName, vehicleTypeId: listed.vehicleTypeId });
      usedTypes.set(listed.vehicleTypeId, TYPES_BY_ID.get(listed.vehicleTypeId)!.name);
    }
  }

  const makeNames = [...new Set([...entries.values()].map((entry) => entry.makeName))].sort(compareStrings);
  const modelNames = [...new Set([...entries.values()].map((entry) => entry.modelName))].sort(compareStrings);
  const modelNameIndexes = new Map(modelNames.map((name, index) => [name, index]));
  const makeIds = new Map<string, number>();
  const usedMakeIds = new Map<number, string>();
  const usedModelIds = new Map<number, string>();

  const makes = makeNames.map((makeName) => {
    const idKey = `au-gvg:make:${makeName}`;
    const makeId = stableSourceId(idKey);
    assertNoIdCollision(usedMakeIds, makeId, idKey, "Make");
    makeIds.set(makeName, makeId);
    return { make_id: makeId, make_name: makeName };
  });

  const modelIds = new Map<string, number>();
  const models: SourceCatalog["models"] = [...entries.values()]
    .sort(
      (left, right) =>
        left.year - right.year ||
        compareStrings(left.makeName, right.makeName) ||
        compareStrings(left.modelName, right.modelName) ||
        left.vehicleTypeId - right.vehicleTypeId,
    )
    .map((entry) => {
      const modelKey = `au-gvg:model:${entry.makeName}:${entry.modelName}`;
      let modelId = modelIds.get(modelKey);
      if (modelId === undefined) {
        modelId = freeSourceId(modelKey, takenModelIds);
        assertNoIdCollision(usedModelIds, modelId, modelKey, "Model");
        modelIds.set(modelKey, modelId);
      }
      return [entry.year, makeIds.get(entry.makeName)!, modelId, modelNameIndexes.get(entry.modelName)!, entry.vehicleTypeId];
    });

  const vehicleTypes = [...usedTypes.entries()]
    .sort(([left], [right]) => left - right)
    .map(([id, name]) => ({ vehicle_type_id: id, vehicle_type_name: name }));

  return {
    metadata: {
      id: "au-gvg",
      name: "Australian Green Vehicle Guide",
      url: SOURCE_PAGE,
      license: "© Commonwealth of Australia (factual make, model and year names only)",
      licenseUrl: "https://www.infrastructure.gov.au/copyright",
      region: "Australia",
      description:
        "New light vehicles (up to 3.5 t GVM) offered for sale in Australia since 2004, listed for each year from their Australian release until they stopped being current.",
      retrievedAt,
    },
    vehicleTypes,
    makes,
    modelNames,
    models,
  };
}

interface SearchPage {
  totalCount: number;
  vehicles: GvgVehicle[];
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchPage(pageNumber: number): Promise<SearchPage> {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(SEARCH_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", "User-Agent": "MeterApp-vehicle-db-source-refresh" },
      body: JSON.stringify({ pageNumber, pageSize: PAGE_SIZE }),
    });
    if (response.ok) return (await response.json()) as SearchPage;
    if (attempt >= 3) throw new Error(`HTTP ${response.status} for search page ${pageNumber}`);
    await delay(REQUEST_INTERVAL_MS * 5 * attempt);
  }
}

async function fetchAll(): Promise<GvgVehicle[]> {
  const vehicles: GvgVehicle[] = [];
  const first = await fetchPage(1);
  vehicles.push(...first.vehicles);
  const pages = Math.ceil(first.totalCount / PAGE_SIZE);
  for (let page = 2; page <= pages; page++) {
    await delay(REQUEST_INTERVAL_MS);
    vehicles.push(...(await fetchPage(page)).vehicles);
    if (page % 10 === 0) console.log(`  page ${page}/${pages}`);
  }
  if (vehicles.length < first.totalCount) throw new Error(`Read ${vehicles.length} of ${first.totalCount} vehicles`);
  return vehicles;
}

/** Saved search pages, as `--input` reads them: one `<n>.json` per page. */
export function readSavedPages(directory: string): GvgVehicle[] {
  const files = fs.readdirSync(directory).filter((name) => /^\d+\.json$/.test(name)).sort((a, b) => parseInt(a) - parseInt(b));
  const pages = files.map((name) => JSON.parse(fs.readFileSync(path.join(directory, name), "utf8")) as SearchPage);
  const vehicles = pages.flatMap((page) => page.vehicles);
  const total = pages[0]?.totalCount ?? 0;
  if (vehicles.length < total) throw new Error(`${directory} holds ${vehicles.length} of ${total} vehicles`);
  return vehicles;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let input: string | undefined;
  let outPath = DEFAULT_OUT_PATH;
  let prune = false;
  for (let index = 0; index < args.length; index++) {
    if (args[index] === "--input") input = path.resolve(args[++index]);
    else if (args[index] === "--out") outPath = path.resolve(args[++index]);
    else if (args[index] === "--prune") prune = true;
    else throw new Error(`Unknown argument: ${args[index]}`);
  }

  const vehicles = input ? readSavedPages(input) : await fetchAll();
  console.log(`${vehicles.length.toLocaleString()} vehicles read`);
  const compactPath = path.join(__dirname, "..", "data", "compact.json");
  const catalog = writeSnapshot(outPath, buildSourceCatalog(vehicles, undefined, undefined, knownCatalogNames(compactPath), catalogModelIds(compactPath), knownCatalogRows(compactPath)), prune);
  console.log("\nDone!");
  console.log(`  Makes:         ${catalog.makes.length.toLocaleString()}`);
  console.log(`  Model names:   ${catalog.modelNames.length.toLocaleString()}`);
  console.log(`  Model entries: ${catalog.models.length.toLocaleString()}`);
  console.log(`  Output:        ${outPath}`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
