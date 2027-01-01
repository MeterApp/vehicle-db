/**
 * Composes all normalized source snapshots and sharded reviewed evidence into the compiled
 * runtime binary catalog (`data/runtime/catalog.bin`) and gitignored snapshot (`data/compact.json`).
 *
 * Usage: npx tsx scripts/build-db.ts
 */
import fs from "fs";
import path from "path";
import { MAKE_NAME_ALIASES } from "./make-names";
import { compareStrings, normalizeName, type SourceCatalog } from "./catalog-types";
import { compilePopularity, loadRegisterVolumes } from "./register-volume";
import { SOURCE_MARKETS } from "./source-markets";
import { compileReviewedCatalogs, loadReviewedEvidence } from "./reviewed-store";
import { toReviewedSteps } from "../src/reviewed-markets";
import {
  encodeCatalogBinary,
  type CatalogBinaryRowInput,
  type CompactData,
  type CompiledSource,
} from "../src/catalog-binary";

const DEFAULT_ROOT = path.join(__dirname, "..");
const REVIEWED_SOURCE_IDS = new Set(["manufacturer-reviewed", "manufacturer-reviewed-catalog"]);
const SOURCE_PRIORITY = [
  "nhtsa-vpic",
  "uk-dft-vehicle-licensing",
  "atul-auto-catalog",
  "nzta-asia-pacific-mvr",
  "malaysia-jpj-registrations",
  "eea-co2-monitoring",
  "rdw-nl-vehicle-register",
  "hyundai-brazil-catalog",
  "fueleconomy-maserati-us",
  "fueleconomy-us",
  "manufacturer-reviewed",
  "senatran-br-renavam",
  "manufacturer-reviewed-catalog",
  "bajaj-manufacturer-catalog",
  "changan-manufacturer-catalog",
  "changan-manufacturer-model-years",
  "sgmw-manufacturer-catalog",
  "sgmw-manufacturer-model-years",
  "india-commercial-sales-catalog",
  "india-hero-sales-catalog",
  "india-passenger-sales-catalog",
  "india-tvs-sales-catalog",
  "india-two-wheelers-sales-catalog",
  "au-gvg",
];

function loadSourcesFromRoot(rootDir: string): SourceCatalog[] {
  const sourcesDir = path.join(rootDir, "data", "sources");
  const shardedReviewedDir = path.join(rootDir, "data", "evidence", "reviewed");
  const useShardedReviewed = fs.existsSync(path.join(shardedReviewedDir, "_metadata.json"));

  const sources: SourceCatalog[] = fs
    .readdirSync(sourcesDir)
    .filter((fileName) => fileName.endsWith(".json"))
    .filter((fileName) => !(useShardedReviewed && REVIEWED_SOURCE_IDS.has(fileName.replace(/\.json$/, ""))))
    .map((fileName) => {
      const filePath = path.join(sourcesDir, fileName);
      const catalog = JSON.parse(fs.readFileSync(filePath, "utf8")) as SourceCatalog;
      if (!catalog.metadata?.id || !Array.isArray(catalog.models)) {
        throw new Error(`Invalid source catalog: ${filePath}`);
      }
      return catalog;
    });

  if (useShardedReviewed) {
    sources.push(...compileReviewedCatalogs(shardedReviewedDir));
  }

  const priority = new Map(SOURCE_PRIORITY.map((sourceId, index) => [sourceId, index]));
  sources.sort(
    (left, right) =>
      (priority.get(left.metadata.id) ?? Number.MAX_SAFE_INTEGER) -
        (priority.get(right.metadata.id) ?? Number.MAX_SAFE_INTEGER) ||
      compareStrings(left.metadata.id, right.metadata.id),
  );

  return sources;
}

export interface CompiledBundle {
  compact: CompactData;
  binary: Buffer;
  reviewedRowCount: number;
  reviewedMarketSetCount: number;
}

/**
 * Pure offline catalog compiler over any repo/archive directory containing `data/`.
 * Shared by `build:data` and `scripts/catalog-ref.ts` (for comparing against git refs without committed `compact.json`).
 */
