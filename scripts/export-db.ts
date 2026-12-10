/**
 * The catalog as database files, for people who want SQL instead of the npm package.
 *
 *   tsx scripts/export-db.ts [--out exports]
 *
 * One table model (`buildTables`) is read from the same compiled data the package ships
 * (src/data.ts, src/identity-data.ts, src/market-data.ts) and written three ways:
 *
 *   exports/vehicle-db.sqlite          every table, primary keys, and a full-text index for autocomplete
 *   exports/vehicle-db.postgres.sql    schema `vehicle_db` and its rows; `psql -f` loads or reloads it
 *   exports/csv/<table>.csv            one RFC 4180 file per table, header row first
 *   exports/datapackage.json           the tables, columns, keys, row counts and file checksums
 *
 * The files are release assets (.github/workflows/publish.yml), never committed and never in the
 * npm package. Tables are grouped in layers that share keys, so a reader loads only what it needs:
 *
 *   core      what exists: sources, vehicle types, makes, models and model years
 *   markets   where a row or a model line is known to be offered
 *   identity  generations, facelifts, bodies, aliases and the evidence for them
 *
 * A model year's key is (year, model_id, vehicle_type_id) everywhere: one model id can be
 * published under two vehicle types, so the id alone is not a key.
 */
import fs from "fs";
import path from "path";
import { createHash } from "crypto";
import { createRequire } from "module";
import data from "../src/data";
import graph from "../src/identity-data";
import marketData from "../src/market-data";

export type ColumnType = "integer" | "text" | "json";
export interface Column { name: string; type: ColumnType; nullable?: boolean; description?: string }
export type Cell = string | number | null;
export interface Table {
  name: string;
  layer: "core" | "markets" | "identity";
  description: string;
  columns: Column[];
  primaryKey: string[];
  rows: Cell[][];
}

const int = (name: string, description?: string): Column => ({ name, type: "integer", description });
const text = (name: string, description?: string): Column => ({ name, type: "text", description });
const optional = (column: Column): Column => ({ ...column, nullable: true });
const json = (name: string, description?: string): Column => ({ name, type: "json", nullable: true, description });
/** A list or object as JSON text, or null when the record has none. */
const jsonCell = (value: unknown): Cell => (value == null || (Array.isArray(value) && value.length === 0) ? null : JSON.stringify(value));
const compare = (a: Cell, b: Cell) => (a === b ? 0 : a === null ? -1 : b === null ? 1 : a < b ? -1 : 1);

/** Rows in primary-key order, so two exports of one release are byte-identical. */
function sorted(table: Table): Table {
  const keys = table.primaryKey.map((name) => table.columns.findIndex((column) => column.name === name));
  table.rows.sort((a, b) => {
    for (const index of keys) {
      const order = compare(a[index], b[index]);
      if (order !== 0) return order;
    }
    return 0;
  });
  return table;
}

