/**
 * Makes a bulk refresh keep every selection the last release published.
 *
 *   pnpm run refresh:settle <git-ref>
 *
 * A register that starts to report a car the catalog already carries can move a
 * published ID (the earlier-priority source names it now) or, with another
 * vehicle type, the first selection of its name. Three fixes, in this order:
 *
 * 1. a new register row for a name already published that year under another
 *    type is dropped: the car is already in the catalog;
 * 2. a published make keeps its ID (data/make-id-compatibility.json);
 * 3. a published model keeps its ID (data/model-id-compatibility.json), with the
 *    release's own catalog as the evidence.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { normalizeName, writeSourceJson, type SourceCatalog } from "./catalog-types";
import { compareCatalogs, norm, readRetractions, selectionKey } from "./check-compatibility";
import { loadCatalogAtRef } from "./catalog-ref";
import type { CatalogSnapshot } from "./identity-types";
import { MAKE_NAME_ALIASES } from "./make-names";
import { CURRENT_SOURCES } from "./refresh-current-years";

const MAKE_PINS = "data/make-id-compatibility.json";
const MODEL_PINS = "data/model-id-compatibility.json";
export type ModelPin = [number, number, string, number, number];

const canonicalMake = (name: string) => { const key = normalizeName(name); return MAKE_NAME_ALIASES.get(key) ?? key; };

/** Leaves out rows new since `before` whose year, make and name `published` carries under another vehicle type only. */
export function dropRetypedRows(before: SourceCatalog, after: SourceCatalog, published: CatalogSnapshot): { catalog: SourceCatalog; dropped: number } {
  const known = new Set(before.models.map((r) => `${r[0]}:${r[1]}:${r[2]}:${r[4]}`));
  const publishedMakes = new Map(published.makes.map((m) => [m.make_id, canonicalMake(m.make_name)]));
  const types = new Map<string, Set<number>>();
  for (const r of published.models) {
    const key = `${r[0]}|${publishedMakes.get(r[1]!)}|${normalizeName(published.modelNames[r[3]!]!)}`;
    types.set(key, (types.get(key) ?? new Set()).add(r[4]!));
  }
  const makes = new Map(after.makes.map((m) => [m.make_id, canonicalMake(m.make_name)]));
  const models = after.models.filter((r) => {
    if (known.has(`${r[0]}:${r[1]}:${r[2]}:${r[4]}`)) return true;
    const carried = types.get(`${r[0]}|${makes.get(r[1])}|${normalizeName(after.modelNames[r[3]]!)}`);
    return !carried || carried.has(r[4]);
  });
  return { catalog: { ...after, models }, dropped: after.models.length - models.length };
}

/** Pins that give each moved selection the ID `before` published it under. */
export function pinsFor(before: CatalogSnapshot, changedIds: string[]): ModelPin[] {
  const moved = new Set(changedIds);
  return before.models.filter((r) => moved.has(selectionKey(before, r))).map((r) => [r[0]!, r[1]!, norm(before.modelNames[r[3]!]!), r[4]!, r[2]!]);
}

const show = (ref: string, file: string) => JSON.parse(execFileSync("git", ["show", `${ref}:${file}`], { maxBuffer: 256 * 1024 * 1024 }).toString());
const compact = () => JSON.parse(fs.readFileSync("data/compact.json", "utf8")) as CatalogSnapshot;
const build = () => execFileSync(process.execPath, ["--import", "tsx", "scripts/build-db.ts"], { stdio: ["ignore", "ignore", "inherit"] });

function main() {
  const ref = process.argv[2];
  if (!ref || ref.startsWith("-")) throw new Error("Usage: settle-refresh.ts <git-ref>");
  const published = loadCatalogAtRef(ref);
  for (const { snapshot } of CURRENT_SOURCES) {
    const file = `data/sources/${snapshot}.json`;
    const { catalog, dropped } = dropRetypedRows(show(ref, file), JSON.parse(fs.readFileSync(file, "utf8")), published);
    if (dropped) { writeSourceJson(file, catalog); console.log(`${snapshot}: ${dropped} rows already carried under another vehicle type left out`); }
  }
  build();
  const makes = new Map(compact().makes.map((m) => [norm(m.make_name), m.make_id]));
  const makePins = JSON.parse(fs.readFileSync(MAKE_PINS, "utf8")) as Record<string, number>;
  const movedMakes = published.makes.filter((m) => (makes.get(norm(m.make_name)) ?? m.make_id) !== m.make_id);
  if (movedMakes.length) {
    for (const make of movedMakes) makePins[normalizeName(make.make_name)] = make.make_id;
    fs.writeFileSync(MAKE_PINS, `${JSON.stringify(makePins, null, 2)}\n`);
    build();
  }
  const pins = pinsFor(published, compareCatalogs(published, compact(), readRetractions()).changedIds);
  if (pins.length) {
    const all = [...(JSON.parse(fs.readFileSync(MODEL_PINS, "utf8")) as ModelPin[]), ...pins].sort((a, b) => a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0) || a[3] - b[3]);
    fs.writeFileSync(MODEL_PINS, `[\n${all.map((pin) => `  ${JSON.stringify(pin).replace(/,/g, ", ")}`).join(",\n")}\n]\n`);
    build();
  }
  const report = compareCatalogs(published, compact(), readRetractions());
  console.log(JSON.stringify({ makesPinned: movedMakes.map((m) => m.make_name), modelsPinned: pins.length, additions: report.additions, compatible: report.compatible,
    ...(report.compatible ? {} : { removed: report.removed, changedIds: report.changedIds, changedMakes: report.changedMakes, changedFirstSelections: report.changedFirstSelections }) }, null, 2));
  if (!report.compatible) process.exitCode = 1;
}
if (require.main === module) main();
