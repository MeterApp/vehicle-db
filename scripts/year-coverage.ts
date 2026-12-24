/**
 * Which model years the catalog carries for a model, and which it skips.
 *
 *   pnpm run years show --make Ford --model Bronco [--live]   carried years, holes and, with --live, the years vPIC dates
 *   pnpm run years check <git-ref>                            fails when rows added by hand since <ref> leave a hole
 *
 * `check` reads only rows whose every source is a reviewed manufacturer record:
 * those are typed one vehicle at a time, which is how a run ends up with 2025
 * and 2027 and no 2026. Registers and vPIC have holes of their own that nobody
 * here chose. A model that really skipped a year is listed with its reason in
 * data/evidence/reviewed-year-gaps.json.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { normalizeName } from "./catalog-types";
import type { CatalogSnapshot } from "./identity-types";

const REVIEWED_GAPS = path.join(__dirname, "..", "data", "evidence", "reviewed-year-gaps.json");
const REVIEWED_SOURCE = /^manufacturer-reviewed/;
/** Longer holes are a nameplate that came back (Bronco 1996 to 2021), not a year somebody forgot. */
export const MAX_HOLE_YEARS = 3;
export interface YearHole { make: string; model: string; missing: number[] }
export interface ReviewedGap { make: string; model: string; years: number[]; reason: string; url: string }

/** The missing years between carried ones, for holes of at most `max` years. */
export function holes(years: Iterable<number>, max = MAX_HOLE_YEARS): number[][] {
  const sorted = [...new Set(years)].sort((a, b) => a - b);
  const out: number[][] = [];
  for (let i = 1; i < sorted.length; i++) {
    const size = sorted[i]! - sorted[i - 1]! - 1;
    if (size > 0 && size <= max) out.push(Array.from({ length: size }, (_, n) => sorted[i - 1]! + n + 1));
  }
  return out;
}

const nameKey = (make: string, model: string) => `${normalizeName(make)}|${normalizeName(model)}`;
function index(catalog: CatalogSnapshot) {
  const makes = new Map(catalog.makes.map((m) => [m.make_id, m.make_name]));
  const models = new Map<string, { make: string; model: string; years: Set<number>; byHand: Set<number> }>();
  for (const row of catalog.models) {
    const make = makes.get(row[1]!) ?? "", model = catalog.modelNames[row[3]!]!;
    const key = nameKey(make, model);
    const entry = models.get(key) ?? { make, model, years: new Set<number>(), byHand: new Set<number>() };
    models.set(key, entry);
    entry.years.add(row[0]!);
    const sources = catalog.sources.filter((_, bit) => Math.floor(row[5]! / 2 ** bit) % 2 === 1).map((s) => s.source_id);
    if (sources.length > 0 && sources.every((id) => REVIEWED_SOURCE.test(id))) entry.byHand.add(row[0]!);
  }
  return models;
}

/** Holes that touch a year added by hand since `before`, less the reviewed ones. */
export function newHoles(before: CatalogSnapshot, after: CatalogSnapshot, reviewed: ReviewedGap[] = []): YearHole[] {
  const old = index(before);
  const known = new Map<string, Set<number>>();
  for (const gap of reviewed) {
    const key = nameKey(gap.make, gap.model);
    known.set(key, new Set([...(known.get(key) ?? []), ...gap.years]));
  }
  const out: YearHole[] = [];
  for (const [key, entry] of index(after)) {
    const added = new Set([...entry.byHand].filter((year) => !old.get(key)?.years.has(year)));
    if (!added.size) continue;
    const missing = holes(entry.years)
      .filter((hole) => added.has(hole[0]! - 1) || added.has(hole[hole.length - 1]! + 1))
      .flat().filter((year) => !known.get(key)?.has(year));
    if (missing.length) out.push({ make: entry.make, model: entry.model, missing });
  }
  return out;
}

/** The years vPIC lists a model name in, one request a second. */
async function vpicYears(make: string, model: string, from: number, to: number): Promise<number[]> {
  const years: number[] = [];
  for (let year = from; year <= to; year++) {
    const response = await fetch(`https://vpic.nhtsa.dot.gov/api/vehicles/GetModelsForMakeYear/make/${encodeURIComponent(make)}/modelyear/${year}?format=json`, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`vPIC HTTP ${response.status} for ${year}`);
    const { Results } = (await response.json()) as { Results: { Make_Name: string; Model_Name: string }[] };
    if (Results.some((r) => nameKey(r.Make_Name, r.Model_Name) === nameKey(make, model))) years.push(year);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return years;
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { make: { type: "string" }, model: { type: "string" }, live: { type: "boolean", default: false }, from: { type: "string" } } });
  const read = () => JSON.parse(fs.readFileSync("data/compact.json", "utf8")) as CatalogSnapshot;
  if (positionals[0] === "show" && values.make && values.model) {
    const entry = index(read()).get(nameKey(values.make, values.model));
    const carried = [...(entry?.years ?? [])].sort((a, b) => a - b);
    const next = new Date().getUTCFullYear() + 1;
    const dated = values.live ? await vpicYears(values.make, values.model, Number(values.from ?? Math.max(1981, (carried[0] ?? next - 10) - 3)), next) : undefined;
    console.log(JSON.stringify({ make: entry?.make ?? values.make, model: entry?.model ?? values.model, carried, holes: holes(carried),
      ...(dated ? { vpic: dated, add: dated.filter((year) => !entry?.years.has(year)) } : {}) }, null, 2));
    return;
  }
  if (positionals[0] === "check" && positionals[1]) {
    const before = JSON.parse(execFileSync("git", ["show", `${positionals[1]}:data/compact.json`], { maxBuffer: 64 * 1024 * 1024 }).toString()) as CatalogSnapshot;
    const { gaps } = JSON.parse(fs.readFileSync(REVIEWED_GAPS, "utf8")) as { gaps: ReviewedGap[] };
    const found = newHoles(before, read(), gaps);
    for (const hole of found) console.error(`${hole.make} ${hole.model}: ${hole.missing.join(", ")} missing between carried years`);
    if (found.length) {
      console.error("Add the years the source dates, or list a year the model was not sold in data/evidence/reviewed-year-gaps.json with its source.");
      process.exitCode = 1;
    } else console.log("No new year holes in rows added by hand.");
    return;
  }
  throw new Error("Usage: year-coverage.ts show --make <make> --model <model> [--live] | check <git-ref>");
}
if (require.main === module) main().catch((error) => { console.error(error); process.exitCode = 1; });