export function buildTables(): Table[] {
  const makeName = new Map(data.makes.map((make) => [make.make_id, make.make_name]));
  const rowKey = (m: (typeof data.models)[number]): [number, number, number] => [m[0], m[2], m[4]];

  // One row per (make, model id, vehicle type): the name and the span of years it is published in.
  const models = new Map<string, { makeId: number; modelId: number; typeId: number; name: string; years: number[] }>();
  for (const m of data.models) {
    const key = `${m[2]}|${m[4]}`;
    const model = models.get(key);
    if (model) model.years.push(m[0]);
    else models.set(key, { makeId: m[1], modelId: m[2], typeId: m[4], name: data.modelNames[m[3]], years: [m[0]] });
  }

  const reviewedMarkets: Cell[][] = [];
  for (let i = 0; i < data.reviewedMarkets.rows.length; i += 2) {
    const row = data.models[data.reviewedMarkets.rows[i]];
    for (const market of data.reviewedMarkets.sets[data.reviewedMarkets.rows[i + 1]]) reviewedMarkets.push([...rowKey(row), market]);
  }

  const scope = (record: { years?: number[]; markets?: string[]; marketBasis?: string; yearBasis?: string }): Cell[] => [
    jsonCell(record.years),
    jsonCell(record.markets),
    record.yearBasis ?? null,
    record.marketBasis ?? null,
  ];
  const scopeColumns = [
    json("years", "Model or catalog years the record is limited to; null means every year."),
    json("markets", "ISO 3166-1 alpha-2 markets the record is limited to; null means every market."),
    optional(text("year_basis", "Which year the source means: model-year, catalog-year, registration-year and so on.")),
    optional(text("market_basis", "`registers` when the markets are registers the dates were checked against, not sales evidence.")),
  ];

  const tables: Table[] = [
    {
      name: "sources",
      layer: "core",
      description: "Every dataset the catalog is built from, with its license. A row stays under the terms of its sources (DATA-LICENSE.md).",
      columns: [
        text("source_id"), text("source_name"), text("source_url"), text("license"), optional(text("license_url")), text("region"),
        text("description"), text("retrieved_at", "ISO date the snapshot was taken."), optional(text("year_basis")),
        int("year_from"), int("year_to"), json("markets", "Markets a row of this source proves presence in."),
      ],
      primaryKey: ["source_id"],
      rows: data.sources.map((s) => [
        s.source_id, s.source_name, s.source_url, s.license, s.license_url ?? null, s.region, s.description, s.retrieved_at,
        s.year_basis ?? null, s.year_from, s.year_to, jsonCell(s.markets),
      ]),
    },
    {
      name: "vehicle_types",
      layer: "core",
      description: "Passenger car, motorcycle, truck, bus and the other vehicle types.",
      columns: [int("vehicle_type_id"), text("vehicle_type_name")],
      primaryKey: ["vehicle_type_id"],
      rows: data.vehicleTypes.map((t) => [t.vehicle_type_id, t.vehicle_type_name]),
    },
    {
      name: "makes",
      layer: "core",
      description: "Makes as the sources spell them. Ids are stable across releases.",
      columns: [int("make_id"), text("make_name")],
      primaryKey: ["make_id"],
      rows: data.makes.map((m) => [m.make_id, m.make_name]),
    },
    {
      name: "models",
      layer: "core",
      description: "One row per model id and vehicle type, with the span of years it is published in. The table to search for autocomplete.",
      columns: [
        int("model_id"), int("vehicle_type_id"), int("make_id"), text("make_name"), text("model_name"),
        int("first_year"), int("last_year"), int("year_count", "How many years the model is published in."),
      ],
      primaryKey: ["model_id", "vehicle_type_id"],
      rows: [...models.values()].map((m) => [
        m.modelId, m.typeId, m.makeId, makeName.get(m.makeId)!, m.name, Math.min(...m.years), Math.max(...m.years), m.years.length,
      ]),
    },
    {
      name: "model_years",
      layer: "core",
      description: "The catalog: one row per year, model and vehicle type.",
      columns: [int("year"), int("model_id"), int("vehicle_type_id"), int("make_id")],
      primaryKey: ["year", "model_id", "vehicle_type_id"],
      rows: data.models.map((m) => [...rowKey(m), m[1]]),
    },
    {
      name: "model_year_sources",
      layer: "core",
      description: "Which sources publish each model year.",
      columns: [int("year"), int("model_id"), int("vehicle_type_id"), text("source_id")],
      primaryKey: ["year", "model_id", "vehicle_type_id", "source_id"],
      rows: data.models.flatMap((m) =>
        data.sources.filter((_, index) => (m[5] & 2 ** index) !== 0).map((source): Cell[] => [...rowKey(m), source.source_id]),
      ),
    },
    {
      name: "model_year_markets",
      layer: "markets",
      description: "Markets recorded per row by reviewed manufacturer sources. Other rows take their markets from `sources.markets`.",
      columns: [int("year"), int("model_id"), int("vehicle_type_id"), text("market")],
      primaryKey: ["year", "model_id", "vehicle_type_id", "market"],
      rows: reviewedMarkets,
    },
    {
      name: "market_reviewed_makes",
      layer: "markets",
      description: "Makes whose model-line linkage is reviewed, and for which years.",
      columns: [int("make_id"), int("year_from"), int("year_to"), text("reviewed_at")],
      primaryKey: ["make_id"],
      rows: marketData.reviewedMakes.map(([makeId, from, to, at]) => [makeId, from, to, at]),
    },
    {
      name: "market_line_names",
      layer: "markets",
      description: "Catalog names that are one model line (BMW `320i` is listed in a market through that market's `3 SERIES`).",
      columns: [int("make_id"), int("line", "Number of the line within the make."), text("model_name")],
      primaryKey: ["make_id", "line", "model_name"],
      rows: (() => {
        const perMake = new Map<number, number>();
        return marketData.lines.flatMap(([makeId, ...names]) => {
          const line = (perMake.get(makeId) ?? 0) + 1;
          perMake.set(makeId, line);
          return names.map((index): Cell[] => [makeId, line, data.modelNames[index]]);
        });
      })(),
    },
    {
      name: "market_offers",
      layer: "markets",
      description: "Reviewed offers for markets without a register: these names were sold in these markets in these years.",
      columns: [text("offer_id"), int("make_id"), int("year_from"), int("year_to"), json("markets"), json("model_names")],
      primaryKey: ["offer_id"],
      rows: marketData.offers.map(([id, makeId, from, to, markets, ...names]) => [
        id, makeId, from, to, jsonCell(markets.split(",")), jsonCell(names.map((index) => data.modelNames[index])),
      ]),
    },
    {
      name: "identities",
      layer: "identity",
      description: "Model lines, generations, derivatives, specifications and visual identities: which catalog rows are the same shape.",
      columns: [
        text("identity_id"), text("kind"), int("make_id"), int("vehicle_type_id"), text("name"), optional(text("parent_id")),
        optional(text("body_style")), optional(text("appearance_revision")), json("names"), json("codes"), json("specification"),
        json("exterior_differences"), ...scopeColumns, json("evidence_ids"),
      ],
      primaryKey: ["identity_id"],
      rows: graph.identities.map((i) => [
        i.id, i.kind, i.makeId, i.vehicleTypeId, i.name, i.parentId ?? null, i.bodyStyle ?? null, i.appearanceRevision ?? null,
        jsonCell(i.names), jsonCell(i.codes), jsonCell(i.specification), jsonCell(i.exteriorDifferences), ...scope(i), jsonCell(i.evidenceIds),
      ]),
    },
    {
      name: "identity_links",
      layer: "identity",
      description: "Which catalog rows an identity describes (or, with relation `offered-on`, is an option on).",
      columns: [text("identity_id"), int("year"), int("model_id"), int("vehicle_type_id"), int("make_id"), text("relation"), json("evidence_ids")],
      primaryKey: ["identity_id", "year", "model_id", "vehicle_type_id", "relation"],
      rows: graph.catalogLinks.map((l) => [l.identityId, l.year, l.modelId, l.vehicleTypeId, l.makeId, l.relation ?? "describes", jsonCell(l.evidenceIds)]),
    },
    {
      name: "identity_aliases",
      layer: "identity",
      description: "Other names an identity goes by: marketing names, regional names, translations, abbreviations.",
      columns: [int("alias", "Position in the release; not stable across releases."), text("text"), text("identity_id"), text("kind"), ...scopeColumns, json("evidence_ids")],
      primaryKey: ["alias"],
      rows: graph.aliases.map((a, index) => [index + 1, a.text, a.targetId, a.kind, ...scope(a), jsonCell(a.evidenceIds)]),
    },
    {
      name: "make_aliases",
      layer: "identity",
      description: "Reviewed brand names for a make.",
      columns: [int("alias", "Position in the release; not stable across releases."), text("text"), int("make_id"), ...scopeColumns, json("evidence_ids")],
      primaryKey: ["alias"],
      rows: (graph.makeAliases ?? []).map((a, index) => [index + 1, a.text, a.makeId, ...scope(a), jsonCell(a.evidenceIds)]),
    },
    {
      name: "visual_compatibility",
      layer: "identity",
      description: "Reviewed decisions that one visual identity may, or may not, stand in for another.",
      columns: [
        text("rule_id"), text("requested_identity_id"), text("asset_identity_id"), text("decision"), text("rationale"),
        text("reviewed_by"), text("reviewed_at"), text("revision"), ...scopeColumns, json("evidence_ids"),
      ],
      primaryKey: ["rule_id"],
      rows: graph.visualCompatibility.map((v) => [
        v.id, v.requestedVisualIdentityId, v.assetVisualIdentityId, v.decision, v.rationale, v.reviewedBy, v.reviewedAt, v.revision,
        ...scope(v), jsonCell(v.evidenceIds),
      ]),
    },
    {
      name: "evidence",
      layer: "identity",
      description: "The public source behind each identity, alias and link.",
      columns: [text("evidence_id"), text("source_id"), text("url"), text("retrieved_at"), text("note")],
      primaryKey: ["evidence_id"],
      rows: graph.evidence.map((e) => [e.id, e.sourceId, e.url, e.retrievedAt, e.note]),
    },
  ];
  return tables.map(sorted);
}

