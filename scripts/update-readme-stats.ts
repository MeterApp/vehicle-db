/**
 * Syncs the live snapshot counts in README.md from the compiled catalog.
 *
 *   pnpm run readme:sync          # update README.md in place
 *   pnpm run readme:sync --check  # exit 1 if README.md stats are out of date
 */
import fs from "node:fs";
import path from "node:path";
import { getAvailableYears, getDataSources, getMakes, getModels, getVehicleTypes } from "../src/index";
import { catalogSlug } from "../src/normalize";

export interface ReadmeStats {
  years: string;
  sources: number;
  vehicleTypes: number;
  makes: number;
  models: number;
  modelYears: number;
  makeRecords: number;
  modelRecords: number;
  modelYearRecords: number;
}

const fmt = (n: number) => n.toLocaleString("en-US");

export function computeReadmeStats(): ReadmeStats {
  const makes = new Set<string>();
  const models = new Set<string>();
  const modelYears = new Set<string>();
  const years = getAvailableYears();
  for (const year of years) {
    for (const row of getModels({ year })) {
      const make = catalogSlug(row.makeName);
      const model = catalogSlug(row.modelName);
      if (!make || !model) continue;
      makes.add(make);
      models.add(`${make}/${model}`);
      modelYears.add(`${make}/${model}/${year}`);
    }
  }
  const records = getModels();
  return {
    years: `${Math.min(...years)}–${Math.max(...years)}`,
    sources: getDataSources().length,
    vehicleTypes: getVehicleTypes().length,
    makes: makes.size,
    models: models.size,
    modelYears: modelYears.size,
    makeRecords: getMakes().length,
    modelRecords: new Set(records.map((m) => m.modelId)).size,
    modelYearRecords: records.length,
  };
}

export function applyReadmeStats(readme: string, stats: ReadmeStats): string {
  let out = readme;
  out = out.replace(
    /The current snapshot spans \*\*[^*]+\*\* and includes \*\*[^*]+ makes\*\* and \*\*[^*]+ models\*\* in \*\*[^*]+ model years\*\*, from \*\*[^*]+ data sources\*\*\./,
    `The current snapshot spans **${stats.years}** and includes **${fmt(stats.makes)} makes** and **${fmt(stats.models)} models** in **${fmt(stats.modelYears)} model years**, from **${stats.sources} data sources**.`,
  );
  out = out.replace(
    /\([0-9,]+ makes from `getMakes\(\)`\)/,
    `(${fmt(stats.makeRecords)} makes from \`getMakes()\`)`,
  );
  const rows: Record<string, string | number> = {
    Years: stats.years,
    Sources: stats.sources,
    "Vehicle types": stats.vehicleTypes,
    Makes: fmt(stats.makes),
    Models: fmt(stats.models),
    "Model years": fmt(stats.modelYears),
    "Make records (`getMakes()`)": fmt(stats.makeRecords),
    "Model records (distinct `modelId`)": fmt(stats.modelRecords),
    "Model-year records (`getModels()`)": fmt(stats.modelYearRecords),
  };
  for (const [label, value] of Object.entries(rows)) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(`^\\| ${escaped} \\| [^|]+ \\|$`, "m"), `| ${label} | ${value} |`);
  }
  return out;
}

if (require.main === module) {
  const check = process.argv.includes("--check");
  const readmePath = path.join(__dirname, "..", "README.md");
  const current = fs.readFileSync(readmePath, "utf8");
  const stats = computeReadmeStats();
  const next = applyReadmeStats(current, stats);
  if (current === next) {
    console.log("README.md snapshot stats are up to date.");
  } else if (check) {
    console.error("README.md snapshot stats are stale. Run: pnpm run readme:sync");
    process.exitCode = 1;
  } else {
    fs.writeFileSync(readmePath, next);
    console.log("Updated README.md snapshot stats.");
  }
}
