import { describe, expect, it } from "vitest";
import { compile, TIRE, type Catalog, type SourceFile, type SourceRecord } from "./compile";
import { optionSlug } from "../src/keys";
import { missingKeys, parseGenerated, publishedKeys } from "./check-compatibility";

// Sedan keeps one ID in 2020-2021 and gets another in 2022; Coupe exists in 2021 only.
const catalog: Catalog = {
  makes: [{ make_id: 7, make_name: "ACME" }],
  modelNames: ["Sedan", "COUPE"],
  models: [[2020, 7, 100, 0, 2, 1], [2021, 7, 100, 0, 2, 1], [2022, 7, 200, 0, 2, 1], [2021, 7, 300, 1, 2, 1]],
};
const record = (over: Partial<SourceRecord> = {}): SourceRecord => ({
  id: "acme:sedan:2020:us", models: ["sedan"], years: [2020, 2022], market: "US", yearBasis: "model-year",
  wheels: [{ design: "wheel:five", finish: "Gloss Black", diameter: 19, tires: { front: "245/40R19" }, availability: "standard", evidence: ["kit"] }], ...over,
});
const file = (over: Partial<SourceFile> = {}, vehicles: SourceRecord[] = [record()]): { file: string; source: SourceFile } => ({
  file: "acme.json",
  source: { make: "Acme", evidence: { kit: { url: "https://acme.example/kit", retrievedAt: "2026-12-31", note: "Lists the wheels." } }, designs: { "wheel:five": { name: "Five" } }, vehicles, ...over },
});
const build = (vehicles?: SourceRecord[], over?: Partial<SourceFile>) => compile([file(over, vehicles)], catalog);

describe("option data", () => {
  it("splits a record where the catalog changes the model's ID", () => {
    expect(build().records[0].vehicles).toEqual([
      { makeId: 7, modelId: 100, modelName: "sedan", yearFrom: 2020, yearTo: 2021 },
      { makeId: 7, modelId: 200, modelName: "sedan", yearFrom: 2022, yearTo: 2022 },
    ]);
  });

  it("gives an offer an ID that names the record, look, size and terms", () => {
    expect(build().records[0].offers[0].id).toBe("acme:sedan:2020:us/wheel:five~gloss-black/19/standard");
  });

  it.each<[string, SourceRecord, RegExp]>([
    ["a model the catalog does not have", record({ models: ["Wagon"] }), /no "Wagon" in the catalog/],
    ["a year none of its models has", record({ models: ["Coupe"], years: [2021, 2022] }), /none of its models is in the catalog in 2022/],
    ["a tire for another rim", record({ wheels: [{ ...record().wheels![0], tires: { front: "245/40R18" } }] }), /is for a 18-inch rim/],
    ["a size that is not a tire size", record({ wheels: [{ ...record().wheels![0], tires: { front: "245-40-19" } }] }), /write the front tire like/],
    ["an offer without a source", record({ wheels: [{ ...record().wheels![0], evidence: [] }] }), /names no evidence/],
    ["a source the file does not have", record({ wheels: [{ ...record().wheels![0], evidence: ["kit", "web"] }] }), /evidence "web"/],
    ["a complete list with a wheel nobody named", record({ complete: ["wheel"], wheels: [record().wheels![0], { diameter: 20, availability: "optional", evidence: ["kit"] }] }), /names every wheel's design/],
    ["a complete list with nothing standard", record({ complete: ["wheel"], wheels: [{ ...record().wheels![0], availability: "optional" }] }), /at least one standard wheel/],
    ["the same wheel twice", record({ wheels: [record().wheels![0], record().wheels![0]] }), /listed twice/],
    ["a bolt pattern in another notation", record({ fitment: { boltPattern: "5/112", evidence: ["kit"] } }), /like 5x112/],
    ["a field nobody knows", { ...record(), price: 100 } as SourceRecord, /unknown field "price"/],
  ])("refuses %s", (_what, bad, why) => {
    expect(() => build([bad])).toThrow(why);
  });

  it("refuses two records for one vehicle, year and market, and allows another market", () => {
    expect(() => build([record(), record({ id: "acme:sedan:2021:us", years: [2021, 2021] })])).toThrow(/already in acme:sedan:2020:us/);
    expect(build([record(), record({ id: "acme:sedan:2020:gb", market: "GB" })]).records).toHaveLength(2);
  });

  it("refuses evidence and designs nothing uses", () => {
    expect(() => build([record()], { designs: { "wheel:five": { name: "Five" }, "wheel:six": { name: "Six" } } })).toThrow(/no vehicle offers it/);
  });

  it("makes one key of a name, whatever stands between its words", () => {
    expect(["Gloss-Black", " gloss  black ", "GLOSS/BLACK", "Glöss Black--"].map(optionSlug)).toEqual(Array(4).fill("gloss-black"));
  });

  it("reads the tire sizes makers print", () => {
    for (const size of ["285/35R23", "245/40ZR18", "P225/65R17", "LT275/70R18", "35x12.50R17LT", "37x12.5R17"]) expect(size).toMatch(TIRE);
    for (const size of ["285/35 R23", "285/35/23", "R23"]) expect(size).not.toMatch(TIRE);
  });

  it("notices a published key that went missing, unless it was retired", () => {
    const before = build(), after = build([record({ wheels: [{ ...record().wheels![0], finish: "Silver" }] })]);
    const gone = ["acme:sedan:2020:us/wheel:five~gloss-black/19/standard", "acme:wheel:five~gloss-black"];
    expect(missingKeys(before, after)).toEqual(gone);
    expect(missingKeys(before, after, new Set(gone))).toEqual([]);
    expect(publishedKeys(before).size).toBe(3);
    expect(parseGenerated(`x\nconst data: OptionsData = JSON.parse(${JSON.stringify(JSON.stringify(before))});\nexport default data;\n`)).toEqual(before);
  });
});
