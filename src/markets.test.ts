import { describe, expect, it } from "vitest";
import { getDataSources, getMakes, getModels } from "./index";
import { createMarketAnswerer, getMarketCoverage, getRowMarkets, isOfferedIn } from "./markets";
import { resolveVehicle } from "./resolve";
import { assignLines, compileMarketData, lineKey, readLineFiles, readOffers, type LineFile } from "../scripts/market-lines";
import data from "./data";
import graph from "./identity-data";

/** The first catalog row of a make (any spelling of the make) named exactly so (case ignored) in a year. */
function row(make: string, model: string, year: number) {
  const makeIds = getMakes().filter((m) => m.makeName.toUpperCase() === make).map((m) => m.makeId);
  const found = makeIds.flatMap((makeId) => getModels({ year, makeId })).find((m) => m.modelName.toUpperCase() === model.toUpperCase());
  if (!found) throw new Error(`No catalog row ${year} ${make} ${model}`);
  return { makeId: found.makeId, modelId: found.modelId, year };
}
const answer = (make: string, model: string, year: number, market: string) => isOfferedIn({ ...row(make, model, year), market });

describe("market answers", () => {
  it.each([
    ["BMW", "320I", 2020],
    ["BMW", "330I", 2024],
    ["MERCEDES-BENZ", "GLA 180", 2016],
    ["MERCEDES-BENZ", "GLC300", 2022],
    ["MERCEDES-BENZ", "GLE 350 D 4MATIC", 2021],
    ["MERCEDES-BENZ", "GLE350", 2022],
    ["LAND ROVER", "EVOQUE", 2022],
    ["LAND ROVER", "RANGE ROVER VELAR", 2022],
    ["LEXUS", "ES", 2022],
    ["AUDI", "RS 3", 2024],
    ["TOYOTA", "HILUX INVINCIBLE D-4D 4WD DCB", 2019],
    ["LEXUS", "LC 500", 2024],
    ["TOYOTA", "COROLLA", 2022],
    ["SUBARU", "CROSSTREK", 2022],
    ["MAZDA", "MAZDA2", 2015],
    ["PEUGEOT", "308 GT LINE", 2019],
  ])("lists %s %s %i in GB through its register line", (make, model, year) => {
    expect(answer(make, model, year, "GB")).toBe("listed");
  });

  it("says whether the row's own name or only its line was found", () => {
    const bmw = getRowMarkets({ ...row("BMW", "320I", 2020), markets: ["GB"] })![0];
    expect(bmw).toMatchObject({ answer: "listed", via: "line", evidence: ["uk-dft-vehicle-licensing"] });
    const corolla = getRowMarkets({ ...row("TOYOTA", "COROLLA", 2022), markets: ["GB"] })![0];
    expect(corolla.via).toBe("row");
  });

  it.each([
    ["TOYOTA", "TACOMA", 2022],
    ["TOYOTA", "SEQUOIA", 2024],
    ["NISSAN", "SENTRA", 2024],
    ["KIA", "TELLURIDE", 2024],
    ["CHEVROLET", "SUBURBAN", 2022],
    ["VOLKSWAGEN", "ATLAS", 2023],
    ["SUBARU", "ASCENT", 2022],
    ["MAZDA", "CX-50", 2024],
    ["ISUZU", "ASCENDER", 2006],
  ])("answers %s %s %i absent in GB: a reviewed make the complete UK register does not hold", (make, model, year) => {
    const [gb] = getRowMarkets({ ...row(make, model, year), markets: ["GB"] })!;
    expect(gb).toEqual({ market: "GB", answer: "absent", evidence: ["uk-dft-vehicle-licensing"] });
  });

  it("lists the 4Runner in GB: the UK register holds personally imported 4-Runners made in 2021-2023 and 2025", () => {
    expect(answer("TOYOTA", "4RUNNER", 2024, "GB")).toBe("listed");
  });

  it("answers unknown, never absent, for a make whose lines are not reviewed", () => {
    expect(answer("JEEP", "GLADIATOR", 2022, "GB")).toBe("unknown");
    expect(answer("GMC", "SIERRA", 2022, "GB")).toBe("unknown");
  });

  it("answers unknown after a register's last year: it cannot know a model launched since", () => {
    expect(answer("TOYOTA", "TACOMA", 2026, "GB")).toBe("unknown");
  });

  it("reads the Australian Green Vehicle Guide: presence only, never absence", () => {
    expect(answer("HOLDEN", "VOLT", 2013, "AU")).toBe("listed");
    expect(answer("HSV", "GTS", 2016, "AU")).toBe("listed");
    expect(answer("HOLDEN", "COMMODORE", 2015, "AU")).toBe("listed");
    expect(answer("ISUZU", "D-MAX", 2022, "AU")).toBe("listed");
    expect(getRowMarkets({ ...row("ISUZU", "D-MAX", 2022), markets: ["AU"] })![0].evidence).toContain("au-gvg");
    // A US-only pickup the guide does not hold stays unknown in Australia: the guide never answers absent.
    expect(answer("HONDA", "RIDGELINE", 2020, "AU")).toBe("unknown");
  });

  it("reads the Malaysian and New Zealand registers", () => {
    expect(answer("PERODUA", "MYVI", 2022, "MY")).toBe("listed");
    expect(answer("NISSAN", "PATROL", 2020, "NZ")).toBe("listed");
  });

  it("lists reviewed offers in their years and not before", () => {
    expect(answer("RAM", "1500", 2018, "AU")).toBe("listed");
    expect(answer("RAM", "1500", 2017, "AU")).toBe("unknown");
    expect(answer("RAM", "2500", 2016, "NZ")).toBe("listed");
    expect(answer("RAM", "3500", 2020, "AU")).toBe("unknown");
    expect(answer("RAM", "3500", 2021, "AU")).toBe("listed");
    expect(answer("TOYOTA", "TUNDRA", 2024, "AU")).toBe("listed");
    expect(answer("TOYOTA", "TUNDRA", 2023, "AU")).toBe("unknown");
    expect(answer("FORD", "F-150", 2023, "AU")).toBe("listed");
    // The Australian register lists the 2023 F-150, a year either way; the offer itself is dated from 2023.
    expect(getRowMarkets({ ...row("FORD", "F-150", 2022), markets: ["AU"] })![0].evidence).toEqual(["au-gvg"]);
    expect(answer("CHEVROLET", "SILVERADO HD", 2019, "AU")).toBe("listed");
    expect(answer("GMC", "YUKON", 2025, "NZ")).toBe("listed");
    expect(answer("GMC", "YUKON", 2024, "AU")).toBe("unknown");
    const ram = getRowMarkets({ ...row("RAM", "1500", 2022), markets: ["AU"] })![0];
    expect(ram.evidence).toEqual(["reviewed-offer:ram-1500-au"]);
  });

  it.each([
    ["FORD", "RANGER", 2019, "ford-ranger-au"],
    ["FORD", "EVEREST", 2023, "ford-everest-au"],
    ["TOYOTA", "HILUX", 2015, "toyota-hilux-au"],
    ["TOYOTA", "LANDCRUISER 70", 2024, "toyota-landcruiser-70-au"],
    ["TOYOTA", "LANDCRUISER", 2022, "toyota-landcruiser-au"],
    ["TOYOTA", "LAND CRUISER PRADO", 2018, "toyota-landcruiser-prado-au"],
    ["NISSAN", "PATROL", 2020, "nissan-patrol-au"],
    ["NISSAN", "NAVARA D40", 2012, "nissan-navara-d40-au"],
    ["VOLKSWAGEN", "AMAROK", 2018, "volkswagen-amarok-au"],
    ["ISUZU", "D-MAX", 2022, "isuzu-d-max-au"],
  ])("lists %s %s %i in AU on Australian maker evidence", (make, model, year, offer) => {
    const [au] = getRowMarkets({ ...row(make, model, year), markets: ["AU"] })!;
    expect(au.answer).toBe("listed");
    expect(au.evidence).toContain(`reviewed-offer:${offer}`);
  });

  it("lists Cypriot importer offers in their years, and not the Japanese used-import names", () => {
    expect(answer("AUDI", "A3", 2022, "CY")).toBe("listed");
    expect(answer("PEUGEOT", "308", 2019, "CY")).toBe("listed");
    expect(answer("NISSAN", "NOTE", 2017, "CY")).toBe("listed");
    expect(answer("NISSAN", "NOTE", 2018, "CY")).toBe("unknown");
    expect(answer("HONDA", "FIT", 2014, "CY")).toBe("unknown");
  });

  it("answers for every market any evidence names, sorted, and null for a row that does not exist", () => {
    const all = getRowMarkets(row("TOYOTA", "COROLLA", 2022))!;
    expect(all.map((a) => a.market)).toEqual([...all.map((a) => a.market)].sort());
    expect(all.find((a) => a.market === "US")?.answer).toBe("listed");
    expect(getRowMarkets({ makeId: -1, modelId: -1, year: 2022 })).toBeNull();
    expect(isOfferedIn({ makeId: -1, modelId: -1, year: 2022, market: "GB" })).toBe("unknown");
  });

  it("exposes coverage: reviewed makes, complete registers and offers", () => {
    const coverage = getMarketCoverage();
    const reviewed = coverage.reviewedMakes.map((m) => m.makeName.toUpperCase());
    for (const make of ["BMW", "MERCEDES-BENZ", "AUDI", "TOYOTA", "LEXUS", "LAND ROVER", "VOLKSWAGEN", "FORD", "CHEVROLET", "NISSAN", "KIA", "HYUNDAI", "HONDA"]) expect(reviewed).toContain(make);
    expect(reviewed).not.toContain("JEEP");
    expect(coverage.completeSources.map((s) => s.sourceId).sort()).toEqual(["malaysia-jpj-registrations", "nhtsa-vpic", "rdw-nl-vehicle-register", "uk-dft-vehicle-licensing"]);
    expect(coverage.offers.some((o) => o.id === "toyota-tundra-au" && o.markets.includes("AU"))).toBe(true);
    expect(coverage.markets).toEqual(expect.arrayContaining(["AU", "GB", "MY", "NL", "NZ", "US"]));
  });

  it("declares on every source which markets it proves and whether it is complete", () => {
    const sources = new Map(getDataSources().map((s) => [s.sourceId, s]));
    expect(sources.get("uk-dft-vehicle-licensing")).toMatchObject({ markets: ["GB"], complete: { yearFrom: 2000, yearTo: 2025, vehicleTypeIds: [2, 3, 7] } });
    expect(sources.get("nzta-asia-pacific-mvr")).toMatchObject({ markets: ["NZ"] });
    expect(sources.get("nzta-asia-pacific-mvr")?.complete).toBeUndefined();
    expect(sources.get("eea-co2-monitoring")?.markets).toEqual([]);
    expect(sources.get("manufacturer-reviewed")?.rowMarkets).toBe(true);
    for (const source of sources.values()) expect(Array.isArray(source.markets)).toBe(true);
  });
});

