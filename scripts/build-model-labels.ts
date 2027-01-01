import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ModelLabelEvidence } from "../src/labels";
import type { CatalogSnapshot } from "./identity-types";
import { normalizeName } from "./catalog-types";
import type { Family } from "./uk-model-families";

interface LabelGroup { make: string; models: string[]; kind: ModelLabelEvidence["kind"] }
interface Entry extends ModelLabelEvidence { makeId: number; modelId: number; vehicleTypeId: number; years: number[] }

// Join to the published rows after composition. An imported ID can differ from the
// published ID, and a model name in one register can occupy several vehicle types.
const catalog: CatalogSnapshot = JSON.parse(readFileSync("data/compact.json", "utf8"));
const uk: { sourceId: string; families: Family[] } = JSON.parse(readFileSync("data/evidence/uk-model-families.json", "utf8"));
const us: { sourceId: string; groups: LabelGroup[] } = JSON.parse(readFileSync("data/evidence/vpic-model-labels.json", "utf8"));
const makes = new Map(catalog.makes.map(m => [m.make_name, m.make_id]));
const names = catalog.modelNames.map(normalizeName);
const selectedMakes = new Set([...us.groups, ...uk.families].map(group => makes.get(group.make)));
const models = new Map<string, number[][]>();
for (const row of catalog.models) {
  if (!selectedMakes.has(row[1])) continue;
  const key = row[1] + ":" + names[row[3]];
  const list = models.get(key) ?? [];
  list.push(row);
  models.set(key, list);
}
const entries = new Map<string, Entry>();

function record(sourceId: string, kind: Entry["kind"], make: string, model: string, scope?: Family): void {
  const source = catalog.sources.findIndex(s => s.source_id === sourceId);
  const makeId = makes.get(make);
  if (makeId === undefined || source < 0) throw new Error(`Missing make or source: ${make} ${sourceId}`);
  let matched = false;
  for (const [year, , modelId, , vehicleTypeId, mask] of models.get(makeId + ":" + normalizeName(model)) ?? []) {
    if (!(mask & 2 ** source)) continue;
    if (scope && (year !== scope.year || vehicleTypeId !== scope.vehicleTypeId)) continue;
    const key = [sourceId, makeId, modelId, vehicleTypeId].join(":");
    const entry = entries.get(key) ?? { makeId, modelId, vehicleTypeId, sourceId, kind, years: [] };
    if (entry.kind !== kind || entry.years.includes(year)) throw new Error(`Conflicting label: ${key} ${year}`);
    entry.years.push(year);
    entries.set(key, entry);
    matched = true;
  }
  if (!matched) throw new Error(`No published row for ${sourceId} ${make} ${model} ${scope?.year ?? ""}`);
}

for (const group of us.groups) {
  for (const model of group.models) record(us.sourceId, group.kind, group.make, model);
}
for (const family of uk.families) {
  if (new Set(family.codes).size < 2) throw new Error(`Expected distinct codes for ${family.model}`);
  record(uk.sourceId, "model-family", family.make, family.model, family);
}

const rows = [...entries.values()];
const outPath = path.join("data", "runtime", "labels.json");
mkdirSync(path.dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(rows));
console.log(`Model labels: ${rows.length} selections across ${rows.reduce((sum, r) => sum + r.years.length, 0)} source rows.`);
