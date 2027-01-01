import fs from "fs";
import path from "path";
import type {
  HomologationIdentity,
  IdentityCatalogLink,
  IdentityEvidence,
  IdentityGraph,
  VehicleIdentity,
  VehicleIdentityAlias,
  VehicleMakeAlias,
  VisualCompatibility,
} from "../src/identity";
import { compareStrings } from "./catalog-types";

export const IDENTITY_DIR = path.join(__dirname, "..", "data", "identity");

export interface IdentityMetaFile {
  schemaVersion: 1;
  revision: string;
  evidence: IdentityEvidence[];
  homologation: HomologationIdentity[];
  visualCompatibility: VisualCompatibility[];
}

export interface IdentityMakeFile {
  make: string;
  makeId: number;
  identities: VehicleIdentity[];
  aliases: VehicleIdentityAlias[];
  makeAliases?: VehicleMakeAlias[];
  catalogLinks: IdentityCatalogLink[];
  evidence: IdentityEvidence[];
  visualCompatibility?: VisualCompatibility[];
}

/**
 * Loads the identity graph from either:
 * - a sharded directory (`data/identity/_meta.json` + `data/identity/makes/*.json`), or
 * - a legacy monolithic `catalog.json` file.
 */
export function loadIdentityGraph(sourcePath: string = IDENTITY_DIR): IdentityGraph {
  if (!fs.existsSync(sourcePath)) {
    throw new Error(`Identity graph path not found: ${sourcePath}`);
  }
  const stat = fs.statSync(sourcePath);
  if (stat.isFile()) {
    return JSON.parse(fs.readFileSync(sourcePath, "utf8")) as IdentityGraph;
  }

  const metaPath = path.join(sourcePath, "_meta.json");
  if (!fs.existsSync(metaPath)) {
    const legacyPath = path.join(sourcePath, "catalog.json");
    if (fs.existsSync(legacyPath)) {
      return JSON.parse(fs.readFileSync(legacyPath, "utf8")) as IdentityGraph;
    }
    throw new Error(`Missing ${metaPath}`);
  }

  const meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as IdentityMetaFile;
  const identities: VehicleIdentity[] = [];
  const aliases: VehicleIdentityAlias[] = [];
  const makeAliases: VehicleMakeAlias[] = [];
  const catalogLinks: IdentityCatalogLink[] = [];
  const evidence: IdentityEvidence[] = [...(meta.evidence ?? [])];
  const homologation: HomologationIdentity[] = [...(meta.homologation ?? [])];
  const visualCompatibility: VisualCompatibility[] = [...(meta.visualCompatibility ?? [])];

  const makesDir = path.join(sourcePath, "makes");
  if (fs.existsSync(makesDir)) {
    const files = fs
      .readdirSync(makesDir)
      .filter((f) => f.endsWith(".json"))
      .sort(compareStrings);
    for (const file of files) {
      const shard = JSON.parse(fs.readFileSync(path.join(makesDir, file), "utf8")) as IdentityMakeFile;
      identities.push(...(shard.identities ?? []));
      aliases.push(...(shard.aliases ?? []));
      if (shard.makeAliases?.length) makeAliases.push(...shard.makeAliases);
      catalogLinks.push(...(shard.catalogLinks ?? []));
      evidence.push(...(shard.evidence ?? []));
      if (shard.visualCompatibility?.length) visualCompatibility.push(...shard.visualCompatibility);
    }
  }

  return {
    schemaVersion: meta.schemaVersion,
    revision: meta.revision,
    identities,
    aliases,
    makeAliases,
    catalogLinks,
    evidence,
    homologation,
    visualCompatibility,
  };
}
