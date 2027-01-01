import { describe, expect, it } from "vitest";
import { getModels } from "./index";
import { getModelLabelEvidence } from "./labels";
import labels from "./label-data";

describe("getModelLabelEvidence", () => {
  const leoncino = { year: 2024, makeId: 2741930987, modelId: 1057428879, vehicleTypeId: 1 };
  const uk = { sourceId: "uk-dft-vehicle-licensing", kind: "model-family" };

  it("keeps evidence local to one register on a multi-source selection", () => {
    const [row] = getModels(leoncino);
    expect(row.modelName).toBe("LEONCINO");
    expect(row.sourceIds).toContain("nzta-asia-pacific-mvr");
    expect(getModelLabelEvidence({ ...row, year: 2024 })).toEqual([uk]);
    expect(getModelLabelEvidence({ ...leoncino, sourceId: uk.sourceId })).toEqual([uk]);
    expect(getModelLabelEvidence({ ...leoncino, sourceId: "nzta-asia-pacific-mvr" })).toEqual([]);
  });

  it("does not infer anything about a specific model, an unobserved year, another type or another make", () => {
    const [specific] = getModels({ year: 2024, modelId: 1069877901 });
    expect(specific.modelName).toBe("LEONCINO 500");
    expect(getModelLabelEvidence({ ...specific, year: 2024 })).toEqual([]);
    for (const change of [{ year: 2021 }, { vehicleTypeId: 2 }, { makeId: 505 }]) {
      expect(getModelLabelEvidence({ ...leoncino, ...change })).toEqual([]);
    }
  });

  it("preserves the vPIC designation and returns independent objects", () => {
    const chassis = { year: 2024, makeId: 505, modelId: 2093, vehicleTypeId: 3 };
    expect(getModels(chassis)[0].modelName).toBe("Chassis Only");
    getModelLabelEvidence(chassis)[0].kind = "make-only";
    expect(getModelLabelEvidence(chassis)).toEqual([{ sourceId: "nhtsa-vpic", kind: "incomplete-vehicle" }]);
  });

  it("binds every observation to exactly one published model for that source and year", () => {
    for (const { years, ...row } of labels) {
      for (const year of years) expect(getModels({ ...row, year })).toHaveLength(1);
    }
  });
});
