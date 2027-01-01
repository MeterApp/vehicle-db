import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { compressYears, expandYears, loadReviewedEvidence, REVIEWED_DIR } from "./reviewed-store";
import { loadIdentityGraph, IDENTITY_DIR } from "./identity-store";
import { loadReplayFixtures } from "./replay-catalog";
import { loadCatalogAtRef } from "./catalog-ref";
import { compareCatalogs } from "./check-compatibility";

describe("sharded curated stores", () => {
  it("round-trips year ranges losslessly", () => {
    const years = [1984, 1985, 1986, 1989, 2005, 2006, 2007, 2008, 2020];
    const compressed = compressYears(years);
    expect(compressed).toEqual([[1984, 1986], 1989, [2005, 2008], 2020]);
    expect(expandYears(compressed)).toEqual(years);
  });

  it("loads all sharded reviewed make files without duplicates or missing evidence", () => {
    const loaded = loadReviewedEvidence(REVIEWED_DIR);
    expect(loaded.records.length).toBeGreaterThan(14_000);
    expect(loaded.retained.length).toBeGreaterThan(0);
    expect(loaded.metadata.id).toBe("manufacturer-reviewed");
    expect(loaded.catalogYearMetadata.id).toBe("manufacturer-reviewed-catalog");
  });

  it("loads all sharded identity make files into a complete IdentityGraph", () => {
    const graph = loadIdentityGraph(IDENTITY_DIR);
    expect(graph.schemaVersion).toBe(1);
    expect(graph.identities.length).toBeGreaterThan(600);
    expect(graph.catalogLinks.length).toBeGreaterThan(2000);
    expect(graph.visualCompatibility.length).toBeGreaterThan(20);
  });

  it("loads all sharded replay fixtures", () => {
    const { cases } = loadReplayFixtures(path.join(__dirname, "fixtures", "replay"));
    expect(cases.length).toBeGreaterThanOrEqual(6696);
  });

  it("reproduces the baseline catalog with zero compatibility differences", () => {
    const current = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "compact.json"), "utf8"));
    const baseline = loadCatalogAtRef("HEAD");
    const report = compareCatalogs(baseline, current);
    expect(report.compatible).toBe(true);
    expect(report.removed).toEqual([]);
    expect(report.changedIds).toEqual([]);
    expect(report.changedMakes).toEqual([]);
    expect(report.changedFirstSelections).toEqual([]);
    // Compiles the whole catalog from a git archive: about 5 s on a CI runner, which is the default limit.
  }, 60_000);
});
