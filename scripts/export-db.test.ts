import fs from "fs";
import os from "os";
import path from "path";
import { createRequire } from "module";
import { afterAll, describe, expect, it } from "vitest";
import data from "../src/data";
import graph from "../src/identity-data";
import { getAvailableYears, getModels } from "../src/index";
import { buildTables, toCsv, toPostgres, writeExports, type Table } from "./export-db";

const tables = buildTables();
const table = (name: string): Table => tables.find((candidate) => candidate.name === name)!;
const column = (name: string, columnName: string) => table(name).columns.findIndex((candidate) => candidate.name === columnName);

describe("database export tables", () => {
  it("holds every catalog row once, under the key the package answers by", () => {
    const rows = table("model_years").rows;
    expect(rows.length).toBe(data.models.length);
    let fromPackage = 0;
    for (const year of getAvailableYears()) fromPackage += getModels({ year }).length;
    expect(rows.length).toBe(fromPackage);
  });

  // Plain loops and one assertion per check: an expect() per cell of half a million rows takes CI past its timeout.
  it("gives every table a primary key no two rows share and no required cell empty", () => {
    const problems: string[] = [];
    for (const { name, columns, primaryKey, rows } of tables) {
      const keyIndexes = primaryKey.map((key) => columns.findIndex((candidate) => candidate.name === key));
      if (keyIndexes.includes(-1)) problems.push(`${name}: a primary key column is not a column`);
      const keys = new Set<string>();
      for (const row of rows) {
        keys.add(keyIndexes.map((index) => row[index]).join("|"));
        if (row.length !== columns.length) problems.push(`${name}: a row has ${row.length} cells for ${columns.length} columns`);
        for (let index = 0; index < columns.length; index++) {
          if (row[index] === null && !columns[index].nullable) problems.push(`${name}.${columns[index].name} is empty in ${JSON.stringify(row)}`);
        }
      }
      if (keys.size !== rows.length) problems.push(`${name}: ${rows.length - keys.size} rows repeat a primary key`);
    }
    expect(problems).toEqual([]);
  });

  it("names a model year in every table that points at one", () => {
    const modelYears = new Set(table("model_years").rows.map((row) => `${row[0]}|${row[1]}|${row[2]}`));
    for (const name of ["model_year_sources", "model_year_markets"]) {
      expect(table(name).rows.filter((row) => !modelYears.has(`${row[0]}|${row[1]}|${row[2]}`)), name).toEqual([]);
    }
    const models = new Set(table("models").rows.map((row) => `${row[0]}|${row[1]}`));
    expect(table("model_years").rows.filter((row) => !models.has(`${row[1]}|${row[2]}`))).toEqual([]);
    const yearCount = table("models").rows.reduce((sum, row) => sum + (row[column("models", "year_count")] as number), 0);
    expect(yearCount).toBe(data.models.length);
  });

  it("carries the identity graph whole", () => {
    expect(table("identities").rows.length).toBe(graph.identities.length);
    expect(table("identity_links").rows.length).toBe(graph.catalogLinks.length);
    expect(table("evidence").rows.length).toBe(graph.evidence.length);
    const identities = new Set(table("identities").rows.map((row) => row[0]));
    for (const row of table("identity_links").rows) expect(identities.has(row[0])).toBe(true);
  });

  it("keeps each vehicle type below the multiplier the SQLite search index packs it with", () => {
    for (const type of data.vehicleTypes) expect(type.vehicle_type_id).toBeLessThan(100_000);
    for (const row of table("models").rows) expect(Number.isSafeInteger((row[0] as number) * 100_000 + (row[1] as number))).toBe(true);
  });
});

