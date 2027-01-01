/**
 * One-command authoring & auditing CLI for `@meterapp/vehicle-db`.
 *
 *   pnpm run vehicle check --make <make> --model <model>
 *   pnpm run vehicle add --make <make> --model <model> --years 2005-2008 --type 2 --market US \
 *     --url https://... --note "..." [--basis model-year|catalog-year] [--forbid "Base"] [--dry-run]
 *   pnpm run vehicle query "<SQL>"    # runs SQL against build/catalog.sqlite (auto-built on demand)
 */
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { getMakes, getModels } from "../src/index";
import { pickerNameKey } from "../src/normalize";
import { compareStrings, normalizeName, stableSourceId } from "./catalog-types";
import { holes } from "./year-coverage";
import {
  compressYears,
  expandYears,
  formatReviewedMakeFile,
  makeFileSlug,
  REVIEWED_DIR,
  type ReviewedMakeEntry,
  type ReviewedMakeFile,
} from "./reviewed-store";

const ROOT = path.join(__dirname, "..");
const SQLITE_PATH = path.join(ROOT, "build", "catalog.sqlite");

/** Parses a compact year specification like `"2005-2008,2010,2012-2013"` into sorted unique years. */
export function parseYearSpec(spec: string): number[] {
  const years = new Set<number>();
  for (const part of spec.split(",").map((s) => s.trim()).filter(Boolean)) {
    const range = /^(\d{4})-(\d{4})$/.exec(part);
    if (range) {
      const from = Number(range[1]);
      const to = Number(range[2]);
      if (from > to) throw new Error(`Invalid year range "${part}": start > end`);
      for (let y = from; y <= to; y++) years.add(y);
      continue;
    }
    const single = /^(\d{4})$/.exec(part);
    if (!single) throw new Error(`Invalid year token "${part}" (use YYYY or YYYY-YYYY)`);
    years.add(Number(single[1]));
  }
  if (years.size === 0) throw new Error("At least one year is required");
  return [...years].sort((a, b) => a - b);
}

/** Merges a new reviewed vehicle run into a per-make shard file object (deduplicating evidence and compressing years). */
export function mergeReviewedEntry(
  existing: ReviewedMakeFile | undefined,
  input: {
    make: string;
    makeId: number;
    model: string;
    vehicleTypeId: number;
    market: string;
    yearBasis: "model-year" | "catalog-year";
    years: number[];
    url: string;
    note: string;
    forbidSubstitutions?: string[];
  },
): ReviewedMakeFile {
  const file: ReviewedMakeFile = existing
    ? {
        make: existing.make,
        makeId: existing.makeId,
        evidence: existing.evidence.map((e) => ({ ...e })),
        entries: existing.entries.map((e) => ({ ...e, years: [...e.years] })),
      }
    : {
        make: input.make,
        makeId: input.makeId,
        evidence: [],
        entries: [],
      };

  let evIdx = file.evidence.findIndex((e) => e.url === input.url && e.note === input.note);
  if (evIdx < 0) {
    evIdx = file.evidence.length;
    file.evidence.push({ url: input.url, note: input.note });
  }

  const sameKey = (e: ReviewedMakeEntry) =>
    e.model === input.model &&
    e.vehicleTypeId === input.vehicleTypeId &&
    e.market === input.market &&
    (e.yearBasis ?? "model-year") === input.yearBasis &&
    (e.makeId ?? file.makeId) === input.makeId &&
    (e.make ?? file.make) === input.make &&
    e.evidence === evIdx;

  const target = file.entries.find(sameKey);
  if (target) {
    target.years = compressYears([...expandYears(target.years), ...input.years]);
    if (input.forbidSubstitutions?.length) {
      target.forbidSubstitutions = [...new Set([...(target.forbidSubstitutions ?? []), ...input.forbidSubstitutions])].sort(compareStrings);
    }
  } else {
    const entry: ReviewedMakeEntry = {
      model: input.model,
      vehicleTypeId: input.vehicleTypeId,
      market: input.market,
      ...(input.yearBasis !== "model-year" ? { yearBasis: input.yearBasis } : {}),
      years: compressYears(input.years),
      evidence: evIdx,
      ...(input.makeId !== file.makeId ? { makeId: input.makeId } : {}),
      ...(input.make !== file.make ? { make: input.make } : {}),
      ...(input.forbidSubstitutions?.length ? { forbidSubstitutions: [...new Set(input.forbidSubstitutions)].sort(compareStrings) } : {}),
    };
    file.entries.push(entry);
  }

  file.entries.sort(
    (a, b) =>
      compareStrings(a.model, b.model) ||
      a.vehicleTypeId - b.vehicleTypeId ||
      compareStrings(a.market, b.market) ||
      compareStrings(a.yearBasis ?? "", b.yearBasis ?? "") ||
      (typeof a.years[0] === "number" ? a.years[0] : a.years[0]![0]) -
        (typeof b.years[0] === "number" ? b.years[0] : b.years[0]![0]) ||
      a.evidence - b.evidence,
  );
  return file;
}

