import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { CompactData } from "../src/catalog-binary";
import type { IdentityGraph } from "../src/identity";
import { compileCatalogFromRoot } from "./build-db";
import { loadIdentityGraph } from "./identity-store";

function hasGitFile(ref: string, filePath: string): boolean {
  try {
    execFileSync("git", ["cat-file", "-e", `${ref}:${filePath}`], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function readGitFile(ref: string, filePath: string): string {
  return execFileSync("git", ["show", `${ref}:${filePath}`], {
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  }).toString("utf8");
}

function extractGitSubtree(ref: string, subtree: string, destDir: string): void {
  const tar = execFileSync("git", ["archive", "--format=tar", ref, subtree], {
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
  execFileSync("tar", ["-xf", "-", "-C", destDir], { input: tar, stdio: ["pipe", "ignore", "pipe"] });
}

/**
 * Loads the compiled `CompactData` snapshot for any git ref:
 * - Reads `data/compact.json` directly from git on historical refs (`<= v2.300.0`).
 * - Compiles deterministically offline from `git archive <ref> data` on clean-git refs that do not commit `data/compact.json`.
 */
export function loadCatalogAtRef(ref: string): CompactData {
  if (hasGitFile(ref, "data/compact.json")) {
    return JSON.parse(readGitFile(ref, "data/compact.json")) as CompactData;
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vehicle-db-ref-"));
  try {
    extractGitSubtree(ref, "data", tmp);
    return compileCatalogFromRoot(tmp, { encodeBinary: false }).compact;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * Loads the `IdentityGraph` for any git ref, supporting both legacy monolithic `data/identity/catalog.json`
 * and sharded `data/identity/_meta.json` + `data/identity/makes/*.json`.
 */
export function loadIdentityGraphAtRef(ref: string): IdentityGraph | undefined {
  if (hasGitFile(ref, "data/identity/catalog.json")) {
    return JSON.parse(readGitFile(ref, "data/identity/catalog.json")) as IdentityGraph;
  }
  if (!hasGitFile(ref, "data/identity/_meta.json")) {
    return undefined;
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vehicle-db-id-ref-"));
  try {
    extractGitSubtree(ref, "data/identity", tmp);
    return loadIdentityGraph(path.join(tmp, "data", "identity"));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
