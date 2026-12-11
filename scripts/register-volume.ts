/**
 * Register volume: how many vehicles a register counts under each make, model
 * and vehicle type, summed over the years the importer reads.
 *
 * The registry importers already read these counts to filter noise. They are
 * kept here as evidence (data/evidence/register-volume/, outside the npm
 * bundle) and build-db turns them into the small popularity bucket that orders
 * search results which match equally well.
 */
import fs from "fs";
import path from "path";
import { compareStrings, normalizeName } from "./catalog-types";

export const REGISTER_VOLUME_DIRECTORY = path.join(__dirname, "..", "data", "evidence", "register-volume");

/** The highest bucket: the most counted model (or make) of a register. */
export const MAX_POPULARITY = 15;

/** [make name, model name, vehicle type ID, vehicles], as the importer names them in its snapshot. */
export type RegisterVolumeRow = [string, string, number, number];

export interface RegisterVolume {
  sourceId: string;
  sourceUrl: string;
  retrievedAt: string;
  /** What one unit of `vehicles` is in this register. */
  basis: string;
  models: RegisterVolumeRow[];
}

/** Adds up vehicles per make, model and vehicle type while an importer reads its source. */
export class VolumeCounter {
  private readonly counts = new Map<string, number>();

  add(makeName: string, modelName: string, vehicleTypeId: number, vehicles: number): void {
    if (!(vehicles > 0)) return;
    const key = `${makeName}\u0000${modelName}\u0000${vehicleTypeId}`;
    this.counts.set(key, (this.counts.get(key) ?? 0) + vehicles);
  }

  rows(): RegisterVolumeRow[] {
    return [...this.counts]
      .map(([key, vehicles]): RegisterVolumeRow => {
        const [makeName, modelName, vehicleTypeId] = key.split("\u0000");
        return [makeName!, modelName!, Number(vehicleTypeId), Math.round(vehicles)];
      })
      .sort(
        (left, right) =>
          compareStrings(left[0], right[0]) || compareStrings(left[1], right[1]) || left[2] - right[2],
      );
  }
}

/** Path of a register's volume file, named after its snapshot in data/sources/. */
export function registerVolumePath(snapshotPath: string): string {
  return path.join(REGISTER_VOLUME_DIRECTORY, path.basename(snapshotPath));
}

/**
 * Writes the counts of the models the snapshot publishes, one row per line.
 * Counts for names the snapshot does not publish are dropped: they did not
 * pass the importer's own filters.
 */
export function writeRegisterVolume(
  outPath: string,
  volume: Omit<RegisterVolume, "models">,
  counter: VolumeCounter,
  published?: { makes: { make_id: number; make_name: string }[]; modelNames: string[]; models: number[][] },
): RegisterVolume {
  let models = counter.rows();
  if (published) {
    const makeNames = new Map(published.makes.map((make) => [make.make_id, make.make_name]));
    const keys = new Set(
      published.models.map(
        (model) => `${makeNames.get(model[1]!)}\u0000${published.modelNames[model[3]!]}\u0000${model[4]}`,
      ),
    );
    models = models.filter(([makeName, modelName, vehicleTypeId]) =>
      keys.has(`${makeName}\u0000${modelName}\u0000${vehicleTypeId}`),
    );
  }
  const result: RegisterVolume = { ...volume, models };
  const head = Object.entries(volume).map(([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)},`);
  const rows = models.map((row) => `    ${JSON.stringify(row)}`).join(",\n");
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `{\n${head.join("\n")}\n  "models": [\n${rows}\n  ]\n}\n`);
  console.log(`Register volume: ${models.length.toLocaleString()} models → ${path.relative(process.cwd(), outPath)}`);
  return result;
}

export function loadRegisterVolumes(directory = REGISTER_VOLUME_DIRECTORY): RegisterVolume[] {
  if (!fs.existsSync(directory)) return [];
  return fs
    .readdirSync(directory)
    .filter((fileName) => fileName.endsWith(".json"))
    .sort(compareStrings)
    .map((fileName) => JSON.parse(fs.readFileSync(path.join(directory, fileName), "utf8")) as RegisterVolume);
}

/**
 * Bucket of a count against the largest count of the same register: the
 * largest is 15 and each halving is one bucket lower, down to 1. Zero means
 * no register counted it.
 */
export function popularityBucket(vehicles: number, largest: number): number {
  if (!(vehicles > 0) || !(largest > 0)) return 0;
  const halvings = Math.floor(Math.log2(largest / vehicles) + 1e-9);
  return Math.max(1, MAX_POPULARITY - Math.max(0, halvings));
}

export interface PopularityInput {
  /** Catalog make ID for a register's make name, or undefined when the catalog has no such make. */
  makeId(sourceId: string, makeName: string): number | undefined;
}

export interface Popularity {
  /** Bucket by `${makeId}\u0000${normalized model name}\u0000${vehicleTypeId}`. */
  models: Map<string, number>;
  /** Bucket by make ID, from the make's vehicles of every type. */
  makes: Map<number, number>;
}

/**
 * Each register ranks its own models (and makes) against its own largest, and
 * a model takes its best bucket across registers, so a small market's best
 * seller is not outvoted by a larger market's fleet.
 */
export function compilePopularity(volumes: RegisterVolume[], input: PopularityInput): Popularity {
  const models = new Map<string, number>();
  const makes = new Map<number, number>();
  for (const volume of volumes) {
    const modelVehicles = new Map<string, number>();
    const makeVehicles = new Map<number, number>();
    for (const [makeName, modelName, vehicleTypeId, vehicles] of volume.models) {
      const makeId = input.makeId(volume.sourceId, makeName);
      if (makeId === undefined) continue;
      const key = `${makeId}\u0000${normalizeName(modelName)}\u0000${vehicleTypeId}`;
      modelVehicles.set(key, (modelVehicles.get(key) ?? 0) + vehicles);
      makeVehicles.set(makeId, (makeVehicles.get(makeId) ?? 0) + vehicles);
    }
    const largestModel = Math.max(0, ...modelVehicles.values());
    for (const [key, vehicles] of modelVehicles) {
      models.set(key, Math.max(models.get(key) ?? 0, popularityBucket(vehicles, largestModel)));
    }
    const largestMake = Math.max(0, ...makeVehicles.values());
    for (const [makeId, vehicles] of makeVehicles) {
      makes.set(makeId, Math.max(makes.get(makeId) ?? 0, popularityBucket(vehicles, largestMake)));
    }
  }
  return { models, makes };
}
