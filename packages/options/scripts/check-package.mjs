#!/usr/bin/env node
// Installs the packed package outside the checkout and uses it from ESM, CommonJS and TypeScript, offline.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const work = mkdtempSync(join(tmpdir(), "vehicle-options-consumer-"));
const run = (command, args, cwd = work) => execFileSync(command, args, { cwd, encoding: "utf8", timeout: 120_000, stdio: ["ignore", "pipe", "pipe"] });
try {
  const [info] = Object.values(JSON.parse(run("npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", work], root)));
  const names = info.files.map((file) => file.path);
  for (const wanted of ["dist/index.js", "dist/index.d.ts", "README.md", "DATA-LICENSE.md", "LICENSE"]) if (!names.includes(wanted)) throw new Error(`the package has no ${wanted}`);
  writeFileSync(join(work, "package.json"), JSON.stringify({ private: true, type: "module" }));
  run("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund", "--omit=peer", join(work, info.filename)]);
  writeFileSync(join(work, "consumer.mjs"), `
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { getWheels, getCalipers, getEvidence, listVehiclesWithOptions } from "@meterapp/vehicle-options";
const require = createRequire(import.meta.url);
globalThis.fetch = () => { throw new Error("the options never use the network"); };
assert.equal(require("@meterapp/vehicle-options/package.json").version, ${JSON.stringify(manifest.version)});
assert.equal(typeof require("@meterapp/vehicle-options").getWheels, "function");
const sq7 = listVehiclesWithOptions({ market: "US" }).find((v) => v.modelName === "SQ7" && v.yearTo === 2027);
const query = { year: 2027, makeId: sq7.makeId, modelId: sq7.modelId, market: "US" };
assert.ok(getWheels(query).some((wheel) => wheel.look === "audi:wheel:5-y-spoke~bicolor-platinum" && wheel.diameter === 23));
assert.ok(getCalipers(query).some((caliper) => caliper.color === "red"));
assert.ok(getEvidence(getWheels(query)[0].evidenceIds)[0].url.startsWith("https://"));
`);
  run(process.execPath, [join(work, "consumer.mjs")]);
  const types = `
import { getWheels, getVehicleOptions, type VehicleOption, type WheelOffer } from "@meterapp/vehicle-options";
const wheels: WheelOffer[] = getWheels({ year: 2027, makeId: 1, modelId: 1, market: "US" });
const sizes: number[] = wheels.map((wheel) => wheel.diameter);
const options: VehicleOption[] = getVehicleOptions({ year: 2027, makeId: 1, modelId: 1, kind: "caliper" });
void [sizes, options];
`;
  writeFileSync(join(work, "consumer.ts"), types);
  writeFileSync(join(work, "consumer.cts"), types);
  run(process.execPath, [join(root, "../../node_modules/typescript/bin/tsc"), "--strict", "--noEmit", "--module", "NodeNext", "--moduleResolution", "NodeNext", "--target", "ES2022", "consumer.ts", "consumer.cts"]);
  console.log(`Packed ${manifest.name}@${manifest.version} (${Math.round(info.unpackedSize / 1024)} KB): ESM, CommonJS and strict types all work offline.`);
} catch (error) {
  console.error(error.stdout || "", error.stderr || "", error.message);
  process.exitCode = 1;
} finally {
  rmSync(work, { recursive: true, force: true });
}