// ---------------------------------------------------------------------------
// Writers
// ---------------------------------------------------------------------------

export function toCsv(table: Table): string {
  const cell = (value: Cell) => (value === null ? "" : /[",\n\r]/.test(String(value)) ? `"${String(value).replace(/"/g, '""')}"` : String(value));
  return [table.columns.map((column) => column.name), ...table.rows].map((row) => row.map(cell).join(",")).join("\n") + "\n";
}

const SQL_TYPE: Record<"sqlite" | "postgres", Record<ColumnType, string>> = {
  sqlite: { integer: "INTEGER", text: "TEXT", json: "TEXT" },
  // bigint: generated make and model ids pass 2^31.
  postgres: { integer: "bigint", text: "text", json: "jsonb" },
};

function createTable(table: Table, dialect: "sqlite" | "postgres", qualified: string): string {
  const columns = table.columns.map((column) => `  "${column.name}" ${SQL_TYPE[dialect][column.type]}${column.nullable ? "" : " NOT NULL"}`);
  columns.push(`  PRIMARY KEY (${table.primaryKey.map((name) => `"${name}"`).join(", ")})`);
  return `CREATE TABLE ${qualified} (\n${columns.join(",\n")}\n)${dialect === "sqlite" ? " WITHOUT ROWID" : ""};`;
}

/** Lookups a reader of each table will want; the primary key covers the rest. */
const INDEXES: Record<string, string[][]> = {
  models: [["make_id"], ["make_name", "model_name"]],
  model_years: [["model_id", "vehicle_type_id"], ["make_id", "year"]],
  model_year_sources: [["source_id"]],
  identities: [["make_id"], ["parent_id"]],
  identity_links: [["year", "model_id", "vehicle_type_id"]],
  identity_aliases: [["identity_id"]],
};

function createIndexes(table: Table, qualified: string): string[] {
  return (INDEXES[table.name] ?? []).map(
    (columns) => `CREATE INDEX "${table.name}_${columns.join("_")}" ON ${qualified} (${columns.map((name) => `"${name}"`).join(", ")});`,
  );
}

export function toPostgres(tables: Table[], version: string): string {
  const copyCell = (value: Cell) =>
    value === null ? "\\N" : String(value).replace(/\\/g, "\\\\").replace(/\t/g, "\\t").replace(/\n/g, "\\n").replace(/\r/g, "\\r");
  const out = [
    `-- @meterapp/vehicle-db ${version}. Load or reload with: psql "$DATABASE_URL" -f vehicle-db.postgres.sql`,
    "-- Everything lives in the schema vehicle_db, which this file drops and rebuilds in one transaction.",
    "-- Data terms: DATA-LICENSE.md in https://github.com/MeterApp/vehicle-db (each row keeps its sources' terms).",
    "BEGIN;",
    "DROP SCHEMA IF EXISTS vehicle_db CASCADE;",
    "CREATE SCHEMA vehicle_db;",
    `COMMENT ON SCHEMA vehicle_db IS '@meterapp/vehicle-db ${version}';`,
  ];
  for (const table of tables) {
    const qualified = `vehicle_db."${table.name}"`;
    out.push("", createTable(table, "postgres", qualified), `COMMENT ON TABLE ${qualified} IS '${table.description.replace(/'/g, "''")}';`);
    out.push(`COPY ${qualified} (${table.columns.map((column) => `"${column.name}"`).join(", ")}) FROM stdin;`);
    for (const row of table.rows) out.push(row.map(copyCell).join("\t"));
    out.push("\\.", ...createIndexes(table, qualified));
  }
  out.push(
    "",
    "-- Autocomplete: a trigram index over \"make model\" answers prefix and typo-tolerant searches, for example",
    "--   SELECT make_name, model_name FROM vehicle_db.models WHERE (make_name || ' ' || model_name) ILIKE '%civ%' ORDER BY year_count DESC LIMIT 10;",
    "-- It needs the pg_trgm extension, so it is left for you to run:",
    "--   CREATE EXTENSION IF NOT EXISTS pg_trgm;",
    "--   CREATE INDEX models_search ON vehicle_db.models USING gin ((make_name || ' ' || model_name) gin_trgm_ops);",
    "COMMIT;",
    "",
  );
  return out.join("\n");
}

/** Node's built-in SQLite (22.13 and later), or null where this Node has none. */
function loadSqlite(): typeof import("node:sqlite") | null {
  try {
    return createRequire(__filename)("node:sqlite");
  } catch {
    return null;
  }
}

/** Writes the SQLite file; false where this Node cannot (the release workflow's Node can). */
export function writeSqlite(tables: Table[], file: string, version: string): boolean {
  const sqlite = loadSqlite();
  if (!sqlite) return false;
  fs.rmSync(file, { force: true });
  const db = new sqlite.DatabaseSync(file);
  db.exec("PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF; BEGIN;");
  db.exec("CREATE TABLE release (name TEXT NOT NULL, version TEXT NOT NULL);");
  db.prepare("INSERT INTO release VALUES (?, ?)").run("@meterapp/vehicle-db", version);
  for (const table of tables) {
    db.exec(createTable(table, "sqlite", `"${table.name}"`));
    const insert = db.prepare(`INSERT INTO "${table.name}" VALUES (${table.columns.map(() => "?").join(", ")})`);
    for (const row of table.rows) insert.run(...row);
    for (const statement of createIndexes(table, `"${table.name}"`)) db.exec(statement);
  }
  // Autocomplete: prefix search over "make model". The rowid packs the models key, so a hit joins back without a scan.
  db.exec(`
    CREATE VIRTUAL TABLE models_search USING fts5(make_name, model_name, prefix = '1 2 3 4', tokenize = "unicode61 remove_diacritics 2");
    INSERT INTO models_search (rowid, make_name, model_name) SELECT model_id * 100000 + vehicle_type_id, make_name, model_name FROM models;
    COMMIT;
    VACUUM;
  `);
  db.close();
  return true;
}

export interface DataPackage {
  name: string;
  version: string;
  homepage: string;
  licenses: { name: string; path: string; title: string }[];
  layers: Record<Table["layer"], string>;
  resources: {
    name: string; layer: string; description: string; path: string; rows: number; sha256: string;
    schema: { fields: { name: string; type: string; description?: string; constraints?: { required: boolean } }[]; primaryKey: string[] };
  }[];
  files: { path: string; sha256: string; bytes: number }[];
}

const sha256 = (content: string | Buffer) => createHash("sha256").update(content).digest("hex");

export function writeExports(outDir: string, version: string): DataPackage {
  const tables = buildTables();
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(outDir, "csv"), { recursive: true });

  const resources: DataPackage["resources"] = tables.map((table) => {
    const csv = toCsv(table);
    fs.writeFileSync(path.join(outDir, "csv", `${table.name}.csv`), csv);
    return {
      name: table.name,
      layer: table.layer,
      description: table.description,
      path: `csv/${table.name}.csv`,
      rows: table.rows.length,
      sha256: sha256(csv),
      schema: {
        fields: table.columns.map((column) => ({
          name: column.name,
          type: column.type === "json" ? "string" : column.type === "text" ? "string" : "integer",
          ...(column.type === "json" ? { description: `JSON. ${column.description ?? ""}`.trim() } : column.description ? { description: column.description } : {}),
          ...(column.nullable ? {} : { constraints: { required: true } }),
        })),
        primaryKey: table.primaryKey,
      },
    };
  });

  fs.writeFileSync(path.join(outDir, "vehicle-db.postgres.sql"), toPostgres(tables, version));
  const files = ["vehicle-db.postgres.sql"];
  if (writeSqlite(tables, path.join(outDir, "vehicle-db.sqlite"), version)) files.push("vehicle-db.sqlite");

  const manifest: DataPackage = {
    name: "vehicle-db",
    version,
    homepage: "https://github.com/MeterApp/vehicle-db",
    licenses: [
      { name: "see-DATA-LICENSE", path: "https://github.com/MeterApp/vehicle-db/blob/main/DATA-LICENSE.md", title: "Each row keeps the terms of its sources; the compilation's terms are in DATA-LICENSE.md" },
    ],
    layers: {
      core: "What exists: sources, vehicle types, makes, models and model years.",
      markets: "Where a row or a model line is known to be offered.",
      identity: "Generations, facelifts, bodies, aliases and the evidence for them.",
    },
    resources,
    files: files.map((file) => {
      const content = fs.readFileSync(path.join(outDir, file));
      return { path: file, sha256: sha256(content), bytes: content.length };
    }),
  };
  fs.writeFileSync(path.join(outDir, "datapackage.json"), JSON.stringify(manifest, null, 2) + "\n");
  return manifest;
}

if (require.main === module) {
  const outIndex = process.argv.indexOf("--out");
  const outDir = outIndex === -1 ? "exports" : process.argv[outIndex + 1];
  const { version } = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "package.json"), "utf8")) as { version: string };
  const manifest = writeExports(outDir, version);
  for (const resource of manifest.resources) console.log(`${resource.layer.padEnd(9)} ${resource.name.padEnd(24)} ${String(resource.rows).padStart(8)} rows`);
  for (const file of manifest.files) console.log(`${file.path}  ${(file.bytes / 1e6).toFixed(1)} MB`);
  if (!manifest.files.some((file) => file.path.endsWith(".sqlite"))) console.log("No SQLite file: this Node has no node:sqlite (22.13 or later has).");
}
