import { describe, expect, it } from "vitest";
import { mergeReviewedEntry, parseYearSpec } from "./vehicle-cli";
import { classifyEpaModelName } from "./import-fueleconomy-us";

describe("vehicle CLI helpers", () => {
  it("parses mixed single years and ranges cleanly", () => {
    expect(parseYearSpec("2005-2008, 2010, 2012-2013")).toEqual([2005, 2006, 2007, 2008, 2010, 2012, 2013]);
    expect(() => parseYearSpec("2010-2005")).toThrow(/start > end/);
    expect(() => parseYearSpec("202x")).toThrow(/Invalid year token/);
  });

  it("merges reviewed entries, deduplicates evidence, and compresses contiguous year ranges", () => {
    const first = mergeReviewedEntry(undefined, {
      make: "CHRYSLER",
      makeId: 477,
      model: "PT Cruiser Convertible",
      vehicleTypeId: 2,
      market: "US",
      yearBasis: "model-year",
      years: [2005, 2006],
      url: "https://www.fueleconomy.gov/example",
      note: "EPA MY2005-2008 listing",
      forbidSubstitutions: ["PT Cruiser"],
    });
    const second = mergeReviewedEntry(first, {
      make: "CHRYSLER",
      makeId: 477,
      model: "PT Cruiser Convertible",
      vehicleTypeId: 2,
      market: "US",
      yearBasis: "model-year",
      years: [2007, 2008],
      url: "https://www.fueleconomy.gov/example",
      note: "EPA MY2005-2008 listing",
      forbidSubstitutions: ["PT Cruiser"],
    });
    expect(second.evidence).toHaveLength(1);
    expect(second.entries).toHaveLength(1);
    expect(second.entries[0]!.years).toEqual([[2005, 2008]]);
    expect(second.entries[0]!.forbidSubstitutions).toEqual(["PT Cruiser"]);
  });

  it("classifies EPA wheel/tire/charger-kW config suffixes without flagging real body names", () => {
    expect(classifyEpaModelName("iX4 50 xDrive 20 inch All-Season Tires").isConfigNoise).toBe(true);
    expect(classifyEpaModelName("TZ 450e 11kW 20 inch Wheels").isConfigNoise).toBe(true);
    expect(classifyEpaModelName("4 Series Gran Coupe").isConfigNoise).toBe(false);
    expect(classifyEpaModelName("PT Cruiser Convertible").isConfigNoise).toBe(false);
    expect(classifyEpaModelName("CTS Wagon").isConfigNoise).toBe(false);
  });
});
