import fs from "fs";
import { execFileSync } from "child_process";
import type { CatalogSnapshot } from "./identity-types";
export const norm = (s: string) => s.trim().toUpperCase().replace(/\s+/g, " ");
/** One published selection: year, make ID, normalized model name and vehicle type. */
export const selectionKey = (d: CatalogSnapshot, r: number[]) => [r[0], r[1], norm(d.modelNames[r[3]]), r[4]].join(":");
/**
 * Selections withdrawn on purpose (data/retracted-selections.json): rows a
 * release published in error, retracted by a later one after review. A
 * retracted selection's removal is not a break, and neither is a first
 * selection that moves because the row that was first is retracted. Nothing
 * else is excused.
 */
export interface Retraction {
  release: string;
  reason: string;
  selections: string[];
}
export function readRetractions(path = "data/retracted-selections.json"): Set<string> {
  if (!fs.existsSync(path)) return new Set();
  const file = JSON.parse(fs.readFileSync(path, "utf8")) as { retractions: Retraction[] };
  return new Set(file.retractions.flatMap(r => r.selections));
}
export function compareCatalogs(before: CatalogSnapshot, after: CatalogSnapshot, retracted: ReadonlySet<string> = new Set()) {
  const key = selectionKey;
  const a = new Map(before.models.map(r => [key(before, r), r]));
  const b = new Map(after.models.map(r => [key(after, r), r]));
  const removed: string[] = [], changedIds: string[] = [], changedFirstSelections: string[] = [], changedMakes: number[] = [];
  let additions = 0, provenanceChanges = 0, retractedRemoved = 0, retractedFirst = 0;
  const sources = (d: CatalogSnapshot, r: number[]) => d.sources.filter((_, i) => (r[5] & 2 ** i) !== 0).map(s => s.source_id).sort().join(",");
  for (const [k, r] of a) { const next = b.get(k); if (!next) { if (retracted.has(k)) retractedRemoved++; else removed.push(k); } else {
    if (next[2] !== r[2]) changedIds.push(k);
    if (sources(before, r) !== sources(after, next)) provenanceChanges++;
  } }
  for (const k of b.keys()) if (!a.has(k)) additions++;
  for (const make of before.makes) if (!after.makes.some(m => m.make_id === make.make_id && norm(m.make_name) === norm(make.make_name))) changedMakes.push(make.make_id);
  const first = (d: CatalogSnapshot) => {
    const map = new Map<string, number[]>();
    for (const r of d.models) { const k = [r[0], r[1], norm(d.modelNames[r[3]])].join(":");
      if (!map.has(k) || r[4] < map.get(k)![4]) map.set(k, r);
    } return map;
  };
  const nextFirst = first(after);
  for (const [k, r] of first(before)) { const next = nextFirst.get(k); if (!next || next[2] !== r[2]) { if (retracted.has(key(before, r))) retractedFirst++; else changedFirstSelections.push(k); } }
  return { additions, provenanceChanges, retractedRemoved, retractedFirst, removed, changedIds, changedMakes, changedFirstSelections,
    compatible: !removed.length && !changedIds.length && !changedMakes.length && !changedFirstSelections.length };
}
if (require.main === module) {
  const ref = process.argv[2];
  if (!ref || ref.startsWith("-")) throw new Error("Usage: check-compatibility.ts <git-ref>");
  const before = JSON.parse(execFileSync("git", ["show", `${ref}:data/compact.json`], { maxBuffer: 50 * 1024 * 1024 }).toString());
  const report = compareCatalogs(before, JSON.parse(fs.readFileSync("data/compact.json", "utf8")), readRetractions());
  console.log(JSON.stringify(report, null, 2)); if (!report.compatible) process.exitCode = 1;
}
