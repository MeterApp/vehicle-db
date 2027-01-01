#!/usr/bin/env node
// Install the published shape outside the checkout: no workspace/source aliases.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const work = mkdtempSync(join(tmpdir(), "vehicle-db-consumer-"));
const run = (command, args, cwd = work) => execFileSync(command, args, { cwd, encoding: "utf8", timeout: 120_000, stdio: ["ignore", "pipe", "pipe"] });
try {
  const packed = JSON.parse(run("npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", work], root));
  const [info] = Object.values(packed);
  writeFileSync(join(work, "package.json"), JSON.stringify({ private: true, type: "module" }));
  run("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund", join(work, info.filename)]);
  writeFileSync(join(work, "consumer.mjs"), `
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { getMakes, getModels } from "@meterapp/vehicle-db";
import { getPickerYears, getPickerMakes, getPickerModels } from "@meterapp/vehicle-db/picker";
import { getModelLabelEvidence } from "@meterapp/vehicle-db/labels";
import { searchVehicles } from "@meterapp/vehicle-db/search";
import { resolveVehicle, getVisualCompatibilityRules } from "@meterapp/vehicle-db/resolve";
import { normalizeIdentityText, evaluateVisualCompatibility } from "@meterapp/vehicle-db/identity";
import { getAppearancePackages } from "@meterapp/vehicle-db/packages";
import { getRowMarkets, isOfferedIn, getMarketCoverage } from "@meterapp/vehicle-db/markets";
import { getVehicleProfile } from "@meterapp/vehicle-db/profile";
const require = createRequire(import.meta.url);
for (const subpath of ["", "/picker", "/search", "/resolve", "/identity", "/packages", "/markets", "/labels", "/profile", "/package.json"]) assert.ok(Object.keys(require("@meterapp/vehicle-db" + subpath)).length);
assert.equal(require("@meterapp/vehicle-db/package.json").version, ${JSON.stringify(manifest.version)});
globalThis.fetch = () => { throw new Error("Offline catalog must never use the network"); };
const toyota = getMakes({ year: 2024 }).find(make => make.makeName.toLowerCase() === "toyota");
assert.ok(toyota);
assert.ok(getModels({ year: 2024, makeId: toyota.makeId }).some(model => model.modelName.toLowerCase() === "camry"));
assert.deepEqual(getModelLabelEvidence({ makeId: 505, modelId: 2093, year: 2024, vehicleTypeId: 3 }), [{ sourceId: "nhtsa-vpic", kind: "incomplete-vehicle" }]);
assert.ok(searchVehicles("2024 Toyota Camry").length);
assert.ok(getPickerYears().includes(2024));
const fiat = getPickerMakes({ year: 2022, country: "BR" }).find(make => make.makeName === "FIAT");
assert.equal(fiat.availability, "country");
assert.ok(getPickerModels({ year: 2022, makeId: fiat.makeId, country: "BR" }).some(model => /^argo$/i.test(model.modelName)));
assert.equal(resolveVehicle("2024 Toyota Camry").status, "MATCHED");
// The market of a reviewed row ships in the bundle; a register row has none.
assert.equal(resolveVehicle("2012 Nissan Navara D40", { market: "AU" }).status, "MATCHED");
assert.equal(resolveVehicle("2012 Nissan Navara D40", { market: "US" }).status, "SCOPE_UNVERIFIED");
assert.equal(resolveVehicle("2019 Ford Ranger", { market: "AU", yearBasis: "catalog-year", depth: "visual" }).selection?.identityId, "ford:ranger:px:facelift-2015");
assert.equal(normalizeIdentityText(" Toyota  Camry "), "toyota camry");
// The bundled appearance rules are readable: a badge twin is allowed in its scope, a look-alike denied, anything else unknown.
const rules = getVisualCompatibilityRules();
const twin = ["opel:corsa:2019:facelift-2023", "vauxhall:corsa:2019:facelift-2023"];
assert.equal(evaluateVisualCompatibility(rules, twin[0], twin[1], { year: 2024, market: "DE", yearBasis: "catalog-year" }), "allow");
assert.equal(evaluateVisualCompatibility(rules, twin[0], twin[1], { year: 2023, market: "DE", yearBasis: "catalog-year" }), "unknown");
assert.equal(evaluateVisualCompatibility(rules, "toyota:bz4x:first:original", "subaru:solterra:first:original", { year: 2024, market: "US", yearBasis: "catalog-year" }), "deny");
assert.ok(rules.every(rule => rule.rationale && rule.evidenceIds.length));
// Appearance packages: a market-scoped package answers only for its market.
const lexus = getMakes({ year: 2022 }).find(make => make.makeName.toLowerCase() === "lexus");
const is = getModels({ year: 2022, makeId: lexus.makeId }).find(model => model.modelName === "IS");
assert.deepEqual(getAppearancePackages({ makeId: lexus.makeId, modelId: is.modelId, year: 2022, market: "US" }).map(p => p.slug), ["f-sport"]);
assert.deepEqual(getAppearancePackages({ makeId: lexus.makeId, modelId: is.modelId, year: 2022 }), []);
// Market answers: a reviewed make's line is listed through the register's family label, a non-UK line is absent.
const bmw = getMakes().find(make => make.makeName === "BMW");
const bmw320i = getModels({ year: 2020, makeId: bmw.makeId }).find(model => model.modelName === "320I");
assert.equal(isOfferedIn({ makeId: bmw.makeId, modelId: bmw320i.modelId, year: 2020, market: "GB" }), "listed");
const tacoma = getModels({ year: 2022, makeId: toyota.makeId }).find(model => model.modelName.toUpperCase() === "TACOMA");
assert.equal(getRowMarkets({ makeId: toyota.makeId, modelId: tacoma.modelId, year: 2022, markets: ["GB"] })[0].answer, "absent");
assert.ok(getMarketCoverage().reviewedMakes.length >= 13);
assert.equal(resolveVehicle("2024 Tesla Cybertruck", { market: "AU" }).marketEvidence, "unscoped");
const isProfile = getVehicleProfile({ makeId: lexus.makeId, modelId: is.modelId, year: 2022, market: "US" });
assert.ok(isProfile && isProfile.appearancePackages.some(p => p.slug === "f-sport") && isProfile.markets[0]?.answer === "listed");
`);
  run(process.execPath, [join(work, "consumer.mjs")]);
  writeFileSync(join(work, "consumer-bundled.mjs"), `
import { getMakes } from "@meterapp/vehicle-db";
import { getPickerMakes } from "@meterapp/vehicle-db/picker";
import { searchVehicles } from "@meterapp/vehicle-db/search";
import { resolveVehicle } from "@meterapp/vehicle-db/resolve";
import { getAppearancePackages } from "@meterapp/vehicle-db/packages";
import { getMarketCoverage } from "@meterapp/vehicle-db/markets";
import { getModelLabelEvidence } from "@meterapp/vehicle-db/labels";
import { getVehicleProfile } from "@meterapp/vehicle-db/profile";
const check = (ok, what) => { if (!ok) throw new Error("Bundled lookup failed: " + what); };
check(getMakes({ year: 2024 }).length > 100, "makes");
check(getVehicleProfile({ makeId: 515, modelId: 2184, year: 2022, market: "US" })?.modelName === "IS", "profile");
check(getPickerMakes({ year: 2024 }).length > 100, "picker");
check(searchVehicles("2024 Toyota Camry").length > 0, "search");
check(resolveVehicle("2024 Toyota Camry").status === "MATCHED", "resolve");
check(getMarketCoverage().reviewedMakes.length > 0, "markets");
check(Array.isArray(getAppearancePackages({ makeId: 515, modelId: 2184, year: 2022, market: "US" })), "packages");
check(getModelLabelEvidence({ makeId: 2741930987, modelId: 1057428879, year: 2024, vehicleTypeId: 1 }).length > 0, "labels");
`);
  const types = `
import { getMakes, getModels, type Make } from "@meterapp/vehicle-db";
import { getPickerModels, type PickerModel } from "@meterapp/vehicle-db/picker";
import { getModelLabelEvidence } from "@meterapp/vehicle-db/labels";
import { searchVehicles } from "@meterapp/vehicle-db/search";
import { resolveVehicle, getVisualCompatibilityRules } from "@meterapp/vehicle-db/resolve";
import { normalizeIdentityText, evaluateVisualCompatibility, type VisualCompatibility } from "@meterapp/vehicle-db/identity";
import { getAppearancePackages, type AppearancePackage, type ExteriorDifference } from "@meterapp/vehicle-db/packages";
import { getRowMarkets, type MarketAnswer, type RowMarketAnswer } from "@meterapp/vehicle-db/markets";
import { getVehicleProfile, type VehicleProfile } from "@meterapp/vehicle-db/profile";
const profile: VehicleProfile | null = getVehicleProfile({ makeId: 515, modelId: 2184, year: 2022, market: "US" });
void profile;
const marketAnswers: RowMarketAnswer[] | null = getRowMarkets({ makeId: 452, modelId: 1, year: 2020 });
const marketAnswer: MarketAnswer | undefined = marketAnswers?.[0]?.answer;
void marketAnswer;
void getModelLabelEvidence({ makeId: 505, modelId: 2093, year: 2024, vehicleTypeId: 3 });
const pickerModels: PickerModel[] = getPickerModels({ year: 2022, makeId: 1, country: "DE" });
void pickerModels;
const packages: AppearancePackage[] = getAppearancePackages({ makeId: 515, modelId: 2184, year: 2022, market: "US" });
const parts: ExteriorDifference[] = packages.flatMap(p => p.exteriorDifferences);
void parts;
const rules: readonly VisualCompatibility[] = getVisualCompatibilityRules();
void evaluateVisualCompatibility(rules, "a", "b", { year: 2024, market: "DE", yearBasis: "catalog-year" });
const makes: Make[] = getMakes({year:2024});
void [makes, getModels({year:2024}), searchVehicles("2024 Toyota Camry"), resolveVehicle("2024 Toyota Camry"), normalizeIdentityText("Camry")];
`;
  writeFileSync(join(work, "consumer.ts"), types);
  writeFileSync(join(work, "consumer.cts"), types);
  run(process.execPath, [join(root, "node_modules/typescript/bin/tsc"), "--strict", "--noEmit", "--module", "NodeNext", "--moduleResolution", "NodeNext", "--target", "ES2022", "consumer.ts", "consumer.cts"]);
  // A bundled app has no node_modules beside it: one file, in an empty folder, must still answer.
  const esbuild = createRequire(realpathSync(join(root, "node_modules/tsx/package.json")))("esbuild");
  const alone = join(work, "bundled");
  for (const format of ["cjs", "esm"]) {
    const outfile = join(alone, format === "cjs" ? "app.cjs" : "app.mjs");
    esbuild.buildSync({ entryPoints: [join(work, "consumer-bundled.mjs")], bundle: true, platform: "node", format, outfile, logLevel: "error" });
    run(process.execPath, [outfile], alone);
  }
  console.log(`Packed ${manifest.name}@${manifest.version}: every export works via ESM/CommonJS, offline lookups, a single-file bundle and strict consumer types passed.`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