export function compileCatalogFromRoot(rootDir: string = DEFAULT_ROOT, options: { encodeBinary?: boolean } = {}): CompiledBundle {
  const encodeBinary = options.encodeBinary ?? true;
  const sources = loadSourcesFromRoot(rootDir);

  const legacyMakeIds = new Map<string, number>(
    Object.entries(
      JSON.parse(fs.readFileSync(path.join(rootDir, "data", "make-id-compatibility.json"), "utf8")) as Record<
        string,
        number
      >,
    ),
  );
  const modelIdCompatibilityPath = path.join(rootDir, "data", "model-id-compatibility.json");
  const registerVolumeDir = path.join(rootDir, "data", "evidence", "register-volume");

  const vehicleTypes = new Map<number, string>();
  const makeByNormalizedName = new Map<string, { id: number; name: string }>();
  const makeNameById = new Map<number, string>();
  const sourceMakeIds: Map<number, number>[] = [];

  for (const [sourceIndex, source] of sources.entries()) {
    for (const type of source.vehicleTypes) {
      const existing = vehicleTypes.get(type.vehicle_type_id);
      if (existing && existing !== type.vehicle_type_name) {
        throw new Error(
          `Vehicle type ${type.vehicle_type_id} conflicts: ${existing} vs ${type.vehicle_type_name}`,
        );
      }
      vehicleTypes.set(type.vehicle_type_id, type.vehicle_type_name);
    }

    const makeIds = new Map<number, number>();
    for (const make of source.makes) {
      const sourceName = normalizeName(make.make_name);
      const normalizedName = MAKE_NAME_ALIASES.get(sourceName) ?? sourceName;
      let canonical = makeByNormalizedName.get(normalizedName);
      if (!canonical) {
        const canonicalId = legacyMakeIds.get(normalizedName) ?? make.make_id;
        const existingName = makeNameById.get(canonicalId);
        if (existingName && existingName !== normalizedName) {
          throw new Error(`Make ID ${canonicalId} conflicts: ${existingName} vs ${normalizedName}`);
        }
        canonical = { id: canonicalId, name: make.make_name.trim() };
        makeByNormalizedName.set(normalizedName, canonical);
        makeNameById.set(canonical.id, normalizedName);
      }
      makeIds.set(make.make_id, canonical.id);
    }
    sourceMakeIds[sourceIndex] = makeIds;
  }

  type WorkingModel = {
    year: number;
    makeId: number;
    modelId: number;
    modelName: string;
    vehicleTypeId: number;
    sourceIndices: number[];
    sourceMask: number;
  };

  const modelByKey = new Map<string, WorkingModel>();
  const modelIdOwners = new Map<number, string>();

  for (const [sourceIndex, source] of sources.entries()) {
    const bit = sourceIndex < 31 ? 2 ** sourceIndex : 0;
    for (const model of source.models) {
      const [year, sourceMakeId, modelId, modelNameIndex, vehicleTypeId] = model;
      const makeId = sourceMakeIds[sourceIndex]!.get(sourceMakeId);
      const modelName = source.modelNames[modelNameIndex];
      if (makeId == null || modelName == null) {
        throw new Error(`Source ${source.metadata.id} contains an invalid model reference`);
      }
      if (!vehicleTypes.has(vehicleTypeId)) {
        throw new Error(`Source ${source.metadata.id} uses unknown vehicle type ${vehicleTypeId}`);
      }

      const normalizedModelName = normalizeName(modelName);
      const ownerKey = `${makeId}\u0000${normalizedModelName}`;
      const existingOwner = modelIdOwners.get(modelId);
      if (existingOwner && existingOwner !== ownerKey) {
        throw new Error(`Model ID ${modelId} conflicts across ${existingOwner} and ${ownerKey}`);
      }
      modelIdOwners.set(modelId, ownerKey);

      const key = `${year}\u0000${ownerKey}\u0000${vehicleTypeId}`;
      const existing = modelByKey.get(key);
      if (existing) {
        if (!existing.sourceIndices.includes(sourceIndex)) {
          existing.sourceIndices.push(sourceIndex);
        }
        existing.sourceMask |= bit;
      } else {
        modelByKey.set(key, {
          year,
          makeId,
          modelId,
          modelName: modelName.trim(),
          vehicleTypeId,
          sourceIndices: [sourceIndex],
          sourceMask: bit,
        });
      }
    }
  }

  const compatibilityRows = JSON.parse(fs.readFileSync(modelIdCompatibilityPath, "utf8")) as [
    number,
    number,
    string,
    number,
    number,
  ][];
  const pinnedKeys = new Set<string>();
  for (const [year, makeId, modelName, vehicleTypeId, modelId] of compatibilityRows) {
    const ownerKey = `${makeId}\u0000${normalizeName(modelName)}`;
    const key = `${year}\u0000${ownerKey}\u0000${vehicleTypeId}`;
    const model = modelByKey.get(key);
    if (!model || pinnedKeys.has(key) || !Number.isSafeInteger(modelId) || modelId <= 0) {
      throw new Error(`Invalid or missing published model identity: ${key}`);
    }
    const existingOwner = modelIdOwners.get(modelId);
    if (existingOwner && existingOwner !== ownerKey) {
      throw new Error(`Published model ID ${modelId} conflicts with ${existingOwner}`);
    }
    modelIdOwners.set(modelId, ownerKey);
    model.modelId = modelId;
    pinnedKeys.add(key);
  }

  const workingModels = [...modelByKey.values()].sort(
    (left, right) =>
      left.year - right.year ||
      left.makeId - right.makeId ||
      compareStrings(left.modelName, right.modelName) ||
      left.vehicleTypeId - right.vehicleTypeId,
  );
  const modelNames = [...new Set(workingModels.map((model) => model.modelName))].sort(compareStrings);
  const modelNameIndexes = new Map(modelNames.map((name, index) => [name, index]));
  const models: CompactData["models"] = workingModels.map((model) => [
    model.year,
    model.makeId,
    model.modelId,
    modelNameIndexes.get(model.modelName)!,
    model.vehicleTypeId,
    model.sourceMask,
  ]);

  const reviewedSourceIndices = new Set(
    sources.map((s, i) => (REVIEWED_SOURCE_IDS.has(s.metadata.id) ? i : -1)).filter((i) => i >= 0),
  );
  const marketsByRow = new Map<string, Set<string>>();
  const addMarketRecord = (record: { year: number; make: string; model: string; vehicleTypeId: number; market?: string }) => {
    if (!record.market || !/^[A-Z]{2}$/.test(record.market)) return;
    const makeName = normalizeName(record.make);
    const make = makeByNormalizedName.get(MAKE_NAME_ALIASES.get(makeName) ?? makeName);
    if (!make) return;
    const key = `${record.year}\u0000${make.id}\u0000${normalizeName(record.model)}\u0000${record.vehicleTypeId}`;
    const markets = marketsByRow.get(key) ?? new Set<string>();
    markets.add(record.market);
    marketsByRow.set(key, markets);
  };

  const shardedReviewedDir = path.join(rootDir, "data", "evidence", "reviewed");
  const legacyReviewedFile = path.join(rootDir, "data", "evidence", "manufacturer-reviewed.json");
  if (fs.existsSync(path.join(shardedReviewedDir, "_metadata.json"))) {
    for (const record of loadReviewedEvidence(shardedReviewedDir).records) addMarketRecord(record);
  } else if (fs.existsSync(legacyReviewedFile)) {
    for (const record of loadReviewedEvidence(legacyReviewedFile).records) addMarketRecord(record);
  }
  const legacyRegionalPath = path.join(rootDir, "data", "evidence", "manufacturer-catalogs", "legacy-regional.json");
  if (fs.existsSync(legacyRegionalPath)) {
    const { records } = JSON.parse(fs.readFileSync(legacyRegionalPath, "utf8")) as {
      records: { year: number; make: string; model: string; vehicleTypeId: number; market?: string }[];
    };
    for (const record of records) addMarketRecord(record);
  }

  const marketSets: string[][] = [];
  const marketSetIndexes = new Map<string, number>();
  const marketRows: number[] = [];
  const rowReviewedMarkets: (string[] | undefined)[] = new Array(workingModels.length);
  for (const [rowIndex, model] of workingModels.entries()) {
    if (!model.sourceIndices.some((i) => reviewedSourceIndices.has(i))) continue;
    const markets = marketsByRow.get(
      `${model.year}\u0000${model.makeId}\u0000${normalizeName(model.modelName)}\u0000${model.vehicleTypeId}`,
    );
    if (!markets) continue;
    const set = [...markets].sort(compareStrings);
    rowReviewedMarkets[rowIndex] = set;
    const setKey = set.join(",");
    let setIndex = marketSetIndexes.get(setKey);
    if (setIndex === undefined) {
      setIndex = marketSets.length;
      marketSets.push(set);
      marketSetIndexes.set(setKey, setIndex);
    }
    marketRows.push(rowIndex, setIndex);
  }

  const compiledSources: CompiledSource[] = sources.map((source, sourceIndex) => {
    const matchingModels = workingModels.filter((model) => model.sourceIndices.includes(sourceIndex));
    if (matchingModels.length === 0) {
      throw new Error(`Source ${source.metadata.id} has no compiled models`);
    }
    const years = matchingModels.map((model) => model.year);
    const yearTo = years.reduce((maximum, year) => Math.max(maximum, year), -Infinity);
    return {
      source_id: source.metadata.id,
      source_name: source.metadata.name,
      source_url: source.metadata.url,
      license: source.metadata.license,
      ...(source.metadata.licenseUrl ? { license_url: source.metadata.licenseUrl } : {}),
      region: source.metadata.region,
      description: source.metadata.description,
      retrieved_at: source.metadata.retrievedAt,
      ...(source.metadata.yearBasis ? { year_basis: source.metadata.yearBasis } : {}),
      vehicle_type_ids: [...new Set(matchingModels.map((model) => model.vehicleTypeId))].sort(
        (left, right) => left - right,
      ),
      year_from: years.reduce((minimum, year) => Math.min(minimum, year), Infinity),
      year_to: yearTo,
      make_count: new Set(matchingModels.map((model) => model.makeId)).size,
      model_count: matchingModels.length,
      ...compileMarkets(source.metadata.id, yearTo),
    };
  });

  const makes = [...makeByNormalizedName.values()]
    .map((make) => ({ make_id: make.id, make_name: make.name }))
    .sort((left, right) => compareStrings(left.make_name, right.make_name));

  const compiledVehicleTypes = [...vehicleTypes]
    .sort(([left], [right]) => left - right)
    .map(([id, name]) => ({ vehicle_type_id: id, vehicle_type_name: name }));

  const popularity = compilePopularity(loadRegisterVolumes(registerVolumeDir), {
    makeId: (_sourceId, makeName) => {
      const normalized = normalizeName(makeName);
      return makeByNormalizedName.get(MAKE_NAME_ALIASES.get(normalized) ?? normalized)?.id;
    },
  });
  const modelPopularity: number[] = [];
  const seenPopularityKeys = new Set<string>();
  const binaryRows: CatalogBinaryRowInput[] = new Array(workingModels.length);
  for (const [rowIndex, model] of workingModels.entries()) {
    const key = `${model.makeId}\u0000${normalizeName(model.modelName)}\u0000${model.vehicleTypeId}`;
    const bucket = popularity.models.get(key) ?? 0;
    if (bucket && !seenPopularityKeys.has(key)) {
      seenPopularityKeys.add(key);
      modelPopularity.push(rowIndex, bucket);
    }
    binaryRows[rowIndex] = {
      year: model.year,
      makeId: model.makeId,
      modelId: model.modelId,
      modelNameIndex: modelNameIndexes.get(model.modelName)!,
      vehicleTypeId: model.vehicleTypeId,
      sourceIndices: model.sourceIndices,
      reviewedMarkets: rowReviewedMarkets[rowIndex],
      popularity: bucket,
    };
  }
  const makePopularityPairs: number[] = [];
  const makePopularityDense: number[] = makes.map((make, makeIndex) => {
    const bucket = popularity.makes.get(make.make_id) ?? 0;
    if (bucket) makePopularityPairs.push(makeIndex, bucket);
    return bucket;
  });

  const compact: CompactData = {
    sources: compiledSources,
    vehicleTypes: compiledVehicleTypes,
    makes,
    modelNames,
    models,
    reviewedMarkets: { sets: marketSets, steps: toReviewedSteps(marketRows) },
    popularity: { models: modelPopularity, makes: makePopularityPairs },
  };

  const binary = encodeBinary
    ? encodeCatalogBinary({
        sources: compiledSources,
        vehicleTypes: compiledVehicleTypes,
        makes,
        modelNames,
        rows: binaryRows,
        makePopularity: makePopularityDense,
      })
    : Buffer.alloc(0);

  return {
    compact,
    binary,
    reviewedRowCount: marketRows.length / 2,
    reviewedMarketSetCount: marketSets.length,
  };
}