describe("dating scopes", () => {
  it.each([
    ["TESLA", "CYBERTRUCK", 2024],
    ["RIVIAN", "R1T", 2023],
    ["LUCID", "AIR", 2023],
  ])("does not list %s %s %i in GB from an identity dated against the GB and NL registers", (make, model, year) => {
    const [gb] = getRowMarkets({ ...row(make, model, year), markets: ["GB"] })!;
    expect(gb.evidence.some((e) => e.startsWith("identity:"))).toBe(false);
    expect(gb.answer).not.toBe("listed");
    // Not a reviewed make: never absent either.
    expect(gb.answer).toBe("unknown");
  });

  it("keeps register and real market evidence", () => {
    expect(answer("TESLA", "MODEL 3", 2023, "GB")).toBe("listed");
    expect(getRowMarkets({ ...row("TESLA", "MODEL 3", 2023), markets: ["GB"] })![0].evidence).toContain("uk-dft-vehicle-licensing");
    const hilux = getRowMarkets({ ...row("TOYOTA", "HILUX", 2021), markets: ["AU"] })![0];
    expect(hilux.answer).toBe("listed");
    expect(hilux.evidence.some((e) => e.startsWith("identity:toyota:hilux"))).toBe(true);
  });

  it("marks every multi-register scope in the graph as a dating scope", () => {
    for (const n of graph.identities) {
      const markets = [...(n.markets ?? [])].sort().join(",");
      if (markets === "GB,NL" || markets === "GB,NL,US") expect(n.marketBasis, n.id).toBe("registers");
    }
  });
});

