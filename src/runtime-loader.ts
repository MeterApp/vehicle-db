import fs from "fs";
import path from "path";

/**
 * Resolves a compiled runtime data file:
 * - inside a built/published package (`dist/data/<file>`), or
 * - during local development/tests running directly from `src/` (`data/runtime/<file>`).
 */
export function resolveRuntimeAsset(filename: string): string {
  const beside = path.join(__dirname, "data", filename);
  if (fs.existsSync(beside)) return beside;
  const dev = path.join(__dirname, "..", "data", "runtime", filename);
  if (fs.existsSync(dev)) return dev;
  throw new Error(`Missing compiled runtime asset "${filename}". Run "pnpm run build:data".`);
}

export function readRuntimeBuffer(filename: string): Buffer {
  return fs.readFileSync(resolveRuntimeAsset(filename));
}

export function readRuntimeJson<T>(filename: string): T {
  return JSON.parse(fs.readFileSync(resolveRuntimeAsset(filename), "utf8")) as T;
}
