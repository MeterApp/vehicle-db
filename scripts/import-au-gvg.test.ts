import { describe, expect, it } from "vitest";
import { buildSourceCatalog, cleanModelName, compactName, freeSourceId, currentYears, knownStem, listedName, vehicleTypeOf, type GvgVehicle } from "./import-au-gvg";
import { SOURCE_MARKETS } from "./source-markets";

const vehicle = (overrides: Partial<GvgVehicle>): GvgVehicle => ({
  make: "Ford",
  model: "Territory",
  bodyStyle: "SUV",
  vehicleClassDesc: "Medium Car",
  modelReleaseYear: 2024,
  nonCurrentOnYear: 0,
  ...overrides,
});

describe("Australian Green Vehicle Guide importer", () => {
  it("lists a model for every year from its Australian release until it stopped being current", () => {
    expect(currentYears({ modelReleaseYear: 2014, nonCurrentOnYear: 2016 }, 2026)).toEqual([2014, 2015, 2016]);
    // Marked non-current only when the guide was tidied, nine years on: not nine years of sales.
    expect(currentYears({ modelReleaseYear: 2015, nonCurrentOnYear: 2024 }, 2026)).toEqual([2015, 2016, 2017]);
    expect(currentYears({ modelReleaseYear: 2024, nonCurrentOnYear: 0 }, 2026)).toEqual([2024, 2025, 2026]);
    // Still marked current twelve years on (the McLaren 650S): three years from this entry, not twelve.
    expect(currentYears({ modelReleaseYear: 2014, nonCurrentOnYear: 0 }, 2026)).toEqual([2014, 2015, 2016]);
    expect(currentYears({ modelReleaseYear: 2027, nonCurrentOnYear: 0 }, 2026)).toEqual([]);
  });

  it("files utes, cab-chassis and vans as trucks, SUVs and people movers as MPVs", () => {
    expect(vehicleTypeOf({ bodyStyle: "Utility" }).id).toBe(3);
    expect(vehicleTypeOf({ bodyStyle: "Cab-chassis" }).id).toBe(3);
    expect(vehicleTypeOf({ bodyStyle: "Van" }).id).toBe(3);
    expect(vehicleTypeOf({ bodyStyle: "SUV" }).id).toBe(7);
    expect(vehicleTypeOf({ bodyStyle: "Wagon", vehicleClassDesc: "Large Car; People Mover" }).id).toBe(7);
    expect(vehicleTypeOf({ bodyStyle: "Hatch", vehicleClassDesc: "Small Car" }).id).toBe(2);
  });

  it("drops platform codes, but only of names the catalog does not hold", () => {
    const known = new Map([["INFINITI", new Map([["Q50", "Q50"]])], ["NISSAN", new Map([["LEAF", "LEAF"]])], ["LAND ROVER", new Map([["RANGEROVER", "RANGE ROVER"]])]]);
    for (const [make, model] of [["BMW", "G26"], ["BMW", "I01"], ["PORSCHE", "970"], ["LAMBORGHINI", "724"], ["LAND ROVER", "LY"], ["CHERY", "J11FL"]]) {
      expect(listedName(make, model, known)).toBeNull();
    }
    expect(listedName("INFINITI", "Q50", known)).toBe("Q50");
    expect(listedName("NISSAN", "ZE1 Leaf", known)).toBe("LEAF");
    expect(listedName("LAND ROVER", "L460 Range Rover LK", known)).toBe("RANGE ROVER");
    expect(listedName("BMW", "X1", known)).toBe("X1");
  });

  it("drops names that are only a specification, the make or a body style", () => {
    expect(listedName("JAECOO", "2.0T 8AT", new Map())).toBeNull();
    expect(listedName("MAHINDRA", "Mahindra", new Map())).toBeNull();
    expect(listedName("FORD", "Utility", new Map())).toBeNull();
    expect(listedName("HSV", "Clubsport R8 LPG", new Map())).toBe("CLUBSPORT R8");
    expect(listedName("HSV", "Grange LPi LPG", new Map())).toBe("GRANGE");
  });

  it("corrects the guide's misspellings and word order through the reviewed renames", () => {
    expect(listedName("KIA", "Sorrento", new Map())).toBe("SORENTO");
    expect(listedName("TOYOTA", "Prado", new Map([["TOYOTA", new Map([["LANDCRUISERPRADO", "LAND CRUISER PRADO"]])]]))).toBe("LAND CRUISER PRADO");
    expect(listedName("MERCEDES-BENZ", "Mercedes-Maybach", new Map())).toBeNull();
  });

  it("keeps Australia-only models such as the Ford Territory, one entry per year, make, model and type", () => {
    const catalog = buildSourceCatalog(
      [
        vehicle({}),
        vehicle({ model: "TERRITORY" }),
        vehicle({ make: "Toyota", model: "HiLux", bodyStyle: "Utility", modelReleaseYear: 2025 }),
        vehicle({ make: "BMW", model: "G26", bodyStyle: "Sedan" }),
      ],
      "2026-12-05",
    );
    expect(catalog.metadata.id).toBe("au-gvg");
    expect(catalog.makes.map((make) => make.make_name)).toEqual(["FORD", "TOYOTA"]);
    expect(catalog.modelNames).toEqual(["HILUX", "TERRITORY"]);
    expect(catalog.models.map((row) => [row[0], catalog.modelNames[row[3]], row[4]])).toEqual([
      [2024, "TERRITORY", 7],
      [2025, "TERRITORY", 7],
      [2025, "HILUX", 3],
      [2026, "TERRITORY", 7],
      [2026, "HILUX", 3],
    ]);
  });

  it("strips specification words, a repeated make and a dashed chassis code", () => {
    expect(cleanModelName("JAGUAR", "XF Sportbrake 2.0 Diesel")).toBe("XF SPORTBRAKE");
    expect(cleanModelName("LAND ROVER", "Velar D240 2.0L Diesel")).toBe("VELAR");
    expect(cleanModelName("LEXUS", "RX 350h (AWD)")).toBe("RX 350H");
    expect(cleanModelName("MINI", "Cooper S AWD")).toBe("COOPER S");
    expect(cleanModelName("HONDA", "Honda ZR-V")).toBe("ZR-V");
    expect(cleanModelName("BMW", "2 Series - F74")).toBe("2 SERIES");
    expect(cleanModelName("HYUNDAI", "i30 3dr")).toBe("I30");
    expect(cleanModelName("FORD", "Ranger")).toBe("RANGER");
    expect(cleanModelName("TESLA", "Model 3")).toBe("MODEL 3");
    expect(cleanModelName("CHERY", "Tiggo 4")).toBe("TIGGO 4");
    expect(cleanModelName("FORD", "Transit 4")).toBe("TRANSIT 4");
  });

  it("files a guide name under the catalog's own spelling when the guide adds words after it", () => {
    const known = new Map([["ISUZU", new Map([["DMAX", "D-MAX"], ["MUX", "MU-X"]])], ["KIA", new Map([["CERATO", "CERATO"]])]]);
    expect(knownStem("ISUZU", "D-MAX RG", known)).toBe("D-MAX");
    expect(knownStem("ISUZU", "DMAX", known)).toBe("D-MAX");
    expect(knownStem("KIA", "CERATO HATCH", known)).toBe("CERATO");
    expect(knownStem("FORD", "TERRITORY", known)).toBeNull();
    const rows = new Map([["ISUZU|DMAX|2026", [{ spelling: "D-MAX", vehicleTypeId: 3 }]]]);
    const catalog = buildSourceCatalog([vehicle({ make: "Isuzu", model: "D-MAX RG", bodyStyle: "Utility", modelReleaseYear: 2026 })], "2026-12-05", 2026, known, new Set(), rows);
    expect(catalog.modelNames).toEqual(["D-MAX"]);
  });

  it("compares names up to case, spaces and punctuation, as the market answers do", () => {
    expect(compactName("Camry")).toBe("CAMRY");
    expect(compactName("Land Cruiser Prado")).toBe(compactName("LANDCRUISER PRADO"));
    expect(compactName("D-Max")).toBe("DMAX");
  });

  it("lists a model the catalog holds only on the rows the catalog has, in their spelling and type", () => {
    const known = new Map([["CHERY", new Map([["TIGGO4PRO", "Tiggo 4 Pro"]])], ["MAZDA", new Map([["MX5", "MX-5"]])]]);
    const rows = new Map([
      ["CHERY|TIGGO4PRO|2024", [{ spelling: "Tiggo 4 Pro", vehicleTypeId: 2 }]],
      ["MAZDA|MX5|2024", [{ spelling: "MX-5", vehicleTypeId: 2 }, { spelling: "MX 5", vehicleTypeId: 2 }]],
    ]);
    const catalog = buildSourceCatalog(
      [
        vehicle({ make: "Chery", model: "Tiggo 4 Pro", bodyStyle: "SUV", modelReleaseYear: 2024 }),
        vehicle({ make: "Mazda", model: "MX-5", bodyStyle: "Convertible", modelReleaseYear: 2024 }),
        vehicle({ make: "Ford", model: "Territory", bodyStyle: "SUV", modelReleaseYear: 2024 }),
      ],
      "2026-12-05",
      2026,
      known,
      new Set(),
      rows,
    );
    const listed = catalog.models.map((row) => `${row[0]} ${catalog.modelNames[row[3]]} t${row[4]}`).sort();
    // The SUV joins the catalog's passenger-car row; 2025 and 2026, which the catalog lacks, are not added.
    expect(listed).toContain("2024 Tiggo 4 Pro t2");
    expect(listed.filter((row) => row.includes("Tiggo"))).toEqual(["2024 Tiggo 4 Pro t2"]);
    // The catalog's own first spelling, never a new one.
    expect(listed.filter((row) => row.includes("MX"))).toEqual(["2024 MX-5 t2"]);
    // A name the catalog lacks is listed in every year the guide shows it.
    expect(listed.filter((row) => row.includes("TERRITORY"))).toEqual(["2024 TERRITORY t7", "2025 TERRITORY t7", "2026 TERRITORY t7"]);
  });

  it("salts a model ID that would land on one another source already uses", () => {
    const plain = buildSourceCatalog([vehicle({ make: "Zeekr", model: "X" })], "2026-12-05").models[0][2];
    const salted = buildSourceCatalog([vehicle({ make: "Zeekr", model: "X" })], "2026-12-05", 2026, new Map(), new Set([plain])).models[0][2];
    expect(salted).not.toBe(plain);
    expect(freeSourceId("au-gvg:model:ZEEKR:X", new Set([plain]))).toBe(salted);
  });

  it("proves presence in Australia only, never absence", () => {
    expect(SOURCE_MARKETS["au-gvg"].markets).toEqual(["AU"]);
    expect(SOURCE_MARKETS["au-gvg"].complete).toBeUndefined();
  });
});
