import { writeEuropeanEvidence } from "./source-evidence";
/**
 * Refreshes the normalized Netherlands vehicle register snapshot from the RDW
 * (Dienst Wegverkeer) open data set "Gekentekende voertuigen".
 *
 * The register lists every vehicle currently licensed in the Netherlands with
 * its make, commercial name, vehicle type, and date of first admission, and
 * is republished daily. Because the Socrata API aggregates server-side, one
 * request per year returns make/model counts instead of the individual
 * records, and the current year is available within days of registration.
 *
 * Usage:
 *   npx tsx scripts/import-rdw-nl.ts
 *   npx tsx scripts/import-rdw-nl.ts --start-year 1990 --end-year 2026
 *   npx tsx scripts/import-rdw-nl.ts --min-count 3
 *   npx tsx scripts/import-rdw-nl.ts --raw-out rows.json   # keep aggregated rows
 *   npx tsx scripts/import-rdw-nl.ts --input rows.json      # rebuild offline
 *   npx tsx scripts/import-rdw-nl.ts --prune                # drop entries the register no longer lists
 *   npx tsx scripts/import-rdw-nl.ts --volume-only          # rewrite only the register volume evidence
 *   npx tsx scripts/import-rdw-nl.ts --derivatives-only     # add only the reviewed body derivatives
 *   npx tsx scripts/import-rdw-nl.ts --start-year 2026 --rows-only   # add one window's rows; register volume and body evidence stay whole
 *   npx tsx scripts/import-rdw-nl.ts --body-raw-out body.json / --body-input body.json
 *
 * Body derivatives such as "M3 COUPE" are added only through the reviewed
 * mappings in data/evidence/rdw-nl-body-derivatives.json: passenger cars of a
 * reviewed commercial name registered with the reviewed body (inrichting) count
 * towards the derivative for their year of first admission, and a year inside
 * the reviewed years is kept once it reaches minVehicles. `doors` narrows a
 * mapping to cars with that many side doors ("GOLF 3-DOOR"), `approval` to a
 * type-approval code that names the body ("GOLF VARIANT"). `van` maps a delivery
 * van (Bedrijfsauto) by its seats and size instead: "TRAFIC CREW VAN" has a second
 * row, "TRAFIC VAN L2" the long body. The observed years and
 * counts are written to data/evidence/rdw-nl-body-derivatives-observed.json.
 *
 * Set RDW_APP_TOKEN to raise the anonymous Socrata rate limit if needed.
 */
import fs from "fs";
import path from "path";
import {
  assertNoIdCollision,
  compareStrings,
  normalizeName,
  stableSourceId,
  withoutReviewedNames,
  writeSnapshot,
  type SourceCatalog,
} from "./catalog-types";
import { registerVolumePath, VolumeCounter, writeRegisterVolume } from "./register-volume";
import {
  normalizeMakeName,
  normalizeModelName,
  spellingKey,
  splitSubBrand,
} from "./european-names";

const SOURCE_PAGE =
  "https://opendata.rdw.nl/Voertuigen/Open-Data-RDW-Gekentekende_voertuigen/m9d7-ebf2";
const RESOURCE_URL = "https://opendata.rdw.nl/resource/m9d7-ebf2.json";
const DEFAULT_OUT_PATH = path.join(__dirname, "..", "data", "sources", "rdw-nl.json");
const DEFAULT_START_YEAR = 1990;
const DEFAULT_MIN_COUNT = 3;
const PAGE_SIZE = 50_000;
const DERIVATIVES_PATH = path.join(__dirname, "..", "data", "evidence", "rdw-nl-body-derivatives.json");
const OBSERVED_PATH = path.join(__dirname, "..", "data", "evidence", "rdw-nl-body-derivatives-observed.json");
const PASSENGER_CAR = "Personenauto";

const DELIVERY_VAN = "Bedrijfsauto";

/** RDW vehicle kind (voertuigsoort) to catalog vehicle type. */
const VEHICLE_TYPE_MAP = new Map<string, { id: number; name: string }>([
  ["Motorfiets", { id: 1, name: "Motorcycle" }],
  ["Personenauto", { id: 2, name: "Passenger Car" }],
  ["Bedrijfsauto", { id: 3, name: "Truck" }],
  ["Bus", { id: 5, name: "Bus" }],
]);