function resolveMake(makeQuery: string): { makeId: number; makeName: string } | undefined {
  const norm = normalizeName(makeQuery);
  const all = getMakes();
  return all.find((m) => normalizeName(m.makeName) === norm) ?? all.find((m) => pickerNameKey(m.makeName) === pickerNameKey(makeQuery));
}

function checkCommand(argv: string[]): void {
  const { values } = parseArgs({ args: argv, options: { make: { type: "string" }, model: { type: "string" } } });
  if (!values.make || !values.model) throw new Error("Usage: vehicle check --make <make> --model <model>");
  const mk = resolveMake(values.make);
  if (!mk) {
    console.log(JSON.stringify({ foundMake: false, make: values.make, model: values.model }, null, 2));
    return;
  }
  const exactNorm = normalizeName(values.model);
  const fuzzyKey = pickerNameKey(values.model);
  const allRows = getModels({ makeId: mk.makeId });
  const exactYears = new Set<number>();
  const nearMatches = new Map<string, Set<number>>();
  const modelIds = new Set<number>();
  const sources = new Set<string>();

  for (const row of allRows) {
    if (normalizeName(row.modelName) === exactNorm) {
      modelIds.add(row.modelId);
      for (const s of row.sourceIds) sources.add(s);
    } else if (pickerNameKey(row.modelName) === fuzzyKey) {
      if (!nearMatches.has(row.modelName)) nearMatches.set(row.modelName, new Set());
    }
  }
  // Collect years per exact match & near-spelling match.
  const compact = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "compact.json"), "utf8")) as {
    modelNames: string[];
    models: [number, number, number, number, number, number][];
  };
  for (const r of compact.models) {
    if (r[1] !== mk.makeId) continue;
    const name = compact.modelNames[r[3]]!;
    if (normalizeName(name) === exactNorm) exactYears.add(r[0]);
    else if (pickerNameKey(name) === fuzzyKey) {
      let set = nearMatches.get(name);
      if (!set) nearMatches.set(name, (set = new Set()));
      set.add(r[0]);
    }
  }
  const carried = [...exactYears].sort((a, b) => a - b);
  console.log(
    JSON.stringify(
      {
        make: mk,
        model: values.model,
        carriedYears: compressYears(carried),
        holes: holes(carried),
        modelIds: [...modelIds],
        sources: [...sources].sort(),
        nearDuplicateSpellings: [...nearMatches.entries()].map(([name, yrs]) => ({
          modelName: name,
          years: compressYears([...yrs]),
        })),
      },
      null,
      2,
    ),
  );
}