describe("resolveVehicle marketEvidence", () => {
  it("marks a match on an identity with no market scope as unscoped", () => {
    const au = resolveVehicle("2024 Tesla Cybertruck", { market: "AU" });
    expect(au.status).toBe("MATCHED");
    expect(au.status === "MATCHED" && au.marketEvidence).toBe("unscoped");
    const none = resolveVehicle("2024 Tesla Cybertruck");
    expect(none.status === "MATCHED" && "marketEvidence" in none).toBe(false);
  });

  it("marks reviewed rows and market-scoped identities as scoped", () => {
    for (const query of ["2024 Tesla Cybertruck", "2023 Rivian R1T", "2023 Lucid Air"]) {
      const gb = resolveVehicle(query, { market: "GB" });
      expect(gb.status === "MATCHED" ? gb.marketEvidence : "unscoped", query).toBe("unscoped");
    }
    const navara = resolveVehicle("2012 Nissan Navara D40", { market: "AU" });
    expect(navara.status === "MATCHED" && navara.marketEvidence).toBe("scoped");
    const ranger = resolveVehicle("2019 Ford Ranger", { market: "AU", yearBasis: "catalog-year", depth: "visual" });
    expect(ranger.status === "MATCHED" && ranger.marketEvidence).toBe("scoped");
  });
});