export interface RdwRow {
  type?: string | null;
  typegoedkeuringsnummer?: string | null;
  variant?: string | null;
  uitvoering?: string | null;
  /** Year of first admission (datum eerste toelating). */
  year: number;
  merk: string | null;
  handelsbenaming: string | null;
  voertuigsoort: string | null;
  n: number | string;
}

interface RawEntry {
  year: number;
  makeName: string;
  modelName: string;
  vehicleTypeId: number;
  count: number;
}

/** A reviewed body derivative read from the RDW body (inrichting) of a commercial name. */
export interface RdwBodyDerivative {
  /** Catalog make, after normalizeMakeName. */
  make: string;
  /** RDW merk value queried for the body rows. */
  registerMake: string;
  /** Commercial names (after normalizeModelName) whose registrations count. Empty only for a `van`, which has a pattern. */
  commercialNames: string[];
  /** RDW inrichting value, e.g. "coupe", or every value the register files the body under. */
  inrichting: string | string[];
  /** RDW side doors (aantal_deuren, tailgate not counted): 2 is the three-door hatchback. Unset counts every car. */
  doors?: number;
  /** Length in cm (lengte), for a body the register files under the same inrichting as a longer one (Fiat Tipo hatchback and estate). */
  length?: Range;
  /** Wheelbase in cm (wielbasis), for a short body the register files under the same inrichting as the long one (Wrangler two-door and Unlimited). */
  wheelbase?: Range;
  /** Type-approval code of the body, where the register files other bodies of the name under the same inrichting (Golf Variant and hatchback). */
  approval?: RdwApproval;
  /** Set for a delivery van: which commercial names, seats and body sizes are this van. */
  van?: RdwVanBody;
  /** Catalog model name, e.g. "M3 COUPE". */
  model: string;
  bodyStyle: string;
  /** Years of first admission in which the maker's designation applies. */
  years: { from: number; to: number };
  minVehicles: number;
  note?: string;
}

interface Range {
  from: number;
  to: number;
}

/** The maker's type-approval code: the whole `type` ("1KM"), or the start of the `variant` ("SE" in SEBCBX01). */
export interface RdwApproval {
  type?: string;
  variantPrefix?: string;
}

/**
 * A delivery van body. The register files every closed van as "gesloten opbouw", under hundreds of
 * commercial names that spell out the engine and payload ("TRAFIC T27 L1/H1 2.0 DCI 66KW E4"), so a
 * van is told by pattern, seats and size.
 */
export interface RdwVanBody {
  /** Text every commercial name of the van contains, used to query the register. */
  registerName: string;
  /** Regular expression the normalized commercial name matches. */
  namePattern: string;
  /** Seats: 2-3 is the panel van, 4-7 the crew van with a second row. */
  seats: Range;
  /** Count vans without recorded seats too. Only where no crew van of the name is in the register. */
  seatsUnrecorded?: boolean;
  /** Sizes in cm; a van of any of them counts. Unset counts every size. */
  sizes?: { wheelbase?: Range; length?: Range }[];
}

/** Passenger cars of one make and body (and door count, when asked), grouped by commercial name and year of first admission. */
export interface RdwBodyRow {
  /** Set when the rows were counted for one number of side doors only. */
  doors?: number;
  /** Set when the rows were counted for one range of lengths only. */
  length?: Range;
  /** Set when the rows were counted for one range of wheelbases only. */
  wheelbase?: Range;
  /** Set when the rows were counted for one type-approval code only. */
  approval?: RdwApproval;
  year: number;
  merk: string | null;
  handelsbenaming: string | null;
  inrichting: string | null;
  n: number | string;
  /** Set when the rows are delivery vans: the registerName they were queried by, and their seats and size (cm). */
  van?: { registerName: string; seats?: number; wheelbase?: number; length?: number };
}

export interface RdwDerivativeObservation {
  make: string;
  model: string;
  inrichting: string | string[];
  doors?: number;
  length?: Range;
  wheelbase?: Range;
  approval?: RdwApproval;
  van?: RdwVanBody;
  years: { year: number; vehicles: number; commercialNames: number }[];
}

