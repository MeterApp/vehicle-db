/**
 * Refreshes the current and the next model year from every bulk source that dates them.
 *
 * Model years appear in the sources all year long, so a snapshot that is weeks
 * old answers "not carried" for cars on sale. One command, one window, all
 * sources: nobody adds next year's models one request at a time.
 *
 *   pnpm run refresh:current                     # refresh every source
 *   pnpm run refresh:current --max-age-days 7    # only sources read longer ago than that
 *   pnpm run refresh:current --check             # print each source's age, change nothing
 *
 * A source that is down is reported and the others still run; the exit code is
 * 1 only when no due source could be read. Malaysia's register is left out: it
 * dates used imports by registration year. The EU, UK, Brazilian and Australian
 * sources publish yearly to quarterly files and keep their own commands.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

const ROOT = path.join(__dirname, "..");
const DAY_MS = 86_400_000;
export interface CurrentSource { snapshot: string; script: string; args: (year: number) => string[] }
export const CURRENT_SOURCES: CurrentSource[] = [
  // vPIC refuses a busy address: one request a second, resumable from its cache.
  { snapshot: "nhtsa", script: "import-nhtsa.ts", args: (y) => ["--start-year", `${y}`, "--end-year", `${y + 1}`, "--merge", "--cache-dir", `.cache/nhtsa-${new Date().toISOString().slice(0, 10)}`, "--interval-ms", "1000", "--concurrency", "6"] },
  { snapshot: "fueleconomy-us", script: "import-fueleconomy-us.ts", args: () => [] },
  { snapshot: "rdw-nl", script: "import-rdw-nl.ts", args: (y) => ["--start-year", `${y}`, "--end-year", `${y}`, "--rows-only"] },
  { snapshot: "nzta-asia-pacific", script: "import-nzta-asia-pacific.ts", args: (y) => ["--start-year", `${y}`, "--end-year", `${y + 1}`] },
];

/** Whole days since a snapshot was read; a snapshot without a date is always due. */
export function ageInDays(retrievedAt: string | undefined, now: Date): number {
  const read = Date.parse(retrievedAt ?? "");
  return Number.isNaN(read) ? Infinity : Math.floor((now.getTime() - read) / DAY_MS);
}

export function dueSources(ages: { snapshot: string; days: number }[], maxAgeDays: number): string[] {
  return ages.filter((row) => row.days >= maxAgeDays).map((row) => row.snapshot);
}

function readAges(now: Date) {
  return CURRENT_SOURCES.map(({ snapshot }) => {
    const { metadata } = JSON.parse(fs.readFileSync(path.join(ROOT, "data/sources", `${snapshot}.json`), "utf8")) as { metadata: { retrievedAt?: string } };
    return { snapshot, retrievedAt: metadata.retrievedAt, days: ageInDays(metadata.retrievedAt, now) };
  });
}

function run(source: CurrentSource, year: number): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["--import", "tsx", path.join("scripts", source.script), ...source.args(year)], { cwd: ROOT, stdio: "inherit" });
    child.on("error", () => resolve(false));
    child.on("exit", (code) => resolve(code === 0));
  });
}

async function main() {
  const { values } = parseArgs({ options: { "max-age-days": { type: "string", default: "0" }, check: { type: "boolean", default: false } } });
  const maxAge = Number(values["max-age-days"]);
  if (!Number.isInteger(maxAge) || maxAge < 0) throw new Error("--max-age-days is a whole number of days");
  const now = new Date();
  const ages = readAges(now);
  const due = dueSources(ages, maxAge);
  if (values.check) { console.log(JSON.stringify({ ages, due }, null, 2)); return; }
  // Different hosts and different files, so the sources run side by side.
  const results = await Promise.all(CURRENT_SOURCES.filter((s) => due.includes(s.snapshot)).map(async (s) => ({ source: s.snapshot, ok: await run(s, now.getUTCFullYear()) })));
  const failed = results.filter((r) => !r.ok).map((r) => r.source);
  console.log(JSON.stringify({ refreshed: results.filter((r) => r.ok).map((r) => r.source), failed, fresh: ages.filter((a) => !due.includes(a.snapshot)).map((a) => a.snapshot) }, null, 2));
  if (results.length > 0 && failed.length === results.length) process.exitCode = 1;
}
if (require.main === module) main().catch((error) => { console.error(error); process.exitCode = 1; });
