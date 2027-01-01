/**
 * Official EPA bulk feed. Configuration names remain distinct; no suffix stripping.
 *
 * Historical estate and convertible bodies (e.g. "CTS Wagon", "230i Convertible") are added outside the regular year
 * window only through the reviewed mappings in
 * data/evidence/fueleconomy-us-body-derivatives.json: an EPA configuration whose
 * make and model exactly equal a mapped epaModel is published under the
 * derivative's model name for that model year. Observed years and EPA record IDs
 * are written to data/evidence/fueleconomy-us-body-derivatives-observed.json.
 *
 * Body families in the same file ("GLE Coupe", "4 Series Gran Coupe") publish one
 * model per body of a nameplate from the exact EPA names reviewed for it, in the
 * model years those names appear and no other.
 */
import fs from "fs";
import path from "path";
import { parseArgs } from "node:util";
import { createHash } from "node:crypto";
import { stableSourceId, assertNoIdCollision, writeSnapshot, type SourceCatalog } from "./catalog-types";
export const FEED_URL = "https://www.fueleconomy.gov/feg/epadata/vehicles.csv";
const DERIVATIVES_PATH = path.join(__dirname, "..", "data", "evidence", "fueleconomy-us-body-derivatives.json");
const OBSERVED_PATH = path.join(__dirname, "..", "data", "evidence", "fueleconomy-us-body-derivatives-observed.json");
/** A reviewed EPA body derivative: exact EPA configuration names published as one body-specific model. */
export interface BodyDerivative { make: string; model: string; bodyStyle: string; epaModels: string[] }
export interface DerivativeObservation { make: string; model: string; years: number[]; epaIds: string[] }
export function loadBodyDerivatives(filePath = DERIVATIVES_PATH): BodyDerivative[] {
  return (JSON.parse(fs.readFileSync(filePath, "utf8")) as { derivatives: BodyDerivative[] }).derivatives;
}
/** A reviewed body family: every EPA configuration of one body of a nameplate, published as one model named as the maker names the body. */
/** `modelId` is set only where an earlier release already published this model name from another source: the family keeps that ID in every year. */
export interface BodyFamily extends BodyDerivative { baseModel: string; modelId?: number }
export function loadBodyFamilies(filePath = DERIVATIVES_PATH): BodyFamily[] {
  return (JSON.parse(fs.readFileSync(filePath, "utf8")) as { families?: BodyFamily[] }).families ?? [];
}
/** Rows for mapped EPA names, renamed to the derivative model; every year of the feed counts. */
export function bodyDerivativeRows(rows: Record<string, string>[], derivatives: BodyDerivative[], observations: DerivativeObservation[] = []): Record<string, string>[] {
  const out: Record<string, string>[] = [];
  for (const d of derivatives) {
    const matched = rows.filter(r => r.make.trim() === d.make && d.epaModels.includes(r.model.trim()));
    if (!matched.length) throw new Error(`EPA body derivative ${d.make} ${d.model} matched no configurations`);
    const publishedId = (d as BodyFamily).modelId;
    out.push(...matched.map(r => ({ ...r, model: d.model, ...(publishedId ? { publishedModelId: String(publishedId) } : {}) })));
    observations.push({ make: d.make, model: d.model, years: [...new Set(matched.map(r => Number(r.year)))].sort((a, b) => a - b), epaIds: matched.map(r => r.id).sort((a, b) => Number(a) - Number(b)) });
  }
  return out;
}
/**
 * Classifies an EPA configuration name to distinguish legitimate body/model names from
 * wheel-size, tire-type, and charger-kW configuration suffixes (e.g. `iX4 50 xDrive 20 inch All-Season Tires`,
 * `TZ 450e 11kW 20 inch Wheels`).
 */