export function loadBodyDerivatives(filePath = DERIVATIVES_PATH): RdwBodyDerivative[] {
  const reviewed = JSON.parse(fs.readFileSync(filePath, "utf8")) as { derivatives: RdwBodyDerivative[] };
  return reviewed.derivatives;
}

function soqlString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function bodiesOf(derivative: RdwBodyDerivative): string[] {
  return Array.isArray(derivative.inrichting) ? derivative.inrichting : [derivative.inrichting];
}

const within = (value: number | undefined, range: Range | undefined): boolean =>
  range === undefined || (value !== undefined && value >= range.from && value <= range.to);

const rangeKey = (range: Range | undefined): string => (range ? `${range.from}-${range.to}` : "");

const approvalKey = (approval: RdwApproval | undefined): string => (approval ? `${approval.type ?? ""}/${approval.variantPrefix ?? ""}` : "");

/** Whether a row of delivery vans is the reviewed van body. */
function isVanBody(van: RdwVanBody, row: NonNullable<RdwBodyRow["van"]>): boolean {
  if (row.registerName !== van.registerName) return false;
  if (row.seats === undefined ? !van.seatsUnrecorded : !within(row.seats, van.seats)) return false;
  return !van.sizes || van.sizes.some((size) => within(row.wheelbase, size.wheelbase) && within(row.length, size.length));
}

/** Fetches delivery-van counts per commercial name, year, seats and size for each reviewed van name. */
async function fetchVanRows(derivatives: RdwBodyDerivative[]): Promise<RdwBodyRow[]> {
  const rows: RdwBodyRow[] = [];
  const groups = new Map<string, { registerMake: string; inrichting: string; registerName: string }>();
  for (const derivative of derivatives) {
    if (!derivative.van) continue;
    const { registerMake, van: { registerName } } = derivative;
    for (const inrichting of bodiesOf(derivative)) groups.set([registerMake, inrichting, registerName].join("\u0000"), { registerMake, inrichting, registerName });
  }
  // The register writes an unknown size or seat count as 0 or leaves it out.
  const known = (value: string | undefined): number | undefined => Number(value) || undefined;
  for (const { registerMake, inrichting, registerName } of groups.values()) {
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const url = new URL(RESOURCE_URL);
      const fields = "handelsbenaming,y,aantal_zitplaatsen,wielbasis,lengte";
      url.searchParams.set("$select", fields.replace(",y,", ",date_extract_y(datum_eerste_toelating_dt) as y,") + ",count(*) as n");
      url.searchParams.set(
        "$where",
        `merk = ${soqlString(registerMake)} AND voertuigsoort = ${soqlString(DELIVERY_VAN)} AND inrichting = ${soqlString(inrichting)}` +
          ` AND handelsbenaming like ${soqlString(`%${registerName}%`)} AND datum_eerste_toelating_dt IS NOT NULL`,
      );
      url.searchParams.set("$group", fields);
      url.searchParams.set("$order", fields);
      url.searchParams.set("$limit", String(PAGE_SIZE));
      url.searchParams.set("$offset", String(offset));
      const page = (await fetchJson(url)) as { handelsbenaming?: string; y: string; aantal_zitplaatsen?: string; wielbasis?: string; lengte?: string; n: string }[];
      for (const row of page) {
        const van = { registerName, seats: known(row.aantal_zitplaatsen), wheelbase: known(row.wielbasis), length: known(row.lengte) };
        rows.push({ year: Number(row.y), merk: registerMake, handelsbenaming: row.handelsbenaming ?? null, inrichting, n: row.n, van });
      }
      if (page.length < PAGE_SIZE) break;
    }
    console.log(`${registerMake} ${registerName} vans: ${rows.length.toLocaleString()} grouped van rows so far`);
  }
  return rows;
}