function compileMarkets(
  sourceId: string,
  yearTo: number,
): Pick<CompiledSource, "markets" | "row_markets" | "complete_from" | "complete_to" | "complete_vehicle_type_ids"> {
  const declared = SOURCE_MARKETS[sourceId];
  if (!declared) throw new Error(`Source ${sourceId} declares no markets in scripts/source-markets.ts`);
  if (declared.markets.some((market) => !/^[A-Z]{2}$/.test(market))) {
    throw new Error(`Source ${sourceId} has an invalid market`);
  }
  return {
    markets: [...declared.markets],
    ...(declared.rowMarkets ? { row_markets: true } : {}),
    ...(declared.complete
      ? {
          complete_from: declared.complete.yearFrom,
          complete_to: Math.min(declared.complete.yearTo ?? yearTo, yearTo),
          complete_vehicle_type_ids: [...declared.complete.vehicleTypeIds],
        }
      : {}),
  };
}

function writeCatalog(bundle: CompiledBundle): void {
  const runtimeBinPath = path.join(DEFAULT_ROOT, "data", "runtime", "catalog.bin");
  const compactJsonPath = path.join(DEFAULT_ROOT, "data", "compact.json");
  fs.mkdirSync(path.dirname(runtimeBinPath), { recursive: true });
  fs.writeFileSync(runtimeBinPath, bundle.binary);
  fs.writeFileSync(compactJsonPath, JSON.stringify(bundle.compact));
}