export function classifyEpaModelName(modelName: string): {
  isConfigNoise: boolean;
  reasons: string[];
} {
  const reasons: string[] = [];
  if (/\b\d{2}\s*(?:inch|in\b|")\s*(?:wheels?|tires?|all[- ]season|summer|winter)/i.test(modelName)) {
    reasons.push("wheel-or-tire-config");
  }
  if (/\b\d+(?:\.\d+)?\s*kW\b/i.test(modelName)) {
    reasons.push("charger-kw-config");
  }
  if (/\b(?:all[- ]season|summer|winter|performance|all[- ]terrain)\s+tires?\b/i.test(modelName)) {
    reasons.push("tire-type-config");
  }
  return { isConfigNoise: reasons.length > 0, reasons };
}
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = []; let row: string[] = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') { if (quoted && text[i + 1] === '"') { field += '"'; i++; } else quoted = !quoted; }
    else if (!quoted && (c === "," || c === "\n")) {
      row.push(field.replace(/\r$/, "")); field = "";
      if (c === "\n") { rows.push(row); row = []; }
    } else field += c;
  }
  if (quoted) throw new Error("Unterminated CSV field");
  if (field || row.length) { row.push(field.replace(/\r$/, "")); rows.push(row); }
  const headers = rows.shift(); if (!headers) throw new Error("Missing CSV header");
  for (const key of ["id", "make", "model", "year", "VClass"]) if (!headers.includes(key)) throw new Error(`Missing EPA column ${key}`);
  return rows.filter(r => r.some(Boolean)).map(r => {
    if (r.length !== headers.length) throw new Error("CSV column count mismatch");
    return Object.fromEntries(headers.map((h, i) => [h, r[i]]));
  });
}
export function epaVehicleType(value: string): number {
  if (/Special Purpose/i.test(value)) return 10002;
  if (/Pickup|Cargo/i.test(value)) return 3;
  if (/Sport Utility|SUV|Minivan|Passenger Van|Vans, Passenger/i.test(value)) return 7;
  if (/Car|Seater|Station Wagon/i.test(value)) return 2;
  throw new Error(`Unmapped EPA vehicle class: ${value}`);
}
export function buildSourceCatalog(rows: Record<string, string>[], retrievedAt: string): SourceCatalog {
  // Reviewed separator-only spelling: preserve the established catalog phrase.
  // Raw EPA spelling remains in the evidence sidecar; no body/spec tokens are removed.
  rows = rows.map(r => r.make === "Mercedes-Benz" && r.model === "AMG G63" ? { ...r, model: "AMG G 63" } : r);
  const makeNames = [...new Set(rows.map(r => r.make.trim().toUpperCase()))].sort();
  const modelNames = [...new Set(rows.map(r => r.model.trim()))].sort();
  const used = new Map<number, string>();
  const id = (key: string) => { const value = stableSourceId(key); assertNoIdCollision(used, value, key, "EPA"); return value; };
  const makes = makeNames.map(name => ({ make_id: id(`fueleconomy-us:make:${name}`), make_name: name }));
  const makeIds = new Map(makes.map(m => [m.make_name, m.make_id]));
  const names = new Map(modelNames.map((n, i) => [n, i]));
  const unique = new Map<string, SourceCatalog["models"][number]>();
  for (const r of rows) {
    const make = r.make.trim().toUpperCase(), model = r.model.trim(), year = Number(r.year);
    if (!make || !model || !Number.isInteger(year) || year < 1984 || year > 2200 || !/^\d+$/.test(r.id)) throw new Error("Invalid EPA identity");
    const type = epaVehicleType(r.VClass);
    const modelKey = `fueleconomy-us:model:${make}:${model.toUpperCase()}`;
    let modelId: number;
    if (r.publishedModelId) { modelId = Number(r.publishedModelId); if (!Number.isSafeInteger(modelId) || modelId <= 0) throw new Error("Invalid published model ID"); assertNoIdCollision(used, modelId, modelKey, "EPA"); }
    else modelId = id(modelKey);
    const tuple: SourceCatalog["models"][number] = [year, makeIds.get(make)!, modelId, names.get(model)!, type];
    unique.set(tuple.join(":"), tuple);
  }
  const models = [...unique.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[3] - b[3] || a[4] - b[4]);
  return { metadata: { id: "fueleconomy-us", name: "FuelEconomy.gov U.S. model configurations", url: "https://www.fueleconomy.gov/feg/ws/", license: "U.S. government public data", region: "United States", retrievedAt,
    description: "EPA model-year configuration names. Body, drivetrain and performance suffixes are preserved; configurations are not assertions of visual equivalence." },
    makes, modelNames, models, vehicleTypes: [{ vehicle_type_id: 10002, vehicle_type_name: "Other Vehicle" }, { vehicle_type_id: 2, vehicle_type_name: "Passenger Car" }, { vehicle_type_id: 3, vehicle_type_name: "Truck" }, { vehicle_type_id: 7, vehicle_type_name: "Multipurpose Passenger Vehicle (MPV)" }].filter(t => models.some(r => r[4] === t.vehicle_type_id)) };
}
async function main() {
  const { values: args } = parseArgs({ options: { input: { type: "string" }, out: { type: "string", default: "data/sources/fueleconomy-us.json" }, "start-year": { type: "string", default: "2022" }, "end-year": { type: "string", default: String(new Date().getUTCFullYear() + 1) }, "retrieved-at": { type: "string" }, "evidence-out": { type: "string", default: "data/evidence/fueleconomy-us.json" }, prune: { type: "boolean", default: false }, "derivatives-only": { type: "boolean", default: false }, "exclude-config-noise": { type: "boolean", default: false } } });
  const start = Number(args["start-year"]), end = Number(args["end-year"]);
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1984 || end > 2200 || start > end) throw new Error("Invalid year range");
  let csv: string;
  if (args.input) csv = fs.readFileSync(args.input, "utf8");
  else {
    let downloaded: string | undefined;
    for (let attempt = 1; attempt <= 3; attempt++) {
      const response = await fetch(FEED_URL, { signal: AbortSignal.timeout(120_000) });
      if (response.ok) { downloaded = await response.text(); break; }
      if (attempt === 3 || (response.status < 500 && response.status !== 429)) throw new Error(`EPA HTTP ${response.status}`);
      await new Promise(resolve => setTimeout(resolve, attempt * 1000));
    }
    if (!downloaded) throw new Error("Empty EPA download");
    csv = downloaded;
    fs.mkdirSync(".cache/fueleconomy", { recursive: true }); fs.writeFileSync(".cache/fueleconomy/vehicles.csv", csv);
  }
  const allRows = parseCsv(csv);
  const rows = allRows.filter(
    r => Number(r.year) >= start && Number(r.year) <= end && (!args["exclude-config-noise"] || !classifyEpaModelName(r.model).isConfigNoise),
  );
  if (!rows.length) throw new Error("EPA returned no rows in requested range");
  const observations: DerivativeObservation[] = [];
  const derivativeRows = bodyDerivativeRows(allRows, [...loadBodyDerivatives(), ...loadBodyFamilies()], observations);
  const retrievedAt = args["retrieved-at"] ?? new Date().toISOString().slice(0, 10);
  fs.writeFileSync(OBSERVED_PATH, `${JSON.stringify({ source: FEED_URL, retrievedAt, sha256: createHash("sha256").update(csv).digest("hex"), derivatives: observations }, null, 2)}\n`);
  if (args["derivatives-only"]) {
    // Adds only the reviewed derivatives; the published window and its evidence sidecar stay as they are.
    const published = JSON.parse(fs.readFileSync(args.out!, "utf8")) as SourceCatalog;
    writeSnapshot(args.out!, buildSourceCatalog(derivativeRows, published.metadata.retrievedAt), false);
    console.log(`EPA: ${derivativeRows.length} reviewed body-derivative configurations merged`);
    return;
  }
  const catalog = buildSourceCatalog([...rows, ...derivativeRows], retrievedAt);
  const fields = ["id", "make", "model", "year", "VClass", "drive", "trany", "cylinders", "displ", "fuelType", "eng_dscr", "atvType"];
  fs.mkdirSync(path.dirname(args["evidence-out"]!), { recursive: true });
  fs.writeFileSync(args["evidence-out"]!, JSON.stringify({ schemaVersion: 1, sourceId: catalog.metadata.id, url: FEED_URL, retrievedAt, sha256: createHash("sha256").update(csv).digest("hex"), yearBasis: "model-year", records: rows.map(r => Object.fromEntries(fields.filter(k => r[k]).map(k => [k, r[k]]))) }));
  writeSnapshot(args.out!, catalog, args.prune!);
  console.log(`EPA: ${rows.length} configurations → ${catalog.models.length} model/year/type records`);
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