/** Fetches passenger-car counts per commercial name and year for each reviewed make and body, and the van counts. */
export async function fetchBodyRows(derivatives: RdwBodyDerivative[]): Promise<RdwBodyRow[]> {
  const rows: RdwBodyRow[] = await fetchVanRows(derivatives);
  const groups = new Map<string, { registerMake: string; inrichting: string; doors?: number; length?: Range; wheelbase?: Range; approval?: RdwApproval }>();
  for (const derivative of derivatives) {
    if (derivative.van) continue;
    const { registerMake, doors, length, wheelbase, approval } = derivative;
    for (const inrichting of bodiesOf(derivative)) groups.set([registerMake, inrichting, doors ?? "", rangeKey(length), rangeKey(wheelbase), approvalKey(approval)].join("\u0000"), { registerMake, inrichting, doors, length, wheelbase, approval });
  }
  for (const { registerMake, inrichting, doors, length, wheelbase, approval } of groups.values()) {
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const url = new URL(RESOURCE_URL);
      url.searchParams.set("$select", "handelsbenaming,date_extract_y(datum_eerste_toelating_dt) as y,count(*) as n");
      url.searchParams.set(
        "$where",
        `merk = ${soqlString(registerMake)} AND voertuigsoort = ${soqlString(PASSENGER_CAR)} AND inrichting = ${soqlString(inrichting)}` +
          (doors === undefined ? "" : ` AND aantal_deuren = ${soqlString(String(doors))}`) +
          (length === undefined ? "" : ` AND lengte between ${length.from} and ${length.to}`) +
          (wheelbase === undefined ? "" : ` AND wielbasis between ${wheelbase.from} and ${wheelbase.to}`) +
          (approval?.type === undefined ? "" : ` AND type = ${soqlString(approval.type)}`) +
          (approval?.variantPrefix === undefined ? "" : ` AND starts_with(variant, ${soqlString(approval.variantPrefix)})`),
      );
      url.searchParams.set("$group", "handelsbenaming,y");
      url.searchParams.set("$order", "y,handelsbenaming");
      url.searchParams.set("$limit", String(PAGE_SIZE));
      url.searchParams.set("$offset", String(offset));
      const page = (await fetchJson(url)) as { handelsbenaming?: string; y?: string; n: string }[];
      for (const row of page) {
        rows.push({ year: Number(row.y), merk: registerMake, handelsbenaming: row.handelsbenaming ?? null, inrichting, n: row.n, ...(doors === undefined ? {} : { doors }), ...(length === undefined ? {} : { length }), ...(wheelbase === undefined ? {} : { wheelbase }), ...(approval === undefined ? {} : { approval }) });
      }
      if (page.length < PAGE_SIZE) break;
    }
    console.log(`${registerMake} ${inrichting}${doors === undefined ? "" : ` with ${doors} side doors`}: ${rows.length.toLocaleString()} grouped body rows so far`);
  }
  return rows;
}

/** The catalog vehicle type a derivative is published under: the one its register kind has. */
function derivativeTypeId({ van }: { van?: RdwVanBody }): number {
  return VEHICLE_TYPE_MAP.get(van ? DELIVERY_VAN : PASSENGER_CAR)!.id;
}

/** Years each reviewed derivative is published in, with the register counts behind them. */
export function observeBodyDerivatives(
  rows: RdwBodyRow[],
  derivatives: RdwBodyDerivative[],
  volume?: VolumeCounter,
): RdwDerivativeObservation[] {
  return derivatives.map((derivative) => {
    const names = new Set(derivative.commercialNames.map((name) => spellingKey(name)));
    const bodies = new Set(bodiesOf(derivative).map((body) => body.toLowerCase()));
    const { van } = derivative;
    const pattern = van && new RegExp(van.namePattern);
    const byYear = new Map<number, { vehicles: number; names: Set<string> }>();
    for (const row of rows) {
      const year = Number(row.year);
      if (!Number.isInteger(year) || year < derivative.years.from || year > derivative.years.to) continue;
      if (!bodies.has((row.inrichting ?? "").toLowerCase()) || row.doors !== derivative.doors || rangeKey(row.length) !== rangeKey(derivative.length) || rangeKey(row.wheelbase) !== rangeKey(derivative.wheelbase) || approvalKey(row.approval) !== approvalKey(derivative.approval)) continue;
      if (van ? !row.van || !isVanBody(van, row.van) : row.van) continue;
      const make = normalizeMakeName(row.merk);
      if (make !== derivative.make) continue;
      const model = normalizeModelName(row.handelsbenaming, make);
      if (!model || !(pattern ? pattern.test(model) : names.has(spellingKey(model)))) continue;
      const count = Number(row.n) || 0;
      const observed = byYear.get(year) ?? { vehicles: 0, names: new Set<string>() };
      observed.vehicles += count;
      observed.names.add(model);
      byYear.set(year, observed);
      // Rows already named as the derivative are counted by the base import.
      if (spellingKey(model) !== spellingKey(derivative.model)) volume?.add(derivative.make, derivative.model, derivativeTypeId(derivative), count);
    }
    const years = [...byYear.entries()]
      .filter(([, observed]) => observed.vehicles >= derivative.minVehicles)
      .sort(([left], [right]) => left - right)
      .map(([year, observed]) => ({ year, vehicles: observed.vehicles, commercialNames: observed.names.size }));
    const { make, model, inrichting, doors, length, wheelbase, approval } = derivative;
    return { make, model, inrichting, ...(doors === undefined ? {} : { doors }), ...(length === undefined ? {} : { length }), ...(wheelbase === undefined ? {} : { wheelbase }), ...(approval === undefined ? {} : { approval }), ...(van ? { van } : {}), years };
  });
}

