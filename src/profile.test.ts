import { describe, expect, it } from "vitest";
import { getMakes, getModels } from "./index";
import graph from "./identity-data";
import { getVehicleProfile } from "./profile";

describe("getVehicleProfile", () => {
  it("returns null for an unknown selection", () => {
    expect(getVehicleProfile({ makeId: 99999999, modelId: 1, year: 2024 })).toBeNull();
  });

  it("joins catalog selections, markets, packages, labels, and linked identities in one call", () => {
    // Lexus IS 2022 in US has F SPORT appearance package and US market presence.
    const lexus = getMakes({ year: 2022 }).find((m) => m.makeName === "LEXUS")!;
    const is = getModels({ year: 2022, makeId: lexus.makeId }).find((m) => m.modelName === "IS")!;
    const profile = getVehicleProfile({ makeId: lexus.makeId, modelId: is.modelId, year: 2022, market: "US" });
    expect(profile).not.toBeNull();
    expect(profile!.makeName).toBe("LEXUS");
    expect(profile!.modelName).toBe("IS");
    expect(profile!.markets).toEqual([expect.objectContaining({ market: "US", answer: "listed" })]);
    expect(profile!.appearancePackages.map((p) => p.slug)).toEqual(["f-sport"]);

    // Every identity the profile returns for a market is unscoped or scoped to it.
    expect(profile!.identities.every((i) => !i.markets || i.markets.includes("US"))).toBe(true);

    // Benelli Leoncino 2024 carries UK model-family label evidence.
    const leoncino = getVehicleProfile({ makeId: 2741930987, modelId: 1057428879, year: 2024, vehicleTypeId: 1 });
    expect(leoncino).not.toBeNull();
    expect(leoncino!.labels).toEqual([{ sourceId: "uk-dft-vehicle-licensing", kind: "model-family" }]);
  });

  it("leaves out identities of other markets when a market is asked for", () => {
    const nodes = new Map(graph.identities.map((n) => [n.id, n]));
    const link = graph.catalogLinks.find((l) => l.relation !== "offered-on" && nodes.get(l.identityId)?.markets?.length)!;
    const scoped = nodes.get(link.identityId)!;
    const row = { makeId: link.makeId, modelId: link.modelId, year: link.year, vehicleTypeId: link.vehicleTypeId };
    const ids = (market?: string) => getVehicleProfile({ ...row, ...(market ? { market } : {}) })!.identities.map((i) => i.id);
    expect(ids()).toContain(scoped.id);
    expect(ids(scoped.markets![0]!.toLowerCase())).toContain(scoped.id);
    expect(ids("ZZ")).not.toContain(scoped.id);
  });
});