function addCommand(argv: string[]): void {
  const { values } = parseArgs({
    args: argv,
    options: {
      make: { type: "string" },
      "make-id": { type: "string" },
      model: { type: "string" },
      years: { type: "string" },
      type: { type: "string" },
      market: { type: "string" },
      basis: { type: "string", default: "model-year" },
      url: { type: "string" },
      note: { type: "string" },
      forbid: { type: "string" },
      "dry-run": { type: "boolean", default: false },
    },
  });
  if (!values.make || !values.model || !values.years || !values.type || !values.market || !values.url || !values.note) {
    throw new Error(
      'Usage: vehicle add --make <make> --model <model> --years <YYYY-YYYY> --type <id> --market <XX> --url <https://...> --note "..." [--basis model-year|catalog-year] [--forbid "Base"] [--dry-run]',
    );
  }
  if (!/^https:\/\//.test(values.url)) throw new Error("--url must start with https://");
  const market = values.market.toUpperCase();
  if (!/^[A-Z]{2}$/.test(market)) throw new Error(`Invalid ISO 3166-1 alpha-2 market: ${values.market}`);
  const vehicleTypeId = Number(values.type);
  if (![1, 2, 3, 5, 7, 10001, 10002].includes(vehicleTypeId)) throw new Error(`Invalid --type ${values.type}`);
  if (values.basis !== "model-year" && values.basis !== "catalog-year") throw new Error("--basis must be model-year or catalog-year");

  const resolved = resolveMake(values.make);
  const makeName = resolved?.makeName ?? normalizeName(values.make);
  const makeId = values["make-id"]
    ? Number(values["make-id"])
    : resolved?.makeId ?? stableSourceId(`manufacturer-reviewed:make:${makeName}`);
  if (!Number.isSafeInteger(makeId) || makeId <= 0) throw new Error(`Invalid --make-id ${values["make-id"]}`);

  const years = parseYearSpec(values.years);
  const forbidSubstitutions = values.forbid
    ? values.forbid.split(",").map((s) => s.trim()).filter(Boolean)
    : undefined;

  const slug = makeFileSlug(makeName);
  const shardPath = path.join(REVIEWED_DIR, `${slug}.json`);
  const existing = fs.existsSync(shardPath)
    ? (JSON.parse(fs.readFileSync(shardPath, "utf8")) as ReviewedMakeFile)
    : undefined;

  const updated = mergeReviewedEntry(existing, {
    make: makeName,
    makeId,
    model: values.model.trim(),
    vehicleTypeId,
    market,
    yearBasis: values.basis,
    years,
    url: values.url,
    note: values.note.trim(),
    forbidSubstitutions,
  });

  if (values["dry-run"]) {
    console.log(JSON.stringify({ shardPath: path.relative(ROOT, shardPath), makeName, makeId, yearsAdded: years, holes: holes(years) }, null, 2));
    return;
  }

  fs.mkdirSync(REVIEWED_DIR, { recursive: true });
  fs.writeFileSync(shardPath, formatReviewedMakeFile(updated));
  console.log(`Updated ${path.relative(ROOT, shardPath)} (+${years.length} year(s) for ${makeName} ${values.model.trim()}).`);
  console.log("Next: pnpm run build:data && pnpm run replay && pnpm test");
}

function queryCommand(argv: string[]): void {
  const sql = argv.join(" ").trim();
  if (!sql) throw new Error('Usage: vehicle query "<SQL>"');
  // Rebuilt whenever the compiled catalog is newer, so a query never answers from an old build.
  const compiled = ["data/compact.json", "data/runtime/identity.json", "data/runtime/markets.json"].map((file) => path.join(ROOT, file));
  if (!compiled.every((file) => fs.existsSync(file))) throw new Error('Run "pnpm run build:data" first.');
  const newest = Math.max(...compiled.map((file) => fs.statSync(file).mtimeMs));
  if (!fs.existsSync(SQLITE_PATH) || fs.statSync(SQLITE_PATH).mtimeMs < newest) {
    fs.mkdirSync(path.dirname(SQLITE_PATH), { recursive: true });
    execFileSync(process.execPath, ["--import", "tsx", path.join(ROOT, "scripts", "export-db.ts"), "--out", path.join(ROOT, "build")], {
      cwd: ROOT,
      stdio: ["ignore", "ignore", "inherit"],
    });
    fs.renameSync(path.join(ROOT, "build", "vehicle-db.sqlite"), SQLITE_PATH);
  }
  const req = createRequire(__filename);
  const { DatabaseSync } = req("node:sqlite") as {
    DatabaseSync: new (path: string, opts?: { readOnly?: boolean }) => {
      prepare(sql: string): { all(): Record<string, unknown>[] };
      close(): void;
    };
  };
  const db = new DatabaseSync(SQLITE_PATH, { readOnly: true });
  try {
    console.log(JSON.stringify(db.prepare(sql).all(), null, 2));
  } finally {
    db.close();
  }
}

if (require.main === module) {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === "check") checkCommand(rest);
  else if (cmd === "add") addCommand(rest);
  else if (cmd === "query") queryCommand(rest);
  else throw new Error("Usage: vehicle-cli.ts check | add | query");
}