async function fetchJson(url: URL): Promise<unknown> {
  const headers: Record<string, string> = { "User-Agent": "MeterApp-vehicle-db-source-refresh" };
  if (process.env.RDW_APP_TOKEN) headers["X-App-Token"] = process.env.RDW_APP_TOKEN;
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, { headers });
    if (response.ok) return response.json();
    if (attempt >= 3 || (response.status < 500 && response.status !== 429)) {
      throw new Error(`HTTP ${response.status} while requesting ${url}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 2_000 * attempt));
  }
}

async function fetchPage(year: number, offset: number, enriched = false): Promise<RdwRow[]> {
  const kinds = [...VEHICLE_TYPE_MAP.keys()].map((kind) => `"${kind}"`).join(",");
  const url = new URL(RESOURCE_URL);
  const fields = "merk,handelsbenaming,voertuigsoort" + (enriched ? ",type,typegoedkeuringsnummer,variant,uitvoering" : "");
  url.searchParams.set("$select", fields + ",count(*) as n");
  url.searchParams.set(
    "$where",
    `voertuigsoort in (${kinds}) AND datum_eerste_toelating >= "${year}0101" AND datum_eerste_toelating <= "${year}1231"`,
  );
  url.searchParams.set("$group", fields);
  url.searchParams.set("$order", fields);
  url.searchParams.set("$limit", String(PAGE_SIZE));
  url.searchParams.set("$offset", String(offset));

  const rows = (await fetchJson(url)) as Omit<RdwRow, "year">[];
  return rows.map((row) => ({ ...row, year }));
}

export async function fetchRows(startYear: number, endYear: number, enriched = false): Promise<RdwRow[]> {
  const rows: RdwRow[] = [];
  for (let year = startYear; year <= endYear; year++) {
    let yearRows = 0;
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const page = await fetchPage(year, offset, enriched);
      rows.push(...page);
      yearRows += page.length;
      if (page.length < PAGE_SIZE) break;
    }
    console.log(`${year}: ${yearRows.toLocaleString()} grouped rows`);
  }
  return rows;
}

export function buildSourceCatalog(
  rows: RdwRow[],
  options: {
    minCount?: number;
    retrievedAt?: string;
    volume?: VolumeCounter;
    /** Reviewed body derivative years (observeBodyDerivatives) to publish beside the register rows. */
    derivatives?: RdwDerivativeObservation[];
  } = {},
): SourceCatalog {
  const minCount = options.minCount ?? DEFAULT_MIN_COUNT;
  const retrievedAt = options.retrievedAt ?? new Date().toISOString().slice(0, 10);
  const normalized = new Map<string, RawEntry>();

  const merge = (entries: Map<string, RawEntry>, entry: RawEntry): void => {
    const key = [entry.year, entry.makeName, entry.modelName, entry.vehicleTypeId].join("\u0000");
    const existing = entries.get(key);
    if (existing) existing.count += entry.count;
    else entries.set(key, entry);
  };

  for (const row of rows) {
    const year = Number(row.year);
    const vehicleType = VEHICLE_TYPE_MAP.get(row.voertuigsoort ?? "");
    if (!Number.isInteger(year) || !vehicleType) continue;
    const reportedMake = normalizeMakeName(row.merk);
    if (!reportedMake) continue;
    const reportedModel = normalizeModelName(row.handelsbenaming, reportedMake);
    if (!reportedModel) continue;
    const [makeName, modelName] = splitSubBrand(reportedMake, reportedModel);
    merge(normalized, {
      year,
      makeName,
      modelName,
      vehicleTypeId: vehicleType.id,
      count: Number(row.n) || 0,
    });
  }

  // Choose the most reported spelling of each model name across all years.
  const spellingCounts = new Map<string, Map<string, number>>();
  for (const entry of normalized.values()) {
    const key = `${entry.makeName}\u0000${spellingKey(entry.modelName)}`;
    const counts = spellingCounts.get(key) ?? new Map<string, number>();
    counts.set(entry.modelName, (counts.get(entry.modelName) ?? 0) + entry.count);
    spellingCounts.set(key, counts);
  }
  const entries = new Map<string, RawEntry>();
  for (const entry of normalized.values()) {
    const key = `${entry.makeName}\u0000${spellingKey(entry.modelName)}`;
    const [spelling] = [...spellingCounts.get(key)!].sort(
      (left, right) => right[1] - left[1] || compareStrings(left[0], right[0]),
    )[0]!;
    merge(entries, { ...entry, modelName: spelling });
  }

  const kept = [...entries.values()].filter((entry) => entry.count >= minCount);
  const keptKeys = new Set(kept.map((entry) => [entry.year, entry.makeName, entry.modelName, entry.vehicleTypeId].join("\u0000")));
  for (const observation of options.derivatives ?? []) {
    const vehicleTypeId = derivativeTypeId(observation);
    for (const { year } of observation.years) {
      const key = [year, observation.make, observation.model, vehicleTypeId].join("\u0000");
      if (keptKeys.has(key)) continue;
      keptKeys.add(key);
      // Counted towards the volume by observeBodyDerivatives, not here.
      kept.push({ year, makeName: observation.make, modelName: observation.model, vehicleTypeId, count: 0 });
    }
  }
  for (const entry of kept) options.volume?.add(entry.makeName, entry.modelName, entry.vehicleTypeId, entry.count);
  const makeNames = [...new Set(kept.map((entry) => entry.makeName))].sort(compareStrings);
  const modelNames = [...new Set(kept.map((entry) => entry.modelName))].sort(compareStrings);
  const modelNameIndexes = new Map(modelNames.map((name, index) => [name, index]));
  const makeIds = new Map<string, number>();
  const usedMakeIds = new Map<number, string>();
  const usedModelIds = new Map<number, string>();

  const makes = makeNames.map((makeName) => {
    const idKey = `rdw-nl:make:${makeName}`;
    const makeId = stableSourceId(idKey);
    assertNoIdCollision(usedMakeIds, makeId, idKey, "Make");
    makeIds.set(makeName, makeId);
    return { make_id: makeId, make_name: makeName };
  });

  const models: SourceCatalog["models"] = kept
    .sort(
      (left, right) =>
        left.year - right.year ||
        compareStrings(left.makeName, right.makeName) ||
        compareStrings(left.modelName, right.modelName) ||
        left.vehicleTypeId - right.vehicleTypeId,
    )
    .map((entry) => {
      const modelKey = `rdw-nl:model:${entry.makeName}:${entry.modelName}`;
      const modelId = stableSourceId(modelKey);
      assertNoIdCollision(usedModelIds, modelId, modelKey, "Model");
      return [
        entry.year,
        makeIds.get(entry.makeName)!,
        modelId,
        modelNameIndexes.get(entry.modelName)!,
        entry.vehicleTypeId,
      ];
    });

  const usedTypeIds = new Set(models.map((model) => model[4]));
  const vehicleTypes = [...new Map([...VEHICLE_TYPE_MAP.values()].map((type) => [type.id, type])).values()]
    .filter((type) => usedTypeIds.has(type.id))
    .sort((left, right) => left.id - right.id)
    .map((type) => ({ vehicle_type_id: type.id, vehicle_type_name: type.name }));

  return {
    metadata: {
      id: "rdw-nl-vehicle-register",
      name: "Netherlands RDW Vehicle Register",
      url: SOURCE_PAGE,
      license: "Public Domain",
      licenseUrl: "https://opendata.rdw.nl/",
      region: "Netherlands",
      description:
        "Makes and commercial names of passenger cars, commercial vehicles, buses, and motorcycles licensed in the Netherlands, keyed by year of first admission and refreshed daily by the RDW.",
      retrievedAt,
    },
    vehicleTypes,
    makes,
    modelNames,
    models,
  };
}

function parseArguments(): {
  bodyInputPath?: string;
  bodyRawOutPath?: string;
  derivativesOnly: boolean;
  evidenceOutPath?: string;
  inputPath?: string;
  rawOutPath?: string;
  outPath: string;
  startYear: number;
  endYear: number;
  minCount: number;
  prune: boolean;
  volumeOnly: boolean;
  rowsOnly: boolean;
} {
  const args = process.argv.slice(2);
  let bodyInputPath: string | undefined;
  let bodyRawOutPath: string | undefined;
  let derivativesOnly = false;
  let evidenceOutPath: string | undefined;
  let inputPath: string | undefined;
  let rawOutPath: string | undefined;
  let outPath = DEFAULT_OUT_PATH;
  let startYear = DEFAULT_START_YEAR;
  let endYear = new Date().getUTCFullYear();
  let minCount = DEFAULT_MIN_COUNT;
  let prune = false;
  let volumeOnly = false;
  let rowsOnly = false;

  for (let index = 0; index < args.length; index++) {
    if (args[index] === "--body-input") bodyInputPath = path.resolve(args[++index]);
    else if (args[index] === "--body-raw-out") bodyRawOutPath = path.resolve(args[++index]);
    else if (args[index] === "--derivatives-only") derivativesOnly = true;
    else if (args[index] === "--evidence-out") evidenceOutPath = path.resolve(args[++index]);
    else if (args[index] === "--input") inputPath = path.resolve(args[++index]);
    else if (args[index] === "--raw-out") rawOutPath = path.resolve(args[++index]);
    else if (args[index] === "--out") outPath = path.resolve(args[++index]);
    else if (args[index] === "--start-year") startYear = Number(args[++index]);
    else if (args[index] === "--end-year") endYear = Number(args[++index]);
    else if (args[index] === "--min-count") minCount = Number(args[++index]);
    else if (args[index] === "--prune") prune = true;
    else if (args[index] === "--volume-only") volumeOnly = true;
    else if (args[index] === "--rows-only") rowsOnly = true;
    else throw new Error(`Unknown argument: ${args[index]}`);
  }

  if (!Number.isInteger(startYear) || !Number.isInteger(endYear) || startYear > endYear) {
    throw new Error(`Invalid year range: ${startYear}–${endYear}`);
  }
  if (!Number.isInteger(minCount) || minCount < 1) {
    throw new Error(`Invalid minimum count: ${minCount}`);
  }
  if (derivativesOnly && (prune || volumeOnly || inputPath)) {
    throw new Error("--derivatives-only adds the reviewed body derivatives to the current snapshot; it cannot be combined with --prune, --volume-only or --input");
  }
  if (rowsOnly && (prune || volumeOnly || derivativesOnly)) {
    throw new Error("--rows-only adds a year window's rows; it cannot be combined with --prune, --volume-only or --derivatives-only");
  }
  return {
    bodyInputPath,
    bodyRawOutPath,
    derivativesOnly,
    evidenceOutPath,
    inputPath,
    rawOutPath,
    outPath,
    startYear,
    endYear,
    minCount,
    prune,
    volumeOnly,
    rowsOnly,
  };
}

async function readBodyRows(
  derivatives: RdwBodyDerivative[],
  bodyInputPath: string | undefined,
  bodyRawOutPath: string | undefined,
  startYear: number,
  endYear: number,
): Promise<RdwBodyRow[]> {
  const rows = bodyInputPath
    ? (JSON.parse(fs.readFileSync(bodyInputPath, "utf8")) as RdwBodyRow[])
    : await fetchBodyRows(derivatives);
  if (bodyRawOutPath) {
    fs.mkdirSync(path.dirname(bodyRawOutPath), { recursive: true });
    fs.writeFileSync(bodyRawOutPath, JSON.stringify(rows));
  }
  // The same year window as the register rows.
  return rows.filter((row) => Number(row.year) >= startYear && Number(row.year) <= endYear);
}

function writeObservations(observations: RdwDerivativeObservation[]): void {
  fs.writeFileSync(
    OBSERVED_PATH,
    `${JSON.stringify({ source: SOURCE_PAGE, yearBasis: "registration-year", derivatives: observations }, null, 2)}\n`,
  );
}

async function main(): Promise<void> {
  const {
    bodyInputPath,
    bodyRawOutPath,
    derivativesOnly,
    evidenceOutPath,
    inputPath,
    rawOutPath,
    outPath,
    startYear,
    endYear,
    minCount,
    prune,
    volumeOnly,
    rowsOnly,
  } = parseArguments();
  const bodyDerivatives = loadBodyDerivatives();

  if (derivativesOnly) {
    // Adds only the reviewed derivative rows; every other published row and the register volume stay as they are.
    const observations = observeBodyDerivatives(
      await readBodyRows(bodyDerivatives, bodyInputPath, bodyRawOutPath, startYear, endYear),
      bodyDerivatives,
    );
    const previous = JSON.parse(fs.readFileSync(outPath, "utf8")) as SourceCatalog;
    const fresh = buildSourceCatalog([], {
      minCount,
      retrievedAt: previous.metadata.retrievedAt,
      derivatives: observations,
    });
    const catalog = writeSnapshot(outPath, fresh, false);
    writeObservations(observations);
    for (const observation of observations) {
      console.log(`${observation.make} ${observation.model}: ${observation.years.map((entry) => entry.year).join(", ") || "no year"}`);
    }
    console.log(`Model entries: ${catalog.models.length.toLocaleString()} (${outPath})`);
    return;
  }

  const rows = inputPath
    ? (JSON.parse(fs.readFileSync(inputPath, "utf8")) as RdwRow[])
    : await fetchRows(startYear, endYear, !!evidenceOutPath);
  if (evidenceOutPath) writeEuropeanEvidence(evidenceOutPath, "rdw-nl-vehicle-register", SOURCE_PAGE, rows);
  if (rawOutPath) {
    fs.mkdirSync(path.dirname(rawOutPath), { recursive: true });
    fs.writeFileSync(rawOutPath, JSON.stringify(rows));
  }

  if (rowsOnly) {
    // Volume and body evidence describe the whole register: a partial window must not overwrite them.
    const catalog = writeSnapshot(outPath, withoutReviewedNames(buildSourceCatalog(rows, { minCount })), false);
    console.log(`Model entries: ${catalog.models.length.toLocaleString()} (${outPath})`);
    return;
  }

  const volume = new VolumeCounter();
  const observations = observeBodyDerivatives(
    await readBodyRows(bodyDerivatives, bodyInputPath, bodyRawOutPath, startYear, endYear),
    bodyDerivatives,
    volume,
  );
  const fresh = withoutReviewedNames(buildSourceCatalog(rows, { minCount, volume, derivatives: observations }));
  writeRegisterVolume(
    registerVolumePath(outPath),
    {
      sourceId: fresh.metadata.id,
      sourceUrl: SOURCE_PAGE,
      retrievedAt: fresh.metadata.retrievedAt,
      basis: `Vehicles licensed in the Netherlands, first admitted ${startYear}–${endYear}`,
    },
    volume,
  );
  if (volumeOnly) return;
  const catalog = writeSnapshot(outPath, fresh, prune);
  writeObservations(observations);

  const sizeMb = (fs.statSync(outPath).size / 1024 / 1024).toFixed(2);
  console.log("\nDone!");
  console.log(`  Vehicle types: ${catalog.vehicleTypes.length}`);
  console.log(`  Makes:         ${catalog.makes.length.toLocaleString()}`);
  console.log(`  Model names:   ${catalog.modelNames.length.toLocaleString()}`);
  console.log(`  Model entries: ${catalog.models.length.toLocaleString()}`);
  console.log(`  File size:     ${sizeMb} MB`);
  console.log(`  Output:        ${outPath}`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
