#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = path.join(root, "data", "runtime");
const destDir = path.join(root, "dist", "data");
const REQUIRED = ["catalog.bin", "identity.json", "markets.json", "labels.json"];

fs.mkdirSync(destDir, { recursive: true });
for (const file of REQUIRED) {
  const from = path.join(srcDir, file);
  if (!fs.existsSync(from)) {
    throw new Error(`Missing compiled runtime asset ${from}. Run "pnpm run build:data" first.`);
  }
  fs.copyFileSync(from, path.join(destDir, file));
}
