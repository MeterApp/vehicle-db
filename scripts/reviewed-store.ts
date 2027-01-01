import fs from "fs";
import path from "path";
import { compareStrings, type SourceCatalog, type SourceMetadata } from "./catalog-types";
import { buildReviewedCatalogs, type ReviewedModel } from "./import-reviewed-models";

export const REVIEWED_DIR = path.join(__dirname, "..", "data", "evidence", "reviewed");
export const LEGACY_REVIEWED_FILE = path.join(__dirname, "..", "data", "evidence", "manufacturer-reviewed.json");

export interface ReviewedEvidenceItem {
  url: string;
  note: string;
}

export interface ReviewedMakeEntry {
  model: string;
  vehicleTypeId: number;
  market: string;
  yearBasis?: "model-year" | "catalog-year";
  /** Single years or inclusive `[from, to]` ranges. */
  years: (number | [number, number])[];
  /** Index into the file's `evidence` array. */
  evidence: number;
  /** Optional override when a make slug holds records for more than one makeId/spelling. */
  makeId?: number;
  make?: string;
  /** Optional catalog names this entry must never resolve to (checked automatically by replay). */
  forbidSubstitutions?: string[];
}

export interface ReviewedMakeFile {
  make: string;
  makeId: number;
  evidence: ReviewedEvidenceItem[];
  entries: ReviewedMakeEntry[];
}

export interface ReviewedMetadataFile {
  schemaVersion: 2;
  metadata: SourceMetadata;
  catalogYearMetadata: SourceMetadata;
}

export interface RetainedReviewedRow {
  sourceId: "manufacturer-reviewed" | "manufacturer-reviewed-catalog";
  year: number;
  makeId: number;
  make: string;
  modelId: number;
  model: string;
  vehicleTypeId: number;
}

export interface RetainedReviewedFile {
  schemaVersion: 1;
  note: string;
  rows: RetainedReviewedRow[];
}

export interface LoadedReviewedData {
  metadata: SourceMetadata;
  catalogYearMetadata: SourceMetadata;
  records: ReviewedModel[];
  retained: RetainedReviewedRow[];
  /** Entries with co-located `forbidSubstitutions` assertions for automatic replay verification. */
  replayChecks: {
    year: number;
    make: string;
    model: string;
    vehicleTypeId: number;
    market: string;
    yearBasis: "model-year" | "catalog-year";
    forbidSubstitutions: string[];
  }[];
}

export function makeFileSlug(make: string): string {
  const slug = make
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "other";
}

export function expandYears(years: readonly (number | [number, number])[]): number[] {
  const out: number[] = [];
  for (const item of years) {
    if (typeof item === "number") {
      if (!Number.isInteger(item)) throw new Error(`Invalid reviewed year: ${item}`);
      out.push(item);
    } else if (Array.isArray(item) && item.length === 2 && Number.isInteger(item[0]) && Number.isInteger(item[1]) && item[0] <= item[1]) {
      for (let y = item[0]; y <= item[1]; y++) out.push(y);
    } else {
      throw new Error(`Invalid reviewed year range: ${JSON.stringify(item)}`);
    }
  }
  return out;
}

export function compressYears(years: readonly number[]): (number | [number, number])[] {
  const sorted = [...new Set(years)].sort((a, b) => a - b);
  const out: (number | [number, number])[] = [];
  let i = 0;
  while (i < sorted.length) {
    const start = sorted[i]!;
    let end = start;
    while (i + 1 < sorted.length && sorted[i + 1] === end + 1) {
      end = sorted[++i]!;
    }
    out.push(start === end ? start : [start, end]);
    i++;
  }
  return out;
}

/**
 * Loads reviewed manufacturer evidence from either the sharded `data/evidence/reviewed/` directory
 * or a legacy single `manufacturer-reviewed.json` file.
 */
export function loadReviewedEvidence(sourcePath: string = REVIEWED_DIR): LoadedReviewedData {
  if (!fs.existsSync(sourcePath)) {
    throw new Error(`Reviewed evidence path not found: ${sourcePath}`);
  }
  const stat = fs.statSync(sourcePath);
  if (stat.isFile()) {
    const raw = JSON.parse(fs.readFileSync(sourcePath, "utf8")) as {
      metadata: SourceMetadata;
      catalogYearMetadata: SourceMetadata;
      records: ReviewedModel[];
    };
    return {
      metadata: raw.metadata,
      catalogYearMetadata: raw.catalogYearMetadata,
      records: raw.records,
      retained: [],
      replayChecks: [],
    };
  }

  const meta = JSON.parse(fs.readFileSync(path.join(sourcePath, "_metadata.json"), "utf8")) as ReviewedMetadataFile;
  const retainedPath = path.join(sourcePath, "_retained.json");
  const retained = fs.existsSync(retainedPath)
    ? (JSON.parse(fs.readFileSync(retainedPath, "utf8")) as RetainedReviewedFile).rows
    : [];

  const records: ReviewedModel[] = [];
  const replayChecks: LoadedReviewedData["replayChecks"] = [];
  const files = fs
    .readdirSync(sourcePath)
    .filter((f) => f.endsWith(".json") && !f.startsWith("_"))
    .sort(compareStrings);

  for (const file of files) {
    const filePath = path.join(sourcePath, file);
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as ReviewedMakeFile;
    if (!parsed.make || !Number.isSafeInteger(parsed.makeId) || !Array.isArray(parsed.evidence) || !Array.isArray(parsed.entries)) {
      throw new Error(`Invalid reviewed make file: ${filePath}`);
    }
    for (const entry of parsed.entries) {
      const ev = parsed.evidence[entry.evidence];
      if (!ev) throw new Error(`${file}: missing evidence index ${entry.evidence} for ${entry.model}`);
      const make = entry.make ?? parsed.make;
      const makeId = entry.makeId ?? parsed.makeId;
      const years = expandYears(entry.years);
      for (const year of years) {
        records.push({
          year,
          makeId,
          make,
          model: entry.model,
          vehicleTypeId: entry.vehicleTypeId,
          market: entry.market,
          url: ev.url,
          note: ev.note,
          ...(entry.yearBasis ? { yearBasis: entry.yearBasis } : {}),
        });
        if (entry.forbidSubstitutions?.length) {
          replayChecks.push({
            year,
            make,
            model: entry.model,
            vehicleTypeId: entry.vehicleTypeId,
            market: entry.market,
            yearBasis: entry.yearBasis ?? "model-year",
            forbidSubstitutions: entry.forbidSubstitutions,
          });
        }
      }
    }
  }

  return {
    metadata: meta.metadata,
    catalogYearMetadata: meta.catalogYearMetadata,
    records,
    retained,
    replayChecks,
  };
}

