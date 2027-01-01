import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  decodeCatalogBinary,
  encodeCatalogBinary,
  expandToCompactData,
  groupContainsYear,
  type CompiledSource,
} from "./catalog-binary";
import { CatalogStore, getCatalogStore } from "./store";

function makeSource(index: number): CompiledSource {
  return {
    source_id: `source-${index}`,
    source_name: `Source ${index}`,
    source_url: `https://example.com/${index}`,
    license: "Public Domain",
    region: "Test",
    description: "Test source",
    retrieved_at: "2027-01-01",
    vehicle_type_ids: [2],
    year_from: 1990,
    year_to: 2027,
    make_count: 1,
    model_count: 1,
    markets: index === 35 ? ["AU"] : [],
  };
}

describe("catalog-binary", () => {
  it("supports >30 sources, >32-bit model IDs, and ranges longer than 255 years without truncation", () => {
    const sources = Array.from({ length: 40 }, (_, i) => makeSource(i));
    const largeModelId = 5_294_816_480; // > 2^32 (FNV-1a + 1e9)
    const largeMakeId = 5_288_004_187;
    const rows = [
      // 300 contiguous years to test splitting into multiple Uint8-length ranges (255 + 45)
      ...Array.from({ length: 300 }, (_, offset) => ({
        year: 1900 + offset,
        makeId: largeMakeId,
        modelId: largeModelId,
        modelNameIndex: 0,
        vehicleTypeId: 2,
        sourceIndices: [0, 35, 39],
        reviewedMarkets: ["AU", "NZ"],
        popularity: 12,
      })),
    ];

    const buf = encodeCatalogBinary({
      sources,
      vehicleTypes: [{ vehicle_type_id: 2, vehicle_type_name: "Passenger Car" }],
      makes: [{ make_id: largeMakeId, make_name: "TESTMAKE" }],
      modelNames: ["Model X"],
      rows,
      makePopularity: [14],
    });

    const decoded = decodeCatalogBinary(buf);
    expect(decoded.groupCount).toBe(1);
    expect(decoded.rangeCount).toBe(2);
    expect(decoded.rowCount).toBe(300);
    expect(decoded.modelIds[0]).toBe(largeModelId);
    expect(decoded.groupPopularity[0]).toBe(12);
    expect(decoded.makePopularity[0]).toBe(14);
    expect(groupContainsYear(decoded, 0, 1900)).toBe(true);
    expect(groupContainsYear(decoded, 0, 2154)).toBe(true);
    expect(groupContainsYear(decoded, 0, 2155)).toBe(true);
    expect(groupContainsYear(decoded, 0, 2199)).toBe(true);
    expect(groupContainsYear(decoded, 0, 2200)).toBe(false);

    const store = new CatalogStore(decoded);
    const ssIdx = decoded.sourceSetIdx[0]!;
    expect(store.sourceSetHas(ssIdx, 0)).toBe(true);
    expect(store.sourceSetHas(ssIdx, 35)).toBe(true);
    expect(store.sourceSetHas(ssIdx, 39)).toBe(true);
    expect(store.sourceSetHas(ssIdx, 34)).toBe(false);
    expect(store.sourceSetIds[ssIdx]).toEqual(["source-0", "source-35", "source-39"]);
    expect(store.reviewedMarketsOfGroup(0)).toEqual(["AU", "NZ"]);
  });

  it("expands the bundled catalog.bin to match data/compact.json byte for byte", () => {
    const compact = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "compact.json"), "utf8"));
    const expanded = expandToCompactData(getCatalogStore().raw);
    expect(expanded.sources).toEqual(compact.sources);
    expect(expanded.vehicleTypes).toEqual(compact.vehicleTypes);
    expect(expanded.makes).toEqual(compact.makes);
    expect(expanded.modelNames).toEqual(compact.modelNames);
    expect(expanded.models).toEqual(compact.models);
    expect(expanded.reviewedMarkets).toEqual(compact.reviewedMarkets);
    expect(expanded.popularity).toEqual(compact.popularity);
  });
});