describe("line linkage files", () => {
  const file: LineFile = {
    make: "TEST",
    review: { state: "reviewed", reviewedAt: "2026-12-02" },
    lines: [
      { line: "3 SERIES", patterns: ["^M?3[1-6][0-9][A-Z]*( |$)", "^3 SERIES"] },
      { line: "M3", patterns: ["^M3( |$)"] },
    ],
    own: { names: ["TACOMA"] },
    unknown: { patterns: ["^[0-9]{4}$"] },
  };

  it("assigns names by exact name first, then a line's pattern, then own and unknown", () => {
    const keys = ["320D", "M340I XDRIVE", "3 SERIES TOURING", "M3 COMPETITION", "TACOMA", "1500", "NEW"].map(lineKey);
    const { lineOf, own, unknown, errors } = assignLines(file, keys);
    expect(errors).toEqual([]);
    expect(Object.fromEntries(lineOf)).toEqual({ "320D": "3 SERIES", "M340I XDRIVE": "3 SERIES", "3 SERIES TOURING": "3 SERIES", "M3 COMPETITION": "M3" });
    expect([...own]).toEqual(["TACOMA"]);
    expect([...unknown]).toEqual(["1500"]);
  });

  it("refuses a name two lines claim", () => {
    const overlapping: LineFile = { ...file, lines: [...file.lines, { line: "THREE", patterns: ["^3"] }] };
    expect(assignLines(overlapping, ["320D", "TACOMA"]).errors).toEqual(["320D matches 3 SERIES and THREE"]);
  });

  it("refuses an explicit name that is not a catalog model", () => {
    const named: LineFile = { ...file, lines: [{ line: "X", names: ["NOT A MODEL"] }] };
    expect(assignLines(named, ["320D"]).errors).toContain("line X: name NOT A MODEL is not a catalog model of TEST");
  });

  it("keeps a name added after the review pending: it answers unknown, not absent", () => {
    const catalog = {
      makes: [{ make_id: 1, make_name: "TEST" }],
      modelNames: ["3 SERIES", "320D", "NEWCAR", "TACOMA"],
      // year, make, model id, name index, type, source mask (bit 0: a complete GB register)
      models: [[2020, 1, 10, 0, 2, 1], [2020, 1, 11, 1, 2, 2], [2020, 1, 12, 2, 2, 2], [2020, 1, 13, 3, 2, 2]] as [number, number, number, number, number, number][],
      sources: [
        { source_id: "gb", year_to: 2025, markets: ["GB"], complete_from: 2000, complete_to: 2025, complete_vehicle_type_ids: [2] },
        { source_id: "eu", year_to: 2025, markets: [] },
      ],
      reviewedMarkets: { sets: [], rows: [] },
    };
    const { data: markets, errors, warnings } = compileMarketData(catalog, [{ file: "test.json", content: file }], []);
    expect(errors).toEqual([]);
    expect(warnings.join()).toContain("1 names not reviewed yet");
    const answerer = createMarketAnswerer(catalog, markets, { identities: [], catalogLinks: [] });
    const gb = (modelId: number) => answerer.answer({ makeId: 1, modelId, year: 2020, markets: ["GB"] })![0];
    expect(gb(11)).toMatchObject({ answer: "listed", via: "line" });
    expect(gb(13).answer).toBe("absent");
    expect(gb(12).answer).toBe("unknown");
  });

  it("ships only valid files: every reviewed line file and offer in the repository compiles without errors", () => {
    const { errors } = compileMarketData(data as never, readLineFiles(), readOffers());
    expect(errors).toEqual([]);
  });
});
