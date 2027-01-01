import { describe, expect, it } from "vitest";
import { getMakes, getModels } from "../../../src/index";
import { getCalipers, getDesign, getEvidence, getOptionCoverage, getVehicleOptions, getWheels, listDesigns, listVehiclesWithOptions } from "./index";

/** A vehicle as an app holds it: by the core package's IDs. */
function vehicle(year: number, make: string, model: string) {
  const makeId = getMakes({ year }).find((m) => m.makeName.toLowerCase() === make.toLowerCase())!.makeId;
  return { year, makeId, modelId: getModels({ year, makeId }).find((m) => m.modelName.toLowerCase() === model.toLowerCase())!.modelId };
}

describe("vehicle options", () => {
  const sq7 = vehicle(2027, "Audi", "SQ7");

  it("answers by the core package's IDs", () => {
    expect(getWheels({ ...sq7, market: "US" }).map((w) => [w.design?.name, w.finish, w.diameter, w.availability])).toEqual([
      ["5-double-spoke", "bicolor", 22, "standard"], ["5-Y-spoke", "bicolor platinum", 23, "optional"], ["Multispoke-S", "black metallic", 23, "optional"],
    ]);
    expect(getCalipers(sq7).map((c) => c.color)).toEqual(["black", "red"]);
    expect(getVehicleOptions(sq7)).toHaveLength(5);
  });

  it("keeps the front and rear sizes of a staggered wheel", () => {
    expect(getWheels(sq7)[1]).toMatchObject({ width: 10, rearWidth: 11.5, tires: { front: "285/35R23", rear: "315/30R23" }, look: "audi:wheel:5-y-spoke~bicolor-platinum" });
  });

  it("answers only for the market and year asked", () => {
    expect(getWheels({ ...sq7, market: "us" })).toHaveLength(3);
    expect(getWheels({ ...sq7, market: "DE" })).toEqual([]);
    expect(getWheels({ ...sq7, year: 2020 })).toEqual([]);
  });

  it("says which lists are complete", () => {
    expect(getOptionCoverage(sq7)).toEqual([{ complete: ["wheel", "caliper"], market: "US", yearBasis: "model-year" }]);
  });

  it("finds a source for every offer and every design on every listed vehicle", () => {
    const vehicles = listVehiclesWithOptions();
    expect(vehicles.length).toBeGreaterThan(0);
    for (const { makeId, modelId, yearFrom, market } of vehicles) for (const offer of getVehicleOptions({ year: yearFrom, makeId, modelId, market })) {
      expect(getEvidence(offer.evidenceIds)).toHaveLength(offer.evidenceIds.length);
      if (offer.design) expect(getDesign(offer.design.id)).toBe(offer.design);
    }
    expect(listDesigns({ makeId: sq7.makeId, kind: "wheel" }).length).toBeGreaterThanOrEqual(7);
  });
});