describe("database export files", () => {
  const sample: Table = {
    name: "sample",
    layer: "core",
    description: "It's a sample",
    columns: [{ name: "id", type: "integer" }, { name: "label", type: "text", nullable: true }, { name: "tags", type: "json", nullable: true }],
    primaryKey: ["id"],
    rows: [[1, 'say "hi", twice\nplease', '["a"]'], [2, null, null], [3, "tab\there \\ back", null]],
  };

  it("quotes CSV cells that hold a comma, a quote or a line break, and leaves an empty cell for null", () => {
    expect(toCsv(sample)).toBe('id,label,tags\n1,"say ""hi"", twice\nplease","[""a""]"\n2,,\n3,tab\there \\ back,\n');
  });

  it("writes Postgres COPY rows with escaped tabs, line breaks and backslashes, and 64-bit ids", () => {
    const sql = toPostgres([sample], "1.2.3");
    expect(sql).toContain('CREATE TABLE vehicle_db."sample" (\n  "id" bigint NOT NULL,\n  "label" text,\n  "tags" jsonb,\n  PRIMARY KEY ("id")\n);');
    expect(sql).toContain('1\tsay "hi", twice\\nplease\t["a"]\n2\t\\N\t\\N\n3\ttab\\there \\\\ back\t\\N\n\\.');
    expect(sql).toContain("IS 'It''s a sample';");
    expect(sql.trimEnd().endsWith("COMMIT;")).toBe(true);
    // Generated make and model ids pass 2^31, which a Postgres integer cannot hold.
    expect(Math.max(...data.makes.map((make) => make.make_id))).toBeGreaterThan(2 ** 31);
  });

  const out = fs.mkdtempSync(path.join(os.tmpdir(), "vehicle-db-export-"));
  afterAll(() => fs.rmSync(out, { recursive: true, force: true }));

  it("writes every table, a manifest that counts them, and a SQLite file where this Node can", () => {
    const manifest = writeExports(out, "9.9.9");
    expect(manifest.resources.map((resource) => resource.name)).toEqual(tables.map((candidate) => candidate.name));
    for (const resource of manifest.resources) {
      const lines = fs.readFileSync(path.join(out, resource.path), "utf8").split("\n").length - 2;
      // A cell may hold a line break, so the file has at least one line per row.
      expect(lines).toBeGreaterThanOrEqual(resource.rows);
    }
    expect(JSON.parse(fs.readFileSync(path.join(out, "datapackage.json"), "utf8")).version).toBe("9.9.9");
    expect(fs.existsSync(path.join(out, "vehicle-db.postgres.sql"))).toBe(true);

    let sqlite: typeof import("node:sqlite") | null = null;
    try {
      sqlite = createRequire(__filename)("node:sqlite");
    } catch {
      // Node 20 has no node:sqlite; the release workflow's Node does.
    }
    expect(manifest.files.some((file) => file.path === "vehicle-db.sqlite")).toBe(sqlite !== null);
    if (!sqlite) return;
    const db = new sqlite.DatabaseSync(path.join(out, "vehicle-db.sqlite"), { readOnly: true });
    expect(db.prepare("SELECT count(*) AS n FROM model_years").get()).toEqual({ n: data.models.length });
    expect(db.prepare("SELECT version FROM release").get()).toEqual({ version: "9.9.9" });
    const hits = db
      .prepare(
        `SELECT m.make_name AS make, m.model_name AS model FROM models_search s
         JOIN models m ON m.model_id = s.rowid / 100000 AND m.vehicle_type_id = s.rowid % 100000
         WHERE models_search MATCH ? ORDER BY m.year_count DESC LIMIT 3`,
      )
      .all("honda civ*") as { make: string; model: string }[];
    // Ranked by year count: Civic and Civic Sedan (U.S. sedan 1981-2027) trade the lead as
    // reviewed years are added, so the prefix search is checked for the family, not one rank.
    expect(hits.every((hit) => hit.make === "HONDA" && hit.model.startsWith("Civic"))).toBe(true);
    expect(hits.map((hit) => hit.model)).toContain("Civic");
    db.close();
  }, 120_000);
});