function main(): void {
  const bundle = compileCatalogFromRoot(DEFAULT_ROOT);
  writeCatalog(bundle);

  const data = bundle.compact;
  const binMb = (bundle.binary.length / 1024 / 1024).toFixed(2);
  console.log(`Built catalog from ${data.sources.length} sources`);
  for (const source of data.sources) {
    console.log(`  ${source.source_id}: ${source.model_count.toLocaleString()} model-year entries`);
  }
  const years = data.models.map((model) => model[0]);
  const yearFrom = years.reduce((minimum, year) => Math.min(minimum, year), Infinity);
  const yearTo = years.reduce((maximum, year) => Math.max(maximum, year), -Infinity);
  console.log(`  Years:         ${yearFrom}–${yearTo}`);
  console.log(`  Vehicle types: ${data.vehicleTypes.length}`);
  console.log(`  Makes:         ${data.makes.length.toLocaleString()}`);
  console.log(`  Model names:   ${data.modelNames.length.toLocaleString()}`);
  console.log(`  Model entries: ${data.models.length.toLocaleString()}`);
  console.log(
    `  Reviewed rows with a market: ${bundle.reviewedRowCount.toLocaleString()} (${bundle.reviewedMarketSetCount} market sets)`,
  );
  console.log(
    `  Popularity:    ${(data.popularity.models.length / 2).toLocaleString()} models, ${(data.popularity.makes.length / 2).toLocaleString()} makes`,
  );
  console.log(`  Binary size:   ${binMb} MB`);
}

if (require.main === module) {
  main();
}
