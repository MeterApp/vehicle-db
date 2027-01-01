#!/usr/bin/env node
/**
 * Puts the compiled data into dist/ as modules, and points dist/runtime-loader.js at them.
 *
 * A bundler (Next.js, Vite, webpack, esbuild) follows `require("./data/x")` with a literal path and nothing else:
 * a file opened with fs beside `__dirname` is left behind, and the bundled app then fails on its first lookup.
 * So the package ships the binary catalog as a base64 string in a CommonJS module and the rest as JSON, and only
 * src/runtime-loader.ts, which tests and scripts run from the checkout, reads data/runtime/ from disk.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = path.join(root, "data", "runtime");
const destDir = path.join(root, "dist", "data");
const JSON_ASSETS = ["identity.json", "markets.json", "labels.json"];

function read(file) {
  const from = path.join(srcDir, file);
  if (!fs.existsSync(from)) throw new Error(`Missing compiled runtime asset ${from}. Run "pnpm run build:data" first.`);
  return fs.readFileSync(from);
}

fs.rmSync(destDir, { recursive: true, force: true });
fs.mkdirSync(destDir, { recursive: true });
fs.writeFileSync(path.join(destDir, "catalog.js"), `module.exports = "${read("catalog.bin").toString("base64")}";\n`);
for (const file of JSON_ASSETS) fs.writeFileSync(path.join(destDir, file), read(file));

// Each asset keeps a literal require inside a function, so it is bundled but loaded on first use only.
fs.writeFileSync(
  path.join(root, "dist", "runtime-loader.js"),
  `"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.readRuntimeBuffer = readRuntimeBuffer;
exports.readRuntimeJson = readRuntimeJson;
const buffers = { "catalog.bin": () => Buffer.from(require("./data/catalog.js"), "base64") };
const json = {
${JSON_ASSETS.map((file) => `  ${JSON.stringify(file)}: () => require("./data/${file}"),`).join("\n")}
};
function readRuntimeBuffer(filename) { return buffers[filename](); }
function readRuntimeJson(filename) { return json[filename](); }
`,
);
