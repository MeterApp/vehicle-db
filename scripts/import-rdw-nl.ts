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

  const headers: Record<string, string> = { "User-Agent": "MeterApp-vehicle-db-source-refresh" };
  if (process.env.RDW_APP_TOKEN) headers["X-App-Token"] = process.env.RDW_APP_TOKEN;

  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, { headers });
    if (response.ok) {
      const rows = (await response.json()) as Omit<RdwRow, "year">[];
      return rows.map((row) => ({ ...row, year }));
    }
    if (attempt >= 3 || (response.status < 500 && response.status !== 429)) {
      throw new Error(`HTTP ${response.status} while requesting ${url}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 2_000 * attempt));
  }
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
  options: { minCount?: number; retrievedAt?: string; volume?: VolumeCounter } = {},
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
  evidenceOutPath?: string;
  inputPath?: string;
  rawOutPath?: string;
  outPath: string;
  startYear: number;
  endYear: number;
  minCount: number;
  prune: boolean;
  volumeOnly: boolean;
} {
  const args = process.argv.slice(2);
  let evidenceOutPath: string | undefined;
  let inputPath: string | undefined;
  let rawOutPath: string | undefined;
  let outPath = DEFAULT_OUT_PATH;
  let startYear = DEFAULT_START_YEAR;
  let endYear = new Date().getUTCFullYear();
  let minCount = DEFAULT_MIN_COUNT;
  let prune = false;
  let volumeOnly = false;

  for (let index = 0; index < args.length; index++) {
    if (args[index] === "--evidence-out") evidenceOutPath = path.resolve(args[++index]);
    else if (args[index] === "--input") inputPath = path.resolve(args[++index]);
    else if (args[index] === "--raw-out") rawOutPath = path.resolve(args[++index]);
    else if (args[index] === "--out") outPath = path.resolve(args[++index]);
    else if (args[index] === "--start-year") startYear = Number(args[++index]);
    else if (args[index] === "--end-year") endYear = Number(args[++index]);
    else if (args[index] === "--min-count") minCount = Number(args[++index]);
    else if (args[index] === "--prune") prune = true;
    else if (args[index] === "--volume-only") volumeOnly = true;
    else throw new Error(`Unknown argument: ${args[index]}`);
  }

  if (!Number.isInteger(startYear) || !Number.isInteger(endYear) || startYear > endYear) {
    throw new Error(`Invalid year range: ${startYear}–${endYear}`);
  }
  if (!Number.isInteger(minCount) || minCount < 1) {
    throw new Error(`Invalid minimum count: ${minCount}`);
  }
  return { evidenceOutPath, inputPath, rawOutPath, outPath, startYear, endYear, minCount, prune, volumeOnly };
}

async function main(): Promise<void> {
  const { evidenceOutPath, inputPath, rawOutPath, outPath, startYear, endYear, minCount, prune, volumeOnly } =
    parseArguments();
  const rows = inputPath
    ? (JSON.parse(fs.readFileSync(inputPath, "utf8")) as RdwRow[])
    : await fetchRows(startYear, endYear, !!evidenceOutPath);
  if (evidenceOutPath) writeEuropeanEvidence(evidenceOutPath, "rdw-nl-vehicle-register", SOURCE_PAGE, rows);
  if (rawOutPath) {
    fs.mkdirSync(path.dirname(rawOutPath), { recursive: true });
    fs.writeFileSync(rawOutPath, JSON.stringify(rows));
  }

  const volume = new VolumeCounter();
  const fresh = buildSourceCatalog(rows, { minCount, volume });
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
