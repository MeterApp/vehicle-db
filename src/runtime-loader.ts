import fs from "fs";
import path from "path";

/**
 * Reads compiled data from `data/runtime/` for tests and scripts that run from the checkout.
 *
 * The published package never runs this file: `scripts/copy-runtime-data.mjs` writes its own `dist/runtime-loader.js`
 * with the same two functions, which `require` the data as modules so that a bundler takes it along.
 */
type BufferAsset = "catalog.bin";
type JsonAsset = "identity.json" | "markets.json" | "labels.json";

function runtimePath(filename: BufferAsset | JsonAsset): string {
  const file = path.join(__dirname, "..", "data", "runtime", filename);
  if (!fs.existsSync(file)) throw new Error(`Missing compiled runtime asset "${filename}". Run "pnpm run build:data".`);
  return file;
}

export function readRuntimeBuffer(filename: BufferAsset): Buffer {
  return fs.readFileSync(runtimePath(filename));
}

export function readRuntimeJson<T>(filename: JsonAsset): T {
  return JSON.parse(fs.readFileSync(runtimePath(filename), "utf8")) as T;
}
