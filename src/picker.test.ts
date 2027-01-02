import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { getModels } from "./index";
import { getPickerMakes, getPickerModels, getPickerSources, getPickerYears, type PickerModel } from "./picker";

const pick = (country: string, year: number, make: string, model: string): PickerModel | undefined => {
  const found = getPickerMakes({ year, country }).find((m) => m.makeName === make);
  return found && getPickerModels({ year, country, makeId: found.makeId }).find((m) => m.modelName.toLowerCase() === model.toLowerCase());
};
const compact = (name: string) => name.normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase().replace(/[\s\-_/!'()]/g, "");

describe("picker", () => {
  it("lists years newest first", () => {
    const years = getPickerYears();
    expect(years).toEqual([...years].sort((a, b) => b - a));
    expect(years).toContain(2024);
  });

  it.each([
    ["DE", 2022, "VOLKSWAGEN", "Golf", "region"],
    ["GB", 2022, "VAUXHALL", "Corsa", "country"],
    ["GB", 2026, "FORD", "Puma", "country"], // the register ends in 2025: a year either way counts
    ["IN", 2026, "MARUTI", "Alto K10", "country"],
    ["IN", 2022, "SUZUKI", "Swift", "elsewhere"], // docs/picker.md says so
    ["BR", 2022, "FIAT", "Argo", "country"],
    ["JP", 2022, "HONDA", "N-BOX", "region"],
    ["AU", 2016, "HOLDEN", "Commodore", "country"],
    ["US", 2024, "TOYOTA", "Camry", "country"],
  ])("offers %s %i %s %s as %s", (country, year, make, model, availability) => {
    expect(pick(country, year, make, model)?.availability).toBe(availability);
  });

  it("names a model once, and every selection is a catalog row", () => {
    for (const country of ["DE", "GB", "AU"]) {
      for (const makeName of ["TOYOTA", "FORD", "VOLKSWAGEN"]) {
        const { makeId } = getPickerMakes({ year: 2019, country }).find((m) => m.makeName === makeName)!;
        const models = getPickerModels({ year: 2019, country, makeId });
        const names = models.map((m) => compact(m.modelName));
        expect(new Set(names).size).toBe(names.length);
        for (const m of models) expect(getModels({ year: 2019, makeId: m.makeId, modelId: m.modelId, vehicleTypeId: m.vehicleTypeId })).toHaveLength(1);
      }
    }
  });

  it("orders by country but never hides a vehicle", () => {
    const all = getPickerMakes({ year: 2022 });
    const de = getPickerMakes({ year: 2022, country: "DE" });
    expect(all[0]).not.toHaveProperty("availability");
    expect(de.map((m) => m.makeId).sort()).toEqual(all.map((m) => m.makeId).sort());
    const near = de.map((m) => m.availability !== "elsewhere");
    expect(near.lastIndexOf(true)).toBeLessThan(near.indexOf(false));
  });

  it("keeps the 03 and 03+ apart and merges a make spelled two ways", () => {
    const lynk = getPickerMakes({ year: 2025 }).find((m) => m.makeName === "LYNK&CO")!;
    const names = (year: number) => getPickerModels({ year, makeId: lynk.makeId }).map((m) => m.modelName);
    expect(names(2025)).toContain("03+");
    expect(names(2025)).toContain("03"); // sold in China beside Vietnam's 03+
    expect(names(2026)).toContain("03");
    expect(getPickerMakes({ year: 2019, vehicleTypeIds: [1] }).filter((m) => /^MOTO.GUZZI$/.test(m.makeName))).toHaveLength(1);
  });

  it("reads country codes leniently and rejects names", () => {
    expect(getPickerSources("uk")).toEqual(getPickerSources("GB"));
    expect(getPickerSources("DE").regionSourceIds).toEqual(["eea-co2-monitoring", "rdw-nl-vehicle-register"]);
    expect(getPickerSources("NL").countrySourceIds).toEqual(["rdw-nl-vehicle-register"]);
    expect(getPickerSources("ZZ")).toEqual({ country: "ZZ", countrySourceIds: [], reviewedRows: false, regionSourceIds: [] });
    expect(() => getPickerMakes({ year: 2022, country: "Germany" })).toThrow(RangeError);
    expect(getPickerModels({ year: 2022, makeId: -1 })).toEqual([]);
  });

  it("has a documented server that parses and calls only what exists", async () => {
    const guide = readFileSync(new URL("../docs/picker.md", import.meta.url), "utf8");
    const code = /## Build a year, make and model picker[\s\S]*?```js\n([\s\S]*?)```/.exec(guide)![1];
    const dir = mkdtempSync(join(tmpdir(), "vehicle-db-readme-"));
    try {
      writeFileSync(join(dir, "server.mjs"), code);
      const check = (args: string[]) => new Promise<number | null>((done) => spawn(process.execPath, args).on("close", done));
      expect(await check(["--check", join(dir, "server.mjs")])).toBe(0);
      const script = code.slice(code.indexOf("<script>") + "<script>".length, code.lastIndexOf("</script>"));
      expect(script).toContain("/api/years");
      expect(() => new Function(script)).not.toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    const imported = /import \{ (getPicker[^}]*) \}/.exec(code)![1].split(", ");
    expect(imported).toEqual(["getPickerYears", "getPickerMakes", "getPickerModels"]);
  });
});
