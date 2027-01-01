/** Private cohorts stay outside the repository; reports contain no account identifiers. */
import fs from "fs";
import path from "path";
import { createHash } from "crypto";
import { execFileSync } from "child_process";
import { resolveVehicle, type ResolveVehicleOptions, type VehicleResolutionStatus } from "../src/resolve";
import { searchVehicles } from "../src/search";
import { evaluateVisualCompatibility, type ScopeContext, type VisualCompatibility } from "../src/identity";
import graph from "../src/identity-data";
import { loadReviewedEvidence, REVIEWED_DIR } from "./reviewed-store";

export interface VisualReplayCase { requested: string; asset: string; context: ScopeContext; expected: "allow" | "deny" | "unknown"; note?: string }
/** Each case asks the bundled rules whether an image of `asset` may stand for `requested` in that context. */
export function replayVisualCompatibility(cases: VisualReplayCase[], rules: readonly VisualCompatibility[] = graph.visualCompatibility) {
  const visual = new Set(graph.identities.filter(n => n.kind === "visual").map(n => n.id));
  return cases.map(row => {
    if (!["allow", "deny", "unknown"].includes(row.expected)) throw new Error("Invalid expected decision");
    const known = visual.has(row.requested) && visual.has(row.asset);
    const decision = evaluateVisualCompatibility(rules, row.requested, row.asset, row.context);
    return { ...row, decision, passed: known && decision === row.expected };
  });
}

export interface ReplayCase {
  query?: string;
  make?: string;
  model?: string;
  year?: number;
  n?: number;
  cohort: "customer" | "synthetic" | "haraj-sweep";
  options?: ResolveVehicleOptions;
  expectedStatus?: VehicleResolutionStatus;
  forbiddenModelNames?: string[];
}

export interface ReplayOptions {
  /** Also collect autocomplete candidates for each case (needed only when writing full cohort reports). */
  includeSearch?: boolean;
}

/** Loads replay cases from either a single JSON file or a directory of per-make JSON shards. */
export function loadReplayFixtures(inputPath: string): { cases: ReplayCase[]; hashText: string } {
  const stat = fs.statSync(inputPath);
  if (stat.isFile()) {
    const text = fs.readFileSync(inputPath, "utf8");
    return { cases: JSON.parse(text) as ReplayCase[], hashText: text };
  }
  const files = fs
    .readdirSync(inputPath)
    .filter((f) => f.endsWith(".json"))
    .sort();
  const cases: ReplayCase[] = [];
  const chunks: string[] = [];
  for (const file of files) {
    const text = fs.readFileSync(path.join(inputPath, file), "utf8");
    chunks.push(file + "\0" + text);
    cases.push(...(JSON.parse(text) as ReplayCase[]));
  }
  return { cases, hashText: chunks.join("\n") };
}

export function replay(cases: ReplayCase[], options: ReplayOptions = {}) {
  const includeSearch = options.includeSearch ?? false;
  return cases.map(row => {
    if (!["customer","synthetic","haraj-sweep"].includes(row.cohort) || (row.n !== undefined && (!Number.isInteger(row.n) || row.n < 1))) throw new Error("Invalid replay cohort/count");
    const query = row.query ?? [row.year,row.make,row.model].filter(x=>x!==undefined).join(" ");
    const resolved = resolveVehicle(query,row.options);
    const candidates = includeSearch
      ? searchVehicles(query,{year:row.options?.year ?? row.year,sourceId:row.options?.sourceId,vehicleTypeId:row.options?.vehicleTypeId,limit:5})
      : undefined;
    const forbidden = resolved.status === "MATCHED" && resolved.selection.catalogSelections.some(s => row.forbiddenModelNames?.some(n=>n.toUpperCase()===s.modelName.toUpperCase()));
    return { query, cohort:row.cohort, requests:row.n??1, demandWeight:row.cohort==="customer" ? row.n??1 : 0,
      status:resolved.status, resolution:resolved, ...(candidates !== undefined ? { autocompleteCandidates: candidates } : {}),
      reviewed:row.expectedStatus!==undefined, passed:(!row.expectedStatus || row.expectedStatus===resolved.status) && !forbidden };
  });
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const withSearch = argv.includes("--with-search");
  const positional = argv.filter(arg => arg !== "--with-search");
  const defaultFixture = fs.existsSync("scripts/fixtures/replay")
    ? "scripts/fixtures/replay"
    : "scripts/fixtures/resolution-replay.json";
  const input = positional[0] ?? defaultFixture;
  const output = positional[1];
  // The appearance rules replay with the bundled fixture; a private cohort file replays names only.
  const visualRows = positional[0] ? [] : replayVisualCompatibility(JSON.parse(fs.readFileSync("scripts/fixtures/visual-compatibility-replay.json","utf8")));
  const visualCompatibility = {
    cases: visualRows.length,
    allow: visualRows.filter(r => r.decision === "allow").length,
    deny: visualRows.filter(r => r.decision === "deny").length,
    unknown: visualRows.filter(r => r.decision === "unknown").length,
    failures: visualRows.filter(r => !r.passed).map(r => ({ requested: r.requested, asset: r.asset, expected: r.expected, decision: r.decision })),
  };
  const { cases, hashText } = loadReplayFixtures(input);
  // Also auto-verify any co-located `forbidSubstitutions` declared in sharded reviewed make files.
  if (!positional[0] && fs.existsSync(path.join(REVIEWED_DIR, "_metadata.json"))) {
    for (const check of loadReviewedEvidence(REVIEWED_DIR).replayChecks) {
      cases.push({
        query: `${check.year} ${check.make} ${check.model}`,
        cohort: "synthetic",
        options: { market: check.market, vehicleTypeId: check.vehicleTypeId, yearBasis: check.yearBasis },
        expectedStatus: "MATCHED",
        forbiddenModelNames: check.forbidSubstitutions,
      });
    }
  }
  const rows = replay(cases, { includeSearch: withSearch || Boolean(output) });
  const cohorts: Record<string,{identities:number;requests:number;matchedRequests:number;reviewed:number;failures:number}> = {};
  for (const row of rows) {
    const c = cohorts[row.cohort] ??= { identities: 0, requests: 0, matchedRequests: 0, reviewed: 0, failures: 0 };
    c.identities++;
    c.requests += row.requests;
    if (row.status === "MATCHED") c.matchedRequests += row.requests;
    if (row.reviewed) c.reviewed++;
    if (!row.passed) c.failures++;
  }
  const hash = (value: string) => createHash("sha256").update(value).digest("hex");
  const report = {
    packageVersion: JSON.parse(fs.readFileSync("package.json","utf8")).version,
    commit: execFileSync("git",["rev-parse","HEAD"]).toString().trim(),
    catalogHash: hash(fs.readFileSync("data/compact.json","utf8")),
    resolverHash: hash(fs.readFileSync("src/resolve.ts","utf8")),
    fixtureHash: hash(hashText),
    runAt: new Date().toISOString(),
    cohorts,
    visualCompatibility,
    renderCorrectness: "not measured",
    rows,
  };
  if (output) fs.writeFileSync(output, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ ...report, rows: undefined }, null, 2));
  if (rows.some(r => !r.passed) || visualCompatibility.failures.length) process.exitCode = 1;
}