const VEHICLE_TYPES = [
  { vehicle_type_id: 1, vehicle_type_name: "Motorcycle" },
  { vehicle_type_id: 2, vehicle_type_name: "Passenger Car" },
  { vehicle_type_id: 3, vehicle_type_name: "Truck" },
  { vehicle_type_id: 5, vehicle_type_name: "Bus" },
  { vehicle_type_id: 7, vehicle_type_name: "Multipurpose Passenger Vehicle (MPV)" },
  { vehicle_type_id: 10001, vehicle_type_name: "Auto Rickshaw" },
  { vehicle_type_id: 10002, vehicle_type_name: "Other Vehicle" },
];

/**
 * Compiles `manufacturer-reviewed` and `manufacturer-reviewed-catalog` `SourceCatalog`s in memory
 * from `data/evidence/reviewed/`, merging any retained compatibility rows from `_retained.json`.
 */
export function compileReviewedCatalogs(sourcePath: string = REVIEWED_DIR): SourceCatalog[] {
  const loaded = loadReviewedEvidence(sourcePath);
  const catalogs = buildReviewedCatalogs({
    records: loaded.records,
    metadata: loaded.metadata,
    catalogYearMetadata: loaded.catalogYearMetadata,
  });

  if (loaded.retained.length === 0) return catalogs;

  return catalogs.map((catalog) => {
    const extra = loaded.retained.filter((r) => r.sourceId === catalog.metadata.id);
    if (extra.length === 0) return catalog;

    const existingKeys = new Set(catalog.models.map((m) => `${m[0]}:${m[1]}:${m[2]}:${m[4]}`));
    const makeNames = new Map(catalog.makes.map((m) => [m.make_id, m.make_name]));
    const rows = catalog.models.map((m) => ({
      year: m[0],
      makeId: m[1],
      modelId: m[2],
      modelName: catalog.modelNames[m[3]]!,
      vehicleTypeId: m[4],
    }));

    for (const r of extra) {
      const k = `${r.year}:${r.makeId}:${r.modelId}:${r.vehicleTypeId}`;
      if (existingKeys.has(k)) continue;
      existingKeys.add(k);
      if (!makeNames.has(r.makeId)) makeNames.set(r.makeId, r.make);
      rows.push({
        year: r.year,
        makeId: r.makeId,
        modelId: r.modelId,
        modelName: r.model,
        vehicleTypeId: r.vehicleTypeId,
      });
    }

    rows.sort(
      (a, b) =>
        a.year - b.year ||
        compareStrings(makeNames.get(a.makeId) ?? "", makeNames.get(b.makeId) ?? "") ||
        compareStrings(a.modelName, b.modelName) ||
        a.vehicleTypeId - b.vehicleTypeId,
    );

    const modelNames = [...new Set(rows.map((r) => r.modelName))].sort(compareStrings);
    const nameIdx = new Map(modelNames.map((n, i) => [n, i]));
    const usedMakes = new Set(rows.map((r) => r.makeId));
    const usedTypes = new Set(rows.map((r) => r.vehicleTypeId));

    return {
      ...catalog,
      makes: [...makeNames]
        .filter(([id]) => usedMakes.has(id))
        .map(([make_id, make_name]) => ({ make_id, make_name }))
        .sort((a, b) => compareStrings(a.make_name, b.make_name) || a.make_id - b.make_id),
      modelNames,
      models: rows.map((r) => [r.year, r.makeId, r.modelId, nameIdx.get(r.modelName)!, r.vehicleTypeId]),
      vehicleTypes: VEHICLE_TYPES.filter((t) => usedTypes.has(t.vehicle_type_id)),
    };
  });
}

/**
 * Formats a `ReviewedMakeFile` cleanly with one compact line per entry/evidence item so git diffs
 * stay minimal and readable.
 */
export function formatReviewedMakeFile(file: ReviewedMakeFile): string {
  const lines: string[] = [
    "{",
    `  "make": ${JSON.stringify(file.make)},`,
    `  "makeId": ${file.makeId},`,
    `  "evidence": [`,
    ...file.evidence.map((ev, i) => `    ${JSON.stringify(ev)}${i + 1 < file.evidence.length ? "," : ""}`),
    "  ],",
    `  "entries": [`,
    ...file.entries.map((entry, i) => `    ${JSON.stringify(entry)}${i + 1 < file.entries.length ? "," : ""}`),
    "  ]",
    "}",
    "",
  ];
  return lines.join("\n");
}
