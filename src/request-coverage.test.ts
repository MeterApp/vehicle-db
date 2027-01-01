import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { resolveVehicle } from "./resolve";
import { searchVehicles } from "./search";
import { getAvailableYears, getModels } from "./index";
import graph from "./identity-data";
import { evaluateVisualCompatibility } from "./identity";

const india = { market: "IN", yearBasis: "catalog-year" as const };
test("reviewed brand names keep catalog IDs and require their market in the resolver", () => {
  const canonical = resolveVehicle("2025 Hero Splendor Plus", india);
  const expanded = resolveVehicle("2025 Hero MotoCorp Splendor Plus", india);
  expect(expanded.status).toBe("MATCHED");
  expect(expanded).toEqual(canonical);
  expect(resolveVehicle("2025 Hero MotoCorp Splendor Plus", { ...india, market: "VN" }).status).not.toBe("MATCHED");
  const short = searchVehicles("2025 maruti ciaz", { fuzzy: false }).find(r => r.kind === "model");
  const long = searchVehicles("2025 maruti suzuki ciaz", { fuzzy: false }).find(r => r.kind === "model");
  expect(long).toMatchObject({ makeId: 3233934283, modelName: "Ciaz", matchKind: "exact" });
  expect(long).toEqual(short);
  expect(resolveVehicle("2025 Maruti Suzuki Ciaz", india).status).toBe("MATCHED");
});

test("category labels and unknown suffixes are never discarded to find a nearby vehicle", () => {
  for (const query of ["2025 Honda Scooters Activa 125", "2025 Honda Motorcycles CB350", "2025 Tata Commercial Ace"]) {
    expect(resolveVehicle(query, india).status).not.toBe("MATCHED");
  }
  for (const query of ["2025 TVS Jupiter", "2025 Honda Shine", "2025 Hero Xpulse 200", "2026 Yamaha RayZR", "2026 Ashok Leyland Partner", "2025 Ashok Leyland AVTR"]) {
    expect(resolveVehicle(query, india).status).not.toBe("MATCHED");
  }
  expect(resolveVehicle("2025 Honda Activa 125", india).status).toBe("MATCHED");
  expect(resolveVehicle("2025 TVS Jupiter 125", india).status).toBe("MATCHED");
  expect(resolveVehicle("2026 Ashok Leyland Partner 6 Tyre", india).status).toBe("MATCHED");
});

test("a dated catalog or family record never becomes a model-year or visual match", () => {
  expect(resolveVehicle("2025 Honda Amaze", { ...india, depth: "generation" }).status).toBe("AMBIGUOUS");
  expect(resolveVehicle("2025 Honda Amaze 3rd Generation", { ...india, depth: "generation" }).status).toBe("MATCHED");
  for (const query of ["2026 Ather 450X", "2025 Tata Nexon", "2025 TVS Apache RR 310", "2026 Eicher Pro 6042"]) {
    expect(resolveVehicle(query, { ...india, yearBasis: "model-year" }).status).not.toBe("MATCHED");
    expect(resolveVehicle(query, { ...india, depth: "visual" }).status).not.toBe("MATCHED");
  }
  expect(resolveVehicle("2026 Tata Nexon.ev", india).status).toBe("MATCHED");
  expect(resolveVehicle("2025 Honda SP 125", { market: "IN", depth: "visual" }).status).toBe("GENERATION_UNRESOLVED");
  expect(resolveVehicle("2028 Bentley Torcal", { market: "US" }).status).not.toBe("MATCHED");
  expect(resolveVehicle("2026 Bentley Torcal", { market: "US", yearBasis: "catalog-year" }).status).toBe("MATCHED");
  expect(resolveVehicle("2026 Bentley Torcal S", { market: "US", yearBasis: "catalog-year" }).status).not.toBe("MATCHED");
});

test("F Sport and Peak editions retain distinct market, year, specification and exterior identities", () => {
  const usa = resolveVehicle("2022 Lexus LX 600 F Sport", { market: "US", depth: "visual" });
  const vn = resolveVehicle("2026 Lexus LX 600 F Sport", { market: "VN", yearBasis: "catalog-year", depth: "visual" });
  const peak = resolveVehicle("2019 Lexus LX 570 Peak Edition", { market: "CN", depth: "visual" });
  for (const r of [usa, vn, peak]) {
    expect(r.status).toBe("MATCHED");
    if (r.status === "MATCHED") {
      expect(r.selection.lineage.specification).toBeDefined();
      expect(r.selection.catalogSelections).toHaveLength(1);
      expect(r.selection.visualIdentityIds).toHaveLength(1);
    }
  }
  expect(resolveVehicle("2022 Lexus LX 600 F Sport", { market: "VN", depth: "visual" }).status).not.toBe("MATCHED");
  expect(resolveVehicle("2019 Lexus LX 570 Peak Edition", { market: "VN", depth: "visual" }).status).not.toBe("MATCHED");
  expect(resolveVehicle("2021 Lexus LX 570 Peak Edition", { market: "CN", depth: "visual" }).status).toBe("YEAR_UNVERIFIED");
  expect(resolveVehicle("Lexus LX 600 F Sport", { market: "VN", depth: "visual" }).status).not.toBe("MATCHED");
  if (usa.status === "MATCHED" && vn.status === "MATCHED") {
    expect(usa.selection.visualIdentityIds).not.toEqual(vn.selection.visualIdentityIds);
    expect(evaluateVisualCompatibility(graph.visualCompatibility, usa.selection.visualIdentityIds[0], vn.selection.visualIdentityIds[0], { year: 2026, market: "VN", yearBasis: "catalog-year" })).toBe("unknown");
  }
});

test("G60 exact generation phrase links the existing sedan ID without substituting another generation", () => {
  const r = resolveVehicle("2024 BMW 5 Series G60", { market: "US" });
  expect(r.status).toBe("MATCHED");
  if (r.status === "MATCHED") {
    expect(r.selection.lineage.generation).toBe("bmw:5:g60");
    expect(r.selection.catalogSelections.map(s => s.modelId)).toEqual([1241822597]);
  }
  expect(resolveVehicle("2023 BMW 5 Series G60", { market: "US" }).status).toBe("YEAR_UNVERIFIED");
  expect(resolveVehicle("2024 BMW 5 Series G30", { market: "US" }).status).not.toBe("MATCHED");
  expect(resolveVehicle("2022 Honda Accord 260 Turbo", { market: "VN", depth: "visual" }).status).not.toBe("MATCHED");
});

test("UK estate derivatives are distinct models and never replace the parent nameplate", () => {
  const exact = (query: string) => searchVehicles(query, { fuzzy: false }).find(r => r.kind === "model");
  expect(exact("2008 BMW 3 Series Touring")).toMatchObject({ makeName: "BMW", modelName: "3 SERIES TOURING", matchKind: "exact" });
  expect(exact("2006 BMW 5 Series Touring")).toMatchObject({ makeName: "BMW", modelName: "5 SERIES TOURING", matchKind: "exact" });
  expect(exact("2009 Kia Ceed SW")).toMatchObject({ makeName: "KIA", modelName: "CEED SW", matchKind: "exact" });
  expect(exact("2003 Rover 75 Tourer")).toMatchObject({ makeName: "ROVER", modelName: "75 TOURER", matchKind: "exact" });
  expect(exact("2004 Peugeot 206 SW")).toMatchObject({ makeName: "PEUGEOT", modelName: "206 SW", matchKind: "exact" });
  expect(exact("2020 Peugeot 308 SW")).toMatchObject({ makeName: "PEUGEOT", modelName: "308 SW", matchKind: "exact" });
  expect(exact("2022 Peugeot 508 SW")).toMatchObject({ makeName: "PEUGEOT", modelName: "508 SW", matchKind: "exact" });
  expect(exact("2008 BMW 3 Series")?.modelName).toBe("3 SERIES");
  expect(exact("2020 Peugeot 308")?.modelName).toBe("308");
  expect(exact("2022 Peugeot 508")?.modelName).toBe("508");
  expect(exact("2011 Kia Ceed")?.modelName).not.toBe("CEED SW");
});

test("U.S. EPA estate derivatives are distinct models and never replace the parent nameplate", () => {
  const exact = (query: string) => searchVehicles(query, { fuzzy: false }).find(r => r.kind === "model");
  const cases: [string, string, string][] = [
    ["2012 Cadillac CTS Wagon", "CADILLAC", "CTS Wagon"],
    ["2004 Ford Focus Station Wagon", "FORD", "Focus Station Wagon"],
    ["2007 Jaguar X-Type Sport Brake", "JAGUAR", "X-Type Sport Brake"],
    ["2006 Mazda 6 Sport Wagon", "MAZDA", "6 Sport Wagon"],
    ["2004 Mercedes-Benz C-Class Wagon", "MERCEDES-BENZ", "C-Class Wagon"],
    ["2003 Saab 9-5 Wagon", "SAAB", "9-5 Wagon"],
    ["2008 Saab 9-5 SportCombi", "SAAB", "9-5 SportCombi"],
    ["2005 Subaru Legacy Wagon", "SUBARU", "Legacy Wagon"],
  ];
  for (const [query, makeName, modelName] of cases) {
    const hit = exact(query);
    expect(hit, query).toMatchObject({ makeName, matchKind: "exact" });
    expect(hit?.modelName.toUpperCase(), query).toBe(modelName.toUpperCase());
  }
  expect(exact("2012 Cadillac CTS")?.modelName.toUpperCase()).toBe("CTS");
  expect(exact("2004 Ford Focus")?.modelName.toUpperCase()).toBe("FOCUS");
  expect(exact("2005 Subaru Legacy")?.modelName.toUpperCase()).toBe("LEGACY");
  expect(exact("2005 Subaru Impreza Wagon")?.modelName.toUpperCase()).not.toBe("IMPREZA WAGON");
});

test("U.S. EPA BMW 2 Series and Mercedes-Benz C-Class convertibles keep their exact names in observed model years only", () => {
  const exact = (query: string) => searchVehicles(query, { fuzzy: false }).find(r => r.kind === "model");
  const cases: [string, string, string][] = [
    ["2019 BMW 230i Convertible", "BMW", "230i Convertible"],
    ["2017 BMW 230i xDrive Convertible", "BMW", "230i xDrive Convertible"],
    ["2021 BMW M240i Convertible", "BMW", "M240i Convertible"],
    ["2016 BMW 228i Convertible", "BMW", "228i Convertible"],
    ["2016 BMW M235i xDrive Convertible", "BMW", "M235i xDrive Convertible"],
    ["2020 Mercedes-Benz AMG C43 4matic Convertible", "MERCEDES-BENZ", "AMG C43 4matic Convertible"],
    ["2021 Mercedes-Benz AMG C63 Convertible", "MERCEDES-BENZ", "AMG C63 Convertible"],
    ["2021 Mercedes-Benz AMG C63 S Convertible", "MERCEDES-BENZ", "AMG C63 S Convertible"],
    ["2019 Mercedes-Benz C300 Convertible", "MERCEDES-BENZ", "C300 Convertible"],
    ["2023 Mercedes-Benz AMG C63 S Convertible", "MERCEDES-BENZ", "AMG C63 S Convertible"],
  ];
  for (const [query, makeName, modelName] of cases) {
    const hit = exact(query);
    expect(hit, query).toMatchObject({ makeName, matchKind: "exact" });
    expect(hit?.modelName.toUpperCase(), query).toBe(modelName.toUpperCase());
  }
  // Years without an EPA record for the exact name are not published.
  for (const query of ["2022 BMW 230i Convertible", "2014 BMW 228i Convertible", "2022 Mercedes-Benz AMG C63 Convertible", "2022 Mercedes-Benz AMG C63 S Convertible", "2016 Mercedes-Benz C300 Convertible"]) {
    expect(exact(query)?.modelName.toUpperCase() ?? "", query).not.toMatch(/CONVERTIBLE$/);
  }
  // The coupe/sedan parents keep their own selections.
  expect(exact("2019 BMW 230i")?.modelName.toUpperCase()).toBe("230I");
  expect(exact("2021 Mercedes-Benz AMG C 63")?.modelName.toUpperCase()).toBe("AMG C 63");
  expect(exact("2020 Mercedes-Benz AMG C 43")?.modelName.toUpperCase()).toBe("AMG C 43");
});

test("U.S. EPA body derivatives publish exactly their observed EPA years before the regular window", () => {
  const observed = JSON.parse(readFileSync(new URL("../data/evidence/fueleconomy-us-body-derivatives-observed.json", import.meta.url), "utf8")) as { derivatives: { make: string; model: string; years: number[] }[] };
  const published = new Map<string, Set<number>>();
  for (const year of getAvailableYears()) {
    if (year >= 2022) continue;
    for (const row of getModels({ year, sourceId: "fueleconomy-us" })) {
      const key = `${row.makeName}|${row.modelName}`.toUpperCase();
      published.set(key, (published.get(key) ?? new Set()).add(year));
    }
  }
  for (const d of observed.derivatives) {
    const key = `${d.make}|${d.model}`.toUpperCase();
    expect([...(published.get(key) ?? [])].sort((a, b) => a - b), key).toEqual(d.years.filter(y => y < 2022));
    published.delete(key);
  }
  // Before 2022 the EPA source publishes nothing but the reviewed derivatives.
  expect([...published.keys()]).toEqual([]);
});

test("dated German estate observations preserve years and parent selections", () => {
  for (const model of ["Fabia Combi", "Superb Combi"]) {
    for (const year of [2015, 2016]) {
      const hit = searchVehicles(`${year} Skoda ${model}`, { fuzzy: false }).find(r => r.kind === "model");
      expect(hit).toMatchObject({ makeId: 100105, modelName: model, matchKind: "exact", years: [year] });
      expect(hit?.sourceIds).toContain("manufacturer-reviewed-catalog");
    }
    const outOfScope = searchVehicles(`2009 Skoda ${model}`, { fuzzy: false, sourceId: "manufacturer-reviewed-catalog" }).find(r => r.kind === "model");
    expect(outOfScope?.years ?? []).not.toContain(2009);
  }
  for (const model of ["Fabia", "Superb"]) {
    const parent = searchVehicles(`2016 Skoda ${model}`, { fuzzy: false }).find(r => r.kind === "model");
    expect(parent?.modelName.toUpperCase()).toBe(model.toUpperCase());
  }
});

test("U.S. EPA E-Class wagons are a distinct estate model only in observed EPA years", () => {
  const exact = (query: string) => searchVehicles(query, { fuzzy: false }).find(r => r.kind === "model");
  for (const year of [1994, 2003, 2008, 2015, 2019, 2026]) {
    const hit = exact(`${year} Mercedes-Benz E-Class Wagon`);
    expect(hit, String(year)).toMatchObject({ makeName: "MERCEDES-BENZ", matchKind: "exact" });
    expect(hit?.modelName.toUpperCase(), String(year)).toBe("E-CLASS WAGON");
  }
  for (const year of [2010, 2022]) expect(exact(`${year} Mercedes-Benz E-Class Wagon`)?.modelName.toUpperCase()).not.toBe("E-CLASS WAGON");
  expect(exact("2015 Mercedes-Benz E-Class")?.modelName.toUpperCase()).not.toBe("E-CLASS WAGON");
  expect(exact("2004 Mercedes-Benz C-Class Wagon")?.modelName.toUpperCase()).toBe("C-CLASS WAGON");
});

test("dated German Octavia Combi observations fill estate years without replacing the parent", () => {
  for (const year of [2012, 2013, 2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2024, 2026]) {
    const hit = searchVehicles(`${year} Skoda Octavia Combi`, { fuzzy: false }).find(r => r.kind === "model");
    expect(hit).toMatchObject({ makeId: 100105, matchKind: "exact" });
    expect(hit?.modelName.toUpperCase()).toBe("OCTAVIA COMBI");
    expect(hit?.years).toContain(year);
  }
  const reviewed = searchVehicles("2012 Skoda Octavia Combi", { fuzzy: false, sourceId: "manufacturer-reviewed-catalog" }).find(r => r.kind === "model");
  expect(reviewed?.years ?? []).not.toContain(2023);
  expect(reviewed?.years ?? []).not.toContain(2025);
  const parent = searchVehicles("2018 Skoda Octavia", { fuzzy: false }).find(r => r.kind === "model");
  expect(parent?.modelName.toUpperCase()).toBe("OCTAVIA");
});

test("dated German Superb Combi and Fabia Combi observations fill estate years without replacing the parents", () => {
  const cases: Array<[string, string, number[]]> = [
    ["Superb Combi", "SUPERB COMBI", [2010, 2011, 2012, 2013, 2014, 2017, 2018, 2019, 2020, 2021, 2022, 2024, 2025, 2026]],
    ["Fabia Combi", "FABIA COMBI", [2008, 2010, 2011, 2012, 2017, 2018, 2019, 2020]],
  ];
  for (const [model, name, years] of cases) {
    for (const year of years) {
      const hit = searchVehicles(`${year} Skoda ${model}`, { fuzzy: false }).find(r => r.kind === "model");
      expect(hit).toMatchObject({ makeId: 100105, matchKind: "exact" });
      expect(hit?.modelName.toUpperCase()).toBe(name);
      expect(hit?.years).toContain(year);
    }
  }
  // Years without a dated German release stay unclaimed by the reviewed source:
  // the Superb Combi launched in Germany in January 2010, and no 2021 Fabia Combi release was found.
  const superb = searchVehicles("2012 Skoda Superb Combi", { fuzzy: false, sourceId: "manufacturer-reviewed-catalog" }).find(r => r.kind === "model");
  expect(superb?.years ?? []).not.toContain(2009);
  expect(superb?.years ?? []).not.toContain(2023);
  const fabia = searchVehicles("2012 Skoda Fabia Combi", { fuzzy: false, sourceId: "manufacturer-reviewed-catalog" }).find(r => r.kind === "model");
  expect(fabia?.years ?? []).not.toContain(2021);
  expect(searchVehicles("2019 Skoda Superb", { fuzzy: false }).find(r => r.kind === "model")?.modelName.toUpperCase()).toBe("SUPERB");
  expect(searchVehicles("2018 Skoda Fabia", { fuzzy: false }).find(r => r.kind === "model")?.modelName.toUpperCase()).toBe("FABIA");
});

test("dated UK Toyota Touring Sports observations fill estate years without replacing the parents", () => {
  const cases: Array<[string, string, number[]]> = [
    ["Auris Touring Sports", "AURIS TOURING SPORTS", [2013, 2014, 2015, 2016, 2017, 2018]],
    ["Avensis Touring Sports", "AVENSIS TOURING SPORTS", [2015, 2016, 2017, 2018]],
    ["Corolla Touring Sports", "COROLLA TOURING SPORTS", [2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026]],
  ];
  for (const [model, name, years] of cases) {
    for (const year of years) {
      const hit = searchVehicles(`${year} Toyota ${model}`, { fuzzy: false }).find(r => r.kind === "model");
      expect(hit).toMatchObject({ makeId: 448, matchKind: "exact" });
      expect(hit?.modelName.toUpperCase()).toBe(name);
      expect(hit?.years).toContain(year);
    }
  }
  // Toyota GB sold the Avensis estate as the Tourer until the 2015 facelift. The car left sale in 2018.
  const avensis = searchVehicles("2015 Toyota Avensis Touring Sports", { fuzzy: false, sourceId: "manufacturer-reviewed-catalog" }).find(r => r.kind === "model");
  for (const year of [2012, 2013, 2014, 2019]) expect(avensis?.years ?? []).not.toContain(year);
  const auris = searchVehicles("2015 Toyota Auris Touring Sports", { fuzzy: false, sourceId: "manufacturer-reviewed-catalog" }).find(r => r.kind === "model");
  expect(auris?.years ?? []).not.toContain(2012);
  for (const [query, name] of [["2015 Toyota Auris", "AURIS"], ["2015 Toyota Avensis", "AVENSIS"], ["2020 Toyota Corolla", "COROLLA"]]) {
    expect(searchVehicles(query, { fuzzy: false }).find(r => r.kind === "model")?.modelName.toUpperCase()).toBe(name);
  }
});

test("dated UK Ford Focus and Mondeo estate observations fill estate years without replacing the parents", () => {
  const cases: Array<[string, string, number[]]> = [
    ["Focus Estate", "FOCUS ESTATE", [2009, 2010, 2011, 2012, 2013, 2014, 2015]],
    ["Mondeo Estate", "MONDEO ESTATE", [2006, 2007, 2008, 2009, 2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022]],
  ];
  for (const [model, name, years] of cases) {
    for (const year of years) {
      const hit = searchVehicles(`${year} Ford ${model}`, { fuzzy: false }).find(r => r.kind === "model");
      expect(hit).toMatchObject({ makeId: 460, matchKind: "exact" });
      expect(hit?.modelName.toUpperCase()).toBe(name);
      expect(hit?.years).toContain(year);
    }
  }
  // Only dated Ford of Britain pages that name the estate count (releases, and the
  // Motability offers with their own application windows for Focus Estate 2012-2014
  // and Mondeo Estate 2014). Years with only a pan-European "wagon" release, a
  // reveal, or no dated UK page stay unclaimed.
  const focus = searchVehicles("2011 Ford Focus Estate", { fuzzy: false, sourceId: "manufacturer-reviewed-catalog" }).find(r => r.kind === "model");
  for (const year of [2008, 2016, 2018, 2020, 2024]) expect(focus?.years ?? []).not.toContain(year);
  const mondeo = searchVehicles("2011 Ford Mondeo Estate", { fuzzy: false, sourceId: "manufacturer-reviewed-catalog" }).find(r => r.kind === "model");
  for (const year of [2005, 2023]) expect(mondeo?.years ?? []).not.toContain(year);
  // The U.S. EPA Focus Station Wagon stays its own model.
  expect(searchVehicles("2005 Ford Focus Station Wagon", { fuzzy: false }).find(r => r.kind === "model")?.modelName.toUpperCase()).toBe("FOCUS STATION WAGON");
  for (const [query, name] of [["2016 Ford Focus", "FOCUS"], ["2010 Ford Mondeo", "MONDEO"]]) {
    expect(searchVehicles(query, { fuzzy: false }).find(r => r.kind === "model")?.modelName.toUpperCase()).toBe(name);
  }
});

test("dated UK Mercedes-Benz C-Class Estate observations fill estate years without replacing the parents", () => {
  const years = [2006, 2010, 2011, 2014, 2015, 2016, 2017, 2018, 2019, 2021, 2023, 2025, 2026];
  for (const year of years) {
    const hit = searchVehicles(`${year} Mercedes-Benz C-Class Estate`, { fuzzy: false }).find(r => r.kind === "model");
    expect(hit).toMatchObject({ makeId: 449, matchKind: "exact" });
    expect(hit?.modelName.toUpperCase()).toBe("C-CLASS ESTATE");
    expect(hit?.years).toContain(year);
  }
  // Only dated Mercedes-Benz UK price lists and releases that name the estate
  // count. Years without one stay unclaimed rather than inferred from neighbours.
  for (const year of [2005, 2007, 2008, 2009, 2012, 2013, 2020, 2022, 2024]) {
    const hits = searchVehicles(`${year} Mercedes-Benz C-Class Estate`, { fuzzy: false, sourceId: "manufacturer-reviewed-catalog" });
    expect(hits.some(r => r.kind === "model" && r.modelName.toUpperCase() === "C-CLASS ESTATE" && (r.years ?? []).includes(year))).toBe(false);
  }
  // The U.S. EPA C-Class Wagon stays its own model, and the parent keeps its first selection.
  expect(searchVehicles("2004 Mercedes-Benz C-Class Wagon", { fuzzy: false }).find(r => r.kind === "model")?.modelName.toUpperCase()).toBe("C-CLASS WAGON");
  // The licensed passenger car leads the UK register's few C CLASS goods vehicles and buses of the same name.
  expect(searchVehicles("2016 Mercedes-Benz C-Class", { fuzzy: false }).find(r => r.kind === "model")).toMatchObject({ modelName: "C-Class", vehicleTypeName: "Passenger Car" });
});

test("dated South African JAC X200 bodies and electric twin stay separate catalog vehicles", () => {
  const za = { market: "ZA", yearBasis: "catalog-year" as const };
  for (const name of ["X200 Single Cab", "X200 Double Cab", "X200 EV"]) {
    const hit = searchVehicles(`2026 JAC ${name}`, { fuzzy: false }).find(r => r.kind === "model");
    expect(hit).toMatchObject({ makeId: 3336793959, matchKind: "exact", vehicleTypeId: 3 });
    expect(hit?.modelName.toUpperCase()).toBe(name.toUpperCase());
    expect(hit?.years).toEqual([2026]);
  }
  // Only the current official JAC Motors SA pages and its 2026-10-09 release
  // establish these; earlier years are not inferred from the 2017 launch.
  expect(searchVehicles("2025 JAC X200 Double Cab", { fuzzy: false }).some(r => r.kind === "model" && (r.years ?? []).includes(2025))).toBe(false);
  // A bare family name never resolves to one body or to the electric twin.
  expect(resolveVehicle("2026 JAC X200", za).status).not.toBe("MATCHED");
  // Existing JAC T-Series selections are unchanged.
  expect(searchVehicles("2026 JAC T9", { fuzzy: false }).find(r => r.kind === "model")?.modelName).toBe("T9");
});

test("dated Mexican Hyundai Grand i10 hatchback and sedan years stay separate from the i10", () => {
  for (const [name, years] of [["Grand i10", [2014, 2026]], ["Grand i10 Sedan", [2014, 2026]]] as const) {
    for (const year of [years[0], 2020, years[1]]) {
      const hit = searchVehicles(`${year} Hyundai ${name}`, { fuzzy: false }).find(r => r.kind === "model");
      expect(hit).toMatchObject({ makeId: 498, matchKind: "exact", vehicleTypeId: 2 });
      expect(hit?.modelName).toBe(name);
    }
  }
  // INEGI reports no Mexican Grand i10 sales before 2014; no earlier year is inferred from the 2013 Indian launch.
  expect(searchVehicles("2013 Hyundai Grand i10", { fuzzy: false }).some(r => r.kind === "model" && r.modelName === "Grand i10")).toBe(false);
  // The European i10 is unchanged and never becomes a Grand i10.
  expect(searchVehicles("2020 Hyundai i10", { fuzzy: false }).find(r => r.kind === "model")?.modelName.toUpperCase()).toBe("I10");
});

test("dated Turkish C-Elysee, Taliant and Symbol price-list years fill catalog gaps without unsold years", () => {
  const cases = [["Citroen", "C-Elysee", [2023, 2024]], ["Renault", "Taliant", [2021, 2022, 2023, 2024, 2025]], ["Renault", "Symbol", [2021]]] as const;
  for (const [make, name, years] of cases) {
    for (const year of years) {
      const hit = searchVehicles(`${year} ${make} ${name}`, { fuzzy: false }).find(r => r.kind === "model");
      expect(hit).toMatchObject({ matchKind: "exact", vehicleTypeId: 2 });
      expect(hit?.modelName.toUpperCase()).toBe(name.toUpperCase());
      expect(hit?.years).toContain(year);
    }
  }
  // Official Turkish price lists drop the C-Elysee after model year 2024, the Taliant after March 2025
  // and the Symbol in mid-2021; those later years stay unclaimed rather than inferred.
  for (const [make, name, year] of [["Citroen", "C-Elysee", 2025], ["Citroen", "C-Elysee", 2026], ["Renault", "Taliant", 2026], ["Renault", "Taliant", 2020], ["Renault", "Symbol", 2022]] as const) {
    const hits = searchVehicles(`${year} ${make} ${name}`, { fuzzy: false, sourceId: "manufacturer-reviewed-catalog" });
    expect(hits.some(r => r.kind === "model" && r.modelName.toUpperCase() === name.toUpperCase() && (r.years ?? []).includes(year))).toBe(false);
  }
  // The Taliant is listed only under Renault: no Dacia Taliant is invented.
  expect(searchVehicles("2025 Dacia Taliant", { fuzzy: false }).some(r => r.kind === "model" && r.modelName.toUpperCase() === "TALIANT")).toBe(false);
  // Earlier C-Elysee years from the EU register keep their rows.
  const eu = searchVehicles("2022 Citroen C-Elysee", { fuzzy: false }).find(r => r.kind === "model");
  expect(eu?.modelName.toUpperCase()).toBe("C-ELYSEE");
  expect(eu?.sourceIds).toContain("eea-co2-monitoring");
});

test("dated Russian Chery Tiggo 4 and Tiggo 4 Pro price-list years fill catalog gaps without unsourced years", () => {
  const cases = [["Tiggo 4", [2019, 2020, 2021, 2022, 2023, 2024, 2025]], ["Tiggo 4 Pro", [2022, 2023, 2024, 2025, 2026]]] as const;
  for (const [name, years] of cases) {
    for (const year of years) {
      const hit = searchVehicles(`${year} Chery ${name}`, { fuzzy: false }).find(r => r.kind === "model");
      expect(hit).toMatchObject({ matchKind: "exact", vehicleTypeId: 2 });
      expect(hit?.modelName.toUpperCase()).toBe(name.toUpperCase());
      expect(hit?.years).toContain(year);
    }
  }
  // The Tiggo 4 Pro is first offered by Chery Russia in 2022, and no 2026 plain Tiggo 4 is listed yet.
  for (const [name, year] of [["Tiggo 4 Pro", 2021], ["Tiggo 4", 2026], ["Tiggo 4", 2018]] as const) {
    const hits = searchVehicles(`${year} Chery ${name}`, { fuzzy: false, sourceId: "manufacturer-reviewed-catalog" });
    expect(hits.some(r => r.kind === "model" && r.modelName.toUpperCase() === name.toUpperCase() && (r.years ?? []).includes(year))).toBe(false);
  }
  // The new Pro years join the existing NZTA Tiggo 4 Pro instead of creating a second model, and the
  // European Tiggo 4 Hybrid stays a separate vehicle.
  const pro2024 = searchVehicles("2024 Chery Tiggo 4 Pro", { fuzzy: false }).find(r => r.kind === "model");
  const pro2025 = searchVehicles("2025 Chery Tiggo 4 Pro", { fuzzy: false }).find(r => r.kind === "model");
  expect(pro2024?.sourceIds).toContain("manufacturer-reviewed-catalog");
  expect(pro2025?.sourceIds).toContain("nzta-asia-pacific-mvr");
  const pros = searchVehicles("Chery Tiggo 4 Pro", { fuzzy: false }).filter(r => r.kind === "model" && r.modelName.toUpperCase() === "TIGGO 4 PRO");
  expect(pros).toHaveLength(1);
  expect(pros[0]?.years).toEqual(expect.arrayContaining([2022, 2023, 2024, 2025, 2026]));
  expect(Math.min(...(pros[0]?.years ?? []))).toBe(2022);
  const hybrid = searchVehicles("2025 Chery Tiggo 4 Hybrid", { fuzzy: false }).find(r => r.kind === "model");
  expect(hybrid?.modelName.toUpperCase()).toBe("TIGGO 4 HYBRID");
  expect(hybrid?.sourceIds).not.toContain("manufacturer-reviewed-catalog");
});

test("dated Fiat UK Tipo Station Wagon pages add the estate without replacing the Tipo", () => {
  for (const year of [2016, 2017, 2018, 2019, 2020, 2021, 2022]) {
    const hit = searchVehicles(`${year} Fiat Tipo Station Wagon`, { fuzzy: false }).find(r => r.kind === "model");
    expect(hit).toMatchObject({ makeId: 492, matchKind: "exact" });
    expect(hit?.modelName.toUpperCase()).toBe("TIPO STATION WAGON");
    expect(hit?.years).toContain(year);
  }
  // Only years with a dated official UK page count.
  const wagon = searchVehicles("2018 Fiat Tipo Station Wagon", { fuzzy: false, sourceId: "manufacturer-reviewed-catalog" }).find(r => r.kind === "model");
  for (const year of [2015, 2023, 2024]) expect(wagon?.years ?? []).not.toContain(year);
  expect(searchVehicles("2018 Fiat Tipo", { fuzzy: false }).find(r => r.kind === "model")?.modelName.toUpperCase()).toBe("TIPO");
});

test("dated Fiat Türkiye Egea pages add the 2026 Tipo for Turkey without changing earlier years", () => {
  const tipo2025 = searchVehicles("2025 Fiat Tipo", { fuzzy: false }).find(r => r.kind === "model");
  const tipo2026 = searchVehicles("2026 Fiat Tipo", { fuzzy: false }).find(r => r.kind === "model");
  expect(tipo2026).toMatchObject({ makeId: 492, matchKind: "exact" });
  expect(tipo2026?.modelName.toUpperCase()).toBe("TIPO");
  expect(tipo2026?.years).toContain(2026);
  // Reviewed catalog rows carry their own per-source model ID (as for the C-Elysee); 2025 keeps its register rows.
  expect(tipo2025?.modelName.toUpperCase()).toBe("TIPO");
  expect(tipo2025?.sourceIds).not.toContain("manufacturer-reviewed-catalog");
  // Only the dated 2026 Turkish pages count: no 2027. The Egea Cross is its own model, never the Tipo.
  const reviewed = searchVehicles("2026 Fiat Tipo", { fuzzy: false, sourceId: "manufacturer-reviewed-catalog" }).find(r => r.kind === "model");
  expect(reviewed?.years).toEqual([2026]);
  expect(searchVehicles("2027 Fiat Tipo", { fuzzy: false }).find(r => r.kind === "model")?.years ?? []).not.toContain(2027);
  const cross = searchVehicles("2026 Fiat Egea Cross", { fuzzy: false }).find(r => r.kind === "model");
  expect(cross).toMatchObject({ makeId: 492, modelName: "Egea Cross", matchKind: "exact" });
});

test("Tacoma and Tundra cabs, the Egea Cross bodies and Renault Korea's cars keep to the years their sources date", () => {
  const years = (make: string, model: string) =>
    getAvailableYears().filter(year => getModels({ year }).some(r => r.makeName.toUpperCase() === make && r.modelName.toUpperCase() === model.toUpperCase())).sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("TOYOTA", "Tacoma Double Cab")).toEqual(run(2001, 2027));
  expect(years("TOYOTA", "Tacoma Access Cab")).toEqual(run(2005, 2023));
  expect(years("TOYOTA", "Tacoma XtraCab")).toEqual(run(2024, 2027));
  expect(years("TOYOTA", "Tacoma Regular Cab")).toEqual(run(2004, 2014));
  expect(years("TOYOTA", "Tundra CrewMax")).toEqual(run(2007, 2027));
  expect(years("TOYOTA", "Tundra Double Cab")).toEqual(run(2004, 2027));
  expect(years("TOYOTA", "Tundra Access Cab")).toEqual(run(2000, 2006));
  expect(years("TOYOTA", "Tundra Regular Cab")).toEqual(run(2002, 2017));
  expect(years("PORSCHE", "968 Cabriolet")).toEqual(run(1992, 1995));
  expect(years("FIAT", "Egea Cross")).toEqual(run(2021, 2026));
  expect(years("FIAT", "Egea Cross Wagon")).toEqual(run(2022, 2024));
  expect(years("RENAULT", "Grand Koleos")).toEqual(run(2024, 2026));
  expect(years("RENAULT", "Filante")).toEqual([2026]);
});

test("Mazda's U.S. B-Series, Acura's Canadian sedans, the European Santana and Holden's Ute and Barina Sedan keep to their dated years", () => {
  const years = (make: string, model: string) =>
    getAvailableYears().filter(year => getModels({ year }).some(r => r.makeName.toUpperCase() === make && r.modelName.toUpperCase() === model.toUpperCase())).sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("MAZDA", "B2300")).toEqual([...run(1994, 1997), ...run(2001, 2009)]);
  // 2010 is a New Zealand registration year of an earlier release; EPA names no U.S. B3000 after 2008.
  expect(years("MAZDA", "B3000")).toEqual([...run(1994, 2008), 2010]);
  expect(years("MAZDA", "B4000")).toEqual(run(1994, 2009));
  expect(years("ACURA", "1.6EL")).toEqual(run(1997, 2000));
  expect(years("ACURA", "1.7EL")).toEqual(run(2001, 2005));
  expect(years("ACURA", "CSX")).toEqual(run(2006, 2011));
  expect(years("VOLKSWAGEN", "Santana").slice(0, 4)).toEqual(run(1981, 1984));
  expect(years("HOLDEN", "Barina Sedan")).toEqual(run(2006, 2016));
  expect(years("HOLDEN", "Ute")).toEqual(run(2000, 2017));
});

test("Volkswagen's R and GTI models, JAC's Chinese pickups and the Dutch Talbots keep to their dated years", () => {
  const years = (make: string, model: string, type?: number) =>
    getAvailableYears().filter(year => getModels({ year }).some(r => r.makeName.toUpperCase() === make && r.modelName.toUpperCase() === model.toUpperCase() && (type === undefined || r.vehicleTypeId === type))).sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("VOLKSWAGEN", "Tiguan R")).toEqual(run(2020, 2024));
  expect(years("VOLKSWAGEN", "Lupo GTI")).toEqual(run(2000, 2005));
  expect(years("VOLKSWAGEN", "Golf GTI Clubsport")).toEqual(run(2020, 2026));
  expect(years("VOLKSWAGEN", "Golf R Variant")).toEqual(run(2019, 2026));
  expect(years("VOLKSWAGEN", "Arteon R")).toEqual(run(2020, 2023));
  expect(years("VOLKSWAGEN", "Arteon R Shooting Brake")).toEqual(run(2020, 2025));
  expect(years("VOLKSWAGEN", "UP GTI")).toEqual(run(2018, 2022));
  expect(years("JAC", "T6")).toEqual(run(2015, 2026));
  expect(years("JAC", "T8")).toEqual(run(2019, 2021));
  expect(years("JAC", "T8 PRO")).toEqual(run(2020, 2026));
  expect(years("TALBOT", "Samba")).toEqual(run(1982, 1985));
  expect(years("TALBOT", "Samba Cabriolet")).toEqual(run(1982, 1986));
  expect(years("TALBOT", "Horizon", 2)).toEqual(run(1980, 1985));
  expect(years("TALBOT", "Solara", 2)).toEqual(run(1980, 1985));
  expect(years("TALBOT", "Tagora")).toEqual(run(1981, 1984));
});

test("EXEED's Kazakh range, Geely's UAE and Russian ranges and the 2026 CUPRA Leons keep to their dated years", () => {
  const years = (make: string, model: string) =>
    getAvailableYears().filter(year => getModels({ year }).some(r => r.makeName.toUpperCase() === make && r.modelName.toUpperCase() === model.toUpperCase())).sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  for (const model of ["LX", "TXL", "VX"]) expect(years("EXEED", model)).toEqual(run(2022, 2026));
  expect(years("EXEED", "RX")).toEqual(run(2023, 2026));
  expect(years("EXEED", "ET")).toEqual([2026]);
  expect(years("EXEED", "MX")).toEqual([2026]);
  for (const model of ["Monjaro", "Emgrand", "Geometry C"]) expect(years("GEELY", model)).toEqual(run(2023, 2026));
  for (const model of ["Okavango", "Preface"]) expect(years("GEELY", model)).toEqual(run(2024, 2026));
  // The UAE dates 2023 to 2025, Russia 2020 to 2022 and 2026.
  expect(years("GEELY", "Tugella")).toEqual(run(2020, 2026));
  expect(years("GEELY", "GX3 Pro")).toEqual([2025, 2026]);
  expect(years("GEELY", "Coolray")).toEqual(run(2019, 2026));
  expect(years("CUPRA", "Leon")).toEqual(run(2020, 2026));
  expect(years("CUPRA", "Leon SP")).toEqual(run(2021, 2026));
});

test("U.S. vans, wagons and small trucks of the 1980s, the Jetta GLI, the Versa Hatchback and Hyundai's Chinese Mufasa keep to their dated years", () => {
  const years = (make: string, model: string) =>
    getAvailableYears().filter(year => getModels({ year }).some(r => r.makeName.toUpperCase() === make && r.modelName.toUpperCase() === model.toUpperCase())).sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("CHEVROLET", "Astro Van")).toEqual(run(1985, 2005));
  expect(years("CHEVROLET", "Sport Van G30")).toEqual(run(1984, 1995));
  expect(years("CHEVROLET", "Sport Van G10/20")).toEqual(run(1984, 1995));
  expect(years("CHEVROLET", "Celebrity Wagon")).toEqual(run(1984, 1990));
  expect(years("CHEVROLET", "Cavalier Wagon")).toEqual(run(1984, 1994));
  expect(years("CHEVROLET", "S-10 Pickup")).toEqual(run(1984, 2005));
  expect(years("NISSAN", "Truck Cab Chassis")).toEqual(run(1985, 1989));
  expect(years("NISSAN", "Versa Hatchback")).toEqual(run(2007, 2012));
  // Volkswagen names a 2006 car; no opened source dates 1993-2005 or 2007-2011 under this name.
  expect(years("VOLKSWAGEN", "Jetta GLI")).toEqual([...run(1986, 1992), 2006, ...run(2012, 2027)]);
  expect(years("HYUNDAI", "Mufasa")).toEqual(run(2023, 2026));
  expect(years("HYUNDAI", "IONIQ V")).toEqual([2026]);
});

test("U.S. Dodge minivans, Toyota trucks and wagons of the 1980s, Roush's own vehicles and Bugatti's coachbuilt cars keep to their dated years", () => {
  const years = (make: string, model: string) =>
    getAvailableYears().filter(year => getModels({ year }).some(r => r.makeName.toUpperCase() === make && r.modelName.toUpperCase() === model.toUpperCase())).sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("DODGE", "Caravan").slice(0, 7)).toEqual(run(1984, 1990));
  expect(years("DODGE", "Grand Caravan")[0]).toBe(1987);
  // Built for 2021 only, then brought back for 2023.
  expect(years("DODGE", "Durango SRT Hellcat")).toEqual([2021, ...run(2023, 2026)]);
  expect(years("TOYOTA", "Pick-Up")).toEqual(run(1984, 1995));
  expect(years("TOYOTA", "Cab/Chassis")).toEqual(run(1984, 1993));
  expect(years("TOYOTA", "Cargo Van")).toEqual(run(1984, 1989));
  expect(years("TOYOTA", "Cressida Wagon")).toEqual(run(1984, 1987));
  expect(years("TOYOTA", "Tercel Wagon")).toEqual(run(1984, 1988));
  expect(years("ROUSH PERFORMANCE", "F-150")).toEqual(run(2014, 2020));
  // Roush built no Stage 3 Mustang for 2005 or 2018.
  expect(years("ROUSH PERFORMANCE", "Stage 3 Mustang")).toEqual([...run(2001, 2004), ...run(2006, 2017), 2019, 2020]);
  expect(years("ROUSH PERFORMANCE", "Stage 3 F-150 Super Crew")).toEqual(run(2006, 2008));
  expect(years("BUGATTI", "Centodieci")).toEqual([2022]);
  expect(years("BUGATTI", "Divo")).toEqual([2020, 2021]);
});

test("dated Renault Türkiye pages add the Symbol 2013-2020 under the existing Symbol model", () => {
  const before = searchVehicles("2012 Renault Symbol", { fuzzy: false }).find(r => r.kind === "model");
  for (const year of [2013, 2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021]) {
    const hit = searchVehicles(`${year} Renault Symbol`, { fuzzy: false }).find(r => r.kind === "model");
    expect(hit).toMatchObject({ makeId: 13647, matchKind: "exact", vehicleTypeId: 2 });
    expect(hit?.modelName.toUpperCase()).toBe("SYMBOL");
    expect(hit?.years).toContain(year);
    // The same model row as the earlier years: not the Thalia, Clio Symbol or Symbioz.
    expect(hit?.modelId).toBe(before?.modelId);
  }
  // The Symbol left the Renault Türkiye list in mid-2021: 2022 stays unclaimed.
  const later = searchVehicles("2022 Renault Symbol", { fuzzy: false, sourceId: "manufacturer-reviewed-catalog" });
  expect(later.some(r => r.kind === "model" && r.modelName.toUpperCase() === "SYMBOL" && (r.years ?? []).includes(2022))).toBe(false);
});

test("dated Fiat Türkiye pages add the Egea Hatchback 2016-2023 without flattening it to the Tipo", () => {
  for (const year of [2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023]) {
    const hit = searchVehicles(`${year} Fiat Egea Hatchback`, { fuzzy: false }).find(r => r.kind === "model");
    expect(hit).toMatchObject({ makeId: 492, matchKind: "exact" });
    expect(hit?.modelName.toUpperCase()).toBe("EGEA HATCHBACK");
    expect(hit?.years).toContain(year);
  }
  // Only years with a dated Fiat Türkiye page count: 2015 predates the car, 2024-2026 pages list no hatchback.
  for (const year of [2015, 2024, 2025, 2026]) {
    const hit = searchVehicles(`${year} Fiat Egea Hatchback`, { fuzzy: false }).find(r => r.kind === "model" && r.modelName.toUpperCase() === "EGEA HATCHBACK");
    expect(hit?.years ?? []).not.toContain(year);
  }
  // The Tipo and the UK Tipo Station Wagon are unchanged.
  expect(searchVehicles("2026 Fiat Tipo", { fuzzy: false }).find(r => r.kind === "model")?.modelName.toUpperCase()).toBe("TIPO");
  expect(searchVehicles("2018 Fiat Tipo Station Wagon", { fuzzy: false }).find(r => r.kind === "model")?.modelName.toUpperCase()).toBe("TIPO STATION WAGON");
});

test("dated Porsche Germany pages add the Cayenne Turbo E-Hybrid Coupe with GT Package without replacing the coupe", () => {
  for (const year of [2026, 2027]) {
    const hit = searchVehicles(`${year} Porsche Cayenne Turbo E-Hybrid Coupe with GT Package`, { fuzzy: false }).find(r => r.kind === "model");
    expect(hit).toMatchObject({ makeId: 584, matchKind: "exact" });
    expect(hit?.modelName.toUpperCase()).toBe("CAYENNE TURBO E-HYBRID COUPE WITH GT PACKAGE");
    expect(hit?.years).toContain(year);
    expect(hit?.sourceIds).toContain("manufacturer-reviewed");
  }
  // Only model years with a dated official market page count; 2024-2025 have none yet.
  const gt = searchVehicles("2026 Porsche Cayenne Turbo E-Hybrid Coupe with GT Package", { fuzzy: false }).find(r => r.kind === "model");
  for (const year of [2024, 2025]) expect(gt?.years ?? []).not.toContain(year);
  // The standard coupe keeps its own name and years.
  const coupe = searchVehicles("2025 Porsche Cayenne Turbo E-Hybrid Coupe", { fuzzy: false }).find(r => r.kind === "model");
  expect(coupe?.modelName.toUpperCase()).toBe("CAYENNE TURBO E-HYBRID COUPE");
  expect(coupe?.years).not.toContain(2026);
});

test("dated Citroën UK C5 Tourer pages add the estate without replacing the C5", () => {
  for (const year of [2008, 2009, 2010, 2011, 2012, 2013, 2014, 2015, 2016]) {
    const hit = searchVehicles(`${year} Citroen C5 Tourer`, { fuzzy: false }).find(r => r.kind === "model");
    expect(hit).toMatchObject({ makeId: 100102, matchKind: "exact" });
    expect(hit?.modelName.toUpperCase()).toBe("C5 TOURER");
    expect(hit?.years).toContain(year);
  }
  // Only years with a dated official UK sales page count.
  const tourer = searchVehicles("2010 Citroen C5 Tourer", { fuzzy: false, sourceId: "manufacturer-reviewed-catalog" }).find(r => r.kind === "model");
  for (const year of [2007, 2017, 2018]) expect(tourer?.years ?? []).not.toContain(year);
  expect(searchVehicles("2010 Citroen C5", { fuzzy: false }).find(r => r.kind === "model")?.modelName.toUpperCase()).toBe("C5");
});

test("dated Renault France Talisman Estate pages add the estate without replacing the Talisman", () => {
  for (const year of [2016, 2017, 2018, 2019, 2020, 2021, 2022]) {
    const hit = searchVehicles(`${year} Renault Talisman Estate`, { fuzzy: false }).find(r => r.kind === "model");
    expect(hit).toMatchObject({ makeId: 13647, matchKind: "exact" });
    expect(hit?.modelName.toUpperCase()).toBe("TALISMAN ESTATE");
    expect(hit?.years).toContain(year);
  }
  const estate = searchVehicles("2019 Renault Talisman Estate", { fuzzy: false }).find(r => r.kind === "model");
  for (const year of [2015, 2023]) expect(estate?.years).not.toContain(year);
  const saloon = searchVehicles("2019 Renault Talisman", { fuzzy: false }).find(r => r.kind === "model");
  expect(saloon?.modelName.toUpperCase()).toBe("TALISMAN");
});

test("dated Hyundai UK i40 Tourer pages add the estate without replacing the i40", () => {
  for (const year of [2012, 2013, 2014, 2015, 2016, 2017, 2018, 2019]) {
    const hit = searchVehicles(`${year} Hyundai i40 Tourer`, { fuzzy: false }).find(r => r.kind === "model");
    expect(hit).toMatchObject({ makeId: 498, matchKind: "exact" });
    expect(hit?.modelName.toUpperCase()).toBe("I40 TOURER");
    expect(hit?.years).toContain(year);
  }
  const tourer = searchVehicles("2015 Hyundai i40 Tourer", { fuzzy: false }).find(r => r.kind === "model");
  for (const year of [2011, 2020]) expect(tourer?.years).not.toContain(year);
  const saloon = searchVehicles("2015 Hyundai i40", { fuzzy: false }).find(r => r.kind === "model");
  expect(saloon?.modelName.toUpperCase()).toBe("I40");
});

test("dated Hyundai UK i30 Tourer pages add the estate without replacing the i30", () => {
  for (let year = 2012; year <= 2022; year++) {
    const hit = searchVehicles(`${year} Hyundai i30 Tourer`, { fuzzy: false }).find(r => r.kind === "model");
    expect(hit).toMatchObject({ makeId: 498, matchKind: "exact" });
    expect(hit?.modelName.toUpperCase()).toBe("I30 TOURER");
    expect(hit?.years).toContain(year);
  }
  const tourer = searchVehicles("2015 Hyundai i30 Tourer", { fuzzy: false }).find(r => r.kind === "model");
  for (const year of [2011, 2023]) expect(tourer?.years).not.toContain(year);
  const hatch = searchVehicles("2015 Hyundai i30", { fuzzy: false }).find(r => r.kind === "model");
  expect(hatch?.modelName.toUpperCase()).toBe("I30");
});

test("dated Mazda UK Mazda6 Tourer pages add the estate without replacing the Mazda6", () => {
  for (let year = 2012; year <= 2022; year++) {
    for (const query of [`${year} Mazda 6 Tourer`, `${year} Mazda6 Tourer`]) {
      const hit = searchVehicles(query, { fuzzy: false }).find(r => r.kind === "model");
      expect(hit).toMatchObject({ makeId: 473, matchKind: "exact" });
      expect(hit?.modelName.toUpperCase()).toBe("6 TOURER");
      expect(hit?.years).toContain(year);
    }
  }
  const tourer = searchVehicles("2015 Mazda 6 Tourer", { fuzzy: false }).find(r => r.kind === "model");
  for (const year of [2011, 2023]) expect(tourer?.years).not.toContain(year);
  const saloon = searchVehicles("2015 Mazda 6", { fuzzy: false }).find(r => r.kind === "model");
  expect(saloon?.modelName.toUpperCase()).toBe("6");
  const sportWagon = searchVehicles("2006 Mazda 6 Sport Wagon", { fuzzy: false }).find(r => r.kind === "model");
  expect(sportWagon?.modelName.toUpperCase()).toBe("6 SPORT WAGON");
});

test("dated Kia UK Sportswagon pages add the estates without replacing the cee'd SW or the Optima", () => {
  for (let year = 2012; year <= 2016; year++) {
    for (const query of [`${year} Kia Ceed Sportswagon`, `${year} Kia cee'd Sportswagon`]) {
      const hit = searchVehicles(query, { fuzzy: false }).find(r => r.kind === "model");
      expect(hit).toMatchObject({ makeId: 499, matchKind: "exact" });
      expect(hit?.modelName.toUpperCase()).toBe("CEED SPORTSWAGON");
      expect(hit?.years).toContain(year);
    }
  }
  const ceed = searchVehicles("2014 Kia Ceed Sportswagon", { fuzzy: false }).find(r => r.kind === "model");
  for (const year of [2011, 2017]) expect(ceed?.years).not.toContain(year);
  const optima = searchVehicles("2016 Kia Optima Sportswagon", { fuzzy: false }).find(r => r.kind === "model");
  expect(optima).toMatchObject({ makeId: 499, matchKind: "exact" });
  expect(optima?.modelName.toUpperCase()).toBe("OPTIMA SPORTSWAGON");
  expect(optima?.years).toEqual([2016]);
  const sw = searchVehicles("2009 Kia Ceed SW", { fuzzy: false }).find(r => r.kind === "model");
  expect(sw?.modelName.toUpperCase()).toBe("CEED SW");
  const saloon = searchVehicles("2016 Kia Optima", { fuzzy: false }).find(r => r.kind === "model");
  expect(saloon?.modelName.toUpperCase()).toBe("OPTIMA");
});

test("dated Renault UK pages add the Clio Sport Tourer estate without replacing the Clio, the Grandtour or the 2018 EU row", () => {
  for (let year = 2008; year <= 2012; year++) {
    const hit = searchVehicles(`${year} Renault Clio Sport Tourer`, { fuzzy: false }).find(r => r.kind === "model");
    expect(hit).toMatchObject({ makeId: 13647, matchKind: "exact" });
    expect(hit?.modelName.toUpperCase()).toBe("CLIO SPORT TOURER");
    expect(hit?.years).toContain(year);
    expect(resolveVehicle(`${year} Renault Clio Sport Tourer`, { market: "GB" }).status).toBe("MATCHED");
  }
  // The Dutch register dates it to 2020; Renault UK's pages only to 2012.
  expect(resolveVehicle("2013 Renault Clio Sport Tourer", { market: "GB" }).status).toBe("SCOPE_UNVERIFIED");
  for (const year of [2007, 2021]) {
    expect(searchVehicles(`${year} Renault Clio Sport Tourer`, { fuzzy: false }).find(r => r.kind === "model")).toBeUndefined();
    expect(resolveVehicle(`${year} Renault Clio Sport Tourer`, { market: "GB" }).status).toBe("YEAR_UNVERIFIED");
  }
  expect(resolveVehicle("2010 Renault Clio Sport Tourer", { market: "FR" }).status).toBe("SCOPE_UNVERIFIED");
  const eu = searchVehicles("2018 Renault Clio Sport Tourer", { fuzzy: false }).find(r => r.kind === "model");
  expect(eu?.modelName).toBe("CLIO SPORT TOURER");
  expect(eu?.years).toEqual([2018]);
  const hatch = searchVehicles("2010 Renault Clio", { fuzzy: false }).find(r => r.kind === "model");
  expect(hatch?.modelName.toUpperCase()).toBe("CLIO");
  const grandtour = searchVehicles("2010 Renault Clio Grandtour", { fuzzy: false }).find(r => r.kind === "model");
  expect(grandtour?.modelName.toUpperCase()).toBe("CLIO GRANDTOUR");
});

test("dated Peugeot UK showroom pages add the 306 Estate and 406 Estate without replacing the 306, 406 or NL 306 Break rows", () => {
  // UK pages date the middle years; the Dutch register adds the years either side.
  const ranges: Array<[string, number, number, number, number]> = [["306 ESTATE", 1999, 2001, 1997, 2002], ["406 ESTATE", 1999, 2003, 1997, 2004]];
  for (const [model, first, last, registerFirst, registerLast] of ranges) {
    const name = `Peugeot ${model.split(" ")[0]} Estate`;
    for (let year = first; year <= last; year++) {
      const hit = searchVehicles(`${year} ${name}`, { fuzzy: false }).find(r => r.kind === "model");
      expect(hit).toMatchObject({ makeId: 5554, matchKind: "exact" });
      expect(hit?.modelName.toUpperCase()).toBe(model);
      expect(hit?.years).toContain(year);
      expect(resolveVehicle(`${year} ${name}`, { market: "GB" }).status).toBe("MATCHED");
    }
    for (const year of [first - 1, last + 1]) expect(resolveVehicle(`${year} ${name}`, { market: "GB" }).status).toBe("SCOPE_UNVERIFIED");
    for (const year of [registerFirst - 1, registerLast + 1]) {
      expect(searchVehicles(`${year} ${name}`, { fuzzy: false }).find(r => r.kind === "model")).toBeUndefined();
      expect(resolveVehicle(`${year} ${name}`, { market: "GB" }).status).toBe("YEAR_UNVERIFIED");
    }
    expect(resolveVehicle(`2000 ${name}`, { market: "FR" }).status).toBe("SCOPE_UNVERIFIED");
  }
  for (const base of ["306", "406"]) {
    const plain = searchVehicles(`2000 Peugeot ${base}`, { fuzzy: false }).find(r => r.kind === "model");
    expect(plain?.modelName.toUpperCase()).toBe(base);
  }
});

test("dated Nissan UK price lists add the Primera Estate for 2003-2004 without replacing the Primera or NL Primera wagon rows", () => {
  for (const year of [2003, 2004]) {
    const hit = searchVehicles(`${year} Nissan Primera Estate`, { fuzzy: false }).find(r => r.kind === "model");
    expect(hit).toMatchObject({ makeId: 478, matchKind: "exact" });
    expect(hit?.modelName.toUpperCase()).toBe("PRIMERA ESTATE");
    expect(hit?.years).toContain(year);
    expect(resolveVehicle(`${year} Nissan Primera Estate`, { market: "GB" }).status).toBe("MATCHED");
  }
  for (const year of [1997, 2008]) {
    expect(searchVehicles(`${year} Nissan Primera Estate`, { fuzzy: false }).find(r => r.kind === "model")).toBeUndefined();
    expect(resolveVehicle(`${year} Nissan Primera Estate`, { market: "GB" }).status).toBe("YEAR_UNVERIFIED");
  }
  expect(resolveVehicle("2003 Nissan Primera Estate", { market: "FR" }).status).toBe("SCOPE_UNVERIFIED");
  const plain = searchVehicles("2003 Nissan Primera", { fuzzy: false }).find(r => r.kind === "model");
  expect(plain?.modelName.toUpperCase()).toBe("PRIMERA");
});

test("dated Volkswagen UK range pages add the Polo Estate for 2000-2001 without replacing the Polo, Polo Van or NL Polo Classic rows", () => {
  for (const year of [2000, 2001]) {
    const hit = searchVehicles(`${year} Volkswagen Polo Estate`, { fuzzy: false }).find(r => r.kind === "model");
    expect(hit).toMatchObject({ makeId: 482, matchKind: "exact" });
    expect(hit?.modelName.toUpperCase()).toBe("POLO ESTATE");
    expect(hit?.years).toContain(year);
    expect(resolveVehicle(`${year} Volkswagen Polo Estate`, { market: "GB" }).status).toBe("MATCHED");
  }
  for (const year of [1997, 2002]) {
    expect(searchVehicles(`${year} Volkswagen Polo Estate`, { fuzzy: false }).find(r => r.kind === "model")).toBeUndefined();
    expect(resolveVehicle(`${year} Volkswagen Polo Estate`, { market: "GB" }).status).toBe("YEAR_UNVERIFIED");
  }
  expect(resolveVehicle("2000 Volkswagen Polo Estate", { market: "FR" }).status).toBe("SCOPE_UNVERIFIED");
  const plain = searchVehicles("2000 Volkswagen Polo", { fuzzy: false }).find(r => r.kind === "model");
  expect(plain?.modelName.toUpperCase()).toBe("POLO");
});

test("dated Mitsubishi UK price lists add the Galant Estate for 2002-2004 without replacing the Galant rows", () => {
  for (const year of [2002, 2003, 2004]) {
    const hit = searchVehicles(`${year} Mitsubishi Galant Estate`, { fuzzy: false }).find(r => r.kind === "model");
    expect(hit).toMatchObject({ makeId: 481, matchKind: "exact" });
    expect(hit?.modelName.toUpperCase()).toBe("GALANT ESTATE");
    expect(hit?.years).toContain(year);
    expect(resolveVehicle(`${year} Mitsubishi Galant Estate`, { market: "GB" }).status).toBe("MATCHED");
  }
  for (const year of [1996, 2005]) {
    expect(searchVehicles(`${year} Mitsubishi Galant Estate`, { fuzzy: false }).find(r => r.kind === "model")).toBeUndefined();
    expect(resolveVehicle(`${year} Mitsubishi Galant Estate`, { market: "GB" }).status).toBe("YEAR_UNVERIFIED");
  }
  expect(resolveVehicle("2003 Mitsubishi Galant Estate", { market: "FR" }).status).toBe("SCOPE_UNVERIFIED");
  const plain = searchVehicles("2003 Mitsubishi Galant", { fuzzy: false }).find(r => r.kind === "model");
  expect(plain?.modelName.toUpperCase()).toBe("GALANT");
});

test("dated Vauxhall UK Omega pages add the Omega Estate for 1996-2003 without replacing the Omega rows", () => {
  for (const year of [1996, 1997, 1998, 1999, 2000, 2001, 2002, 2003]) {
    const hit = searchVehicles(`${year} Vauxhall Omega Estate`, { fuzzy: false }).find(r => r.kind === "model");
    expect(hit).toMatchObject({ makeId: 100101, matchKind: "exact" });
    expect(hit?.modelName.toUpperCase()).toBe("OMEGA ESTATE");
    expect(hit?.years).toContain(year);
    expect(resolveVehicle(`${year} Vauxhall Omega Estate`, { market: "GB" }).status).toBe("MATCHED");
  }
  for (const year of [1995, 2004]) {
    expect(searchVehicles(`${year} Vauxhall Omega Estate`, { fuzzy: false }).find(r => r.kind === "model")).toBeUndefined();
    expect(resolveVehicle(`${year} Vauxhall Omega Estate`, { market: "GB" }).status).toBe("YEAR_UNVERIFIED");
  }
  expect(resolveVehicle("2001 Vauxhall Omega Estate", { market: "FR" }).status).toBe("SCOPE_UNVERIFIED");
  const plain = searchVehicles("2001 Vauxhall Omega", { fuzzy: false }).find(r => r.kind === "model");
  expect(plain?.modelName.toUpperCase()).toBe("OMEGA");
  const omega = getModels({ makeId: 100101, year: 2001 }).find(r => r.modelName.toUpperCase() === "OMEGA");
  expect(omega?.modelId).toBe(1151091187);
});

test("Daihatsu's Indonesian Ayla, Ford's Puma ST and Fiesta ST and Ligier's light quadricycles keep to their dated years", () => {
  const years = (make: string, model: string) =>
    getAvailableYears().filter(year => getModels({ year }).some(r => r.makeName.toUpperCase() === make && r.modelName.toUpperCase() === model.toUpperCase())).sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("DAIHATSU", "Ayla")).toEqual(run(2013, 2026));
  expect(years("DAIHATSU", "Sigra")).toEqual(run(2016, 2026));
  expect(years("FORD", "Puma ST")).toEqual(run(2020, 2026));
  // Ford Australia's 2023 page only announces the end of the car.
  expect(years("FORD", "Fiesta ST")).toEqual([2005, ...run(2013, 2022)]);
  expect(years("LIGIER", "JS50")).toEqual(run(2013, 2026));
  expect(years("LIGIER", "JS50 L")).toEqual(run(2014, 2022));
  expect(years("LIGIER", "JS60")).toEqual(run(2020, 2026));
  expect(years("LIGIER", "Myli")).toEqual(run(2023, 2026));
});

test("LADA's Russian classics, 110 family and Samara, Germany's Nissan Evalia and the Aiways U6 keep to their dated years", () => {
  const years = (make: string, model: string) =>
    getAvailableYears().filter(year => getModels({ year }).some(r => r.makeName.toUpperCase() === make && r.modelName.toUpperCase() === model.toUpperCase())).sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("LADA", "2107")).toEqual(run(2007, 2013));
  expect(years("LADA", "2105")).toEqual([...run(1992, 1994), ...run(2007, 2011)]);
  expect(years("LADA", "110")).toEqual(run(2007, 2009));
  expect(years("LADA", "111")).toEqual(run(2007, 2009));
  // The 2009 range page lists the 112 only as the Coupe.
  expect(years("LADA", "112")).toEqual(run(2007, 2008));
  expect(years("LADA", "112 Coupe")).toEqual(run(2007, 2009));
  expect(years("LADA", "Samara")).toEqual([...run(1990, 1997), ...run(2007, 2013)]);
  expect(years("NISSAN", "Evalia")).toEqual(run(2010, 2016));
  expect(years("AIWAYS", "U6")).toEqual(run(2022, 2024));
});

test("Mitsubishi's Evolutions, Alpine's coupes, the Skoda Favorit family and JAC's Mexican range keep to their dated years", () => {
  const years = (make: string, model: string) =>
    getAvailableYears().filter(year => getModels({ year }).some(r => r.makeName.toUpperCase() === make && r.modelName.toUpperCase() === model.toUpperCase())).sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("MITSUBISHI", "Lancer Evolution III")).toEqual([1995]);
  expect(years("MITSUBISHI", "Lancer Evolution IV")).toEqual(run(1996, 1997));
  expect(years("MITSUBISHI", "Lancer Evolution VI")).toEqual(run(1999, 2000));
  expect(years("MITSUBISHI", "Lancer Evo VII")).toEqual(run(2001, 2003));
  expect(years("MITSUBISHI", "Lancer Evolution VIII")).toEqual(run(2003, 2005));
  expect(years("ALPINE", "A610")).toEqual(run(1991, 1995));
  expect(years("ALPINE", "A310")).toEqual(run(1972, 1985));
  expect(years("ALPINE", "V6 GT")).toEqual(run(1985, 1991));
  // The original A110 and the 2017 car share a name and nothing else.
  expect(years("ALPINE", "A110")).toEqual([...run(1968, 1977), ...run(2018, 2026)]);
  expect(years("SKODA", "Forman")).toEqual(run(1990, 1995));
  expect(years("SKODA", "Pick-up")).toEqual(run(1991, 1995));
  expect(years("SKODA", "Favorit").filter(y => y < 1996)).toEqual(run(1988, 1995));
  expect(years("JAC", "Sei2")).toEqual(run(2017, 2020));
  expect(years("JAC", "Sei3")).toEqual(run(2017, 2020));
  expect(years("JAC", "Sei4")).toEqual(run(2019, 2020));
  expect(years("JAC", "Sei7")).toEqual(run(2019, 2020));
  expect(years("JAC", "J4")).toEqual(run(2018, 2020));
});

test("Honda's Chinese e:N cars, Indonesia's Toyota Agya and the new Alfa Romeo 33 Stradale keep to their dated years", () => {
  const years = (make: string, model: string) =>
    getAvailableYears().filter(year => getModels({ year }).some(r => r.makeName.toUpperCase() === make && r.modelName.toUpperCase() === model.toUpperCase())).sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("HONDA", "e:NP1")).toEqual(run(2022, 2025));
  // Dongfeng Honda took the e:NS1 off its site during 2025.
  expect(years("HONDA", "e:NS1")).toEqual(run(2022, 2025));
  expect(years("HONDA", "e:NP2")).toEqual(run(2024, 2026));
  expect(years("HONDA", "e:NS2")).toEqual(run(2024, 2026));
  expect(years("HONDA", "P7")).toEqual(run(2025, 2026));
  expect(years("TOYOTA", "Agya")).toEqual(run(2013, 2026));
  expect(years("ALFA ROMEO", "33 Stradale")).toEqual([2026]);
});

test("BRM's buggies, the Hayabusa, South Africa's Ford Cortina and Volvo's EM90 keep to their dated years", () => {
  const years = (make: string, model: string) =>
    getAvailableYears().filter(year => getModels({ year }).some(r => r.makeName.toUpperCase() === make && r.modelName.toUpperCase() === model.toUpperCase())).sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("BRM", "M8")).toEqual(run(2000, 2013));
  // The tax table values no M10 built after 2010.
  expect(years("BRM", "M10")).toEqual(run(2000, 2010));
  expect(years("BRM", "M11")).toEqual(run(2000, 2013));
  expect(years("SUZUKI", "GSX1300R")).toEqual(run(1999, 2027));
  // One motorcycle under two names: an alias, never a second row.
  expect(years("SUZUKI", "Hayabusa")).toEqual([]);
  for (const year of run(1999, 2027)) expect(resolveVehicle(`${year} Suzuki Hayabusa`)).toMatchObject({ status: "MATCHED" });
  expect(resolveVehicle("1998 Suzuki Hayabusa").status).not.toBe("MATCHED");
  expect(years("FORD", "Cortina").filter(year => year < 1993)).toEqual(run(1962, 1983));
  expect(years("VOLVO", "EM90")).toEqual(run(2024, 2026));
});

test("Bentley's coachbuilt cars and the 2013 Solaris keep to their dated years, and Quoris is a name of the K9", () => {
  const years = (make: string, model: string) =>
    getAvailableYears().filter(year => getModels({ year }).some(r => r.makeName.toUpperCase() === make && r.modelName.toUpperCase() === model.toUpperCase())).sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("BENTLEY", "Bacalar")).toEqual(run(2020, 2022));
  expect(years("BENTLEY", "Batur")).toEqual([2023, 2024]);
  expect(years("BENTLEY", "Batur Convertible")).toEqual([2025]);
  expect(years("HYUNDAI", "Solaris")).toEqual(run(2011, 2022));
  expect(years("HYUNDAI", "Solaris Hatchback")).toEqual(run(2012, 2017));
  // One car under two names: an alias in the model years Kia dates, never a second row.
  expect(years("KIA", "Quoris")).toEqual([]);
  for (const year of run(2013, 2015)) expect(resolveVehicle(`${year} Kia Quoris`)).toMatchObject({ status: "MATCHED" });
  for (const year of [2012, 2016, 2020]) expect(resolveVehicle(`${year} Kia Quoris`).status).not.toBe("MATCHED");
});

test("Dodge's 1980s range keeps to the years EPA names, each body under its own name", () => {
  const years = (model: string) =>
    getAvailableYears().filter(year => getModels({ year }).some(r => r.makeName.toUpperCase() === "DODGE" && r.modelName.toUpperCase() === model.toUpperCase())).sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  // The trucks and vans run on into the years NHTSA already dated under the same names.
  for (const model of ["D-Series", "W-Series", "Ram 50", "D250 Cab Chassis"]) expect(years(model)).toEqual(run(1984, 1993));
  for (const model of ["Ram Van", "Ram Wagon", "Ramcharger", "Colt", "Daytona"]) expect(years(model)).toEqual(expect.arrayContaining(run(1984, 1993)));
  expect(years("Dakota Cab Chassis")).toEqual(run(1987, 1995));
  expect(years("Raider")).toEqual(run(1987, 1990));
  for (const model of ["Diplomat", "600", "Aries"]) expect(years(model)).toEqual(run(1984, 1989));
  expect(years("600 Convertible")).toEqual(run(1984, 1986));
  expect(years("Aries Wagon")).toEqual(run(1984, 1988));
  expect(years("Colt Vista")).toEqual(run(1984, 1991));
  expect(years("Colt Wagon")).toEqual(run(1988, 1990));
  // EPA also names a 1989 Shadow Convertible, two years before the body went on sale.
  expect(years("Shadow Convertible")).toEqual(run(1991, 1993));
  // Load ratings of one truck or van, never rows of their own.
  for (const model of ["D150", "D250", "W150", "W250", "B150", "B250", "B350"]) expect(years(model)).toEqual([]);
});

test("1980s US Fords and Subarus, China's Hondas and Japan's Nissans keep to their dated years, each body under its own name", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase(), type: r.vehicleTypeId })))
    .filter(r => ["FORD", "SUBARU", "HONDA", "NISSAN"].includes(r.make));
  const years = (make: string, model: string, type?: number) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase() && (type === undefined || r.type === type)).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  // These run on into the years NHTSA already dated under the same names.
  for (const model of ["E-150", "E-250", "F-150", "F-250", "Ranger", "Bronco", "Escort", "Mustang", "Thunderbird", "Tempo"]) expect(years("FORD", model)).toEqual(expect.arrayContaining(run(1984, 1994)));
  expect(years("FORD", "Aerostar")).toEqual(run(1986, 1997));
  expect(years("FORD", "E-150 Club Wagon")).toEqual(run(1984, 2006));
  // From 1990 the sedan is carried as Crown Victoria.
  expect(years("FORD", "LTD Crown Victoria")).toEqual(run(1984, 1989));
  expect(years("FORD", "LTD Crown Victoria Wagon")).toEqual(run(1984, 1991));
  for (const model of ["LTD", "LTD Wagon"]) expect(years("FORD", model)).toEqual(run(1984, 1986));
  expect(years("FORD", "EXP")).toEqual(run(1984, 1988));
  expect(years("FORD", "Escort Wagon")).toEqual(run(1984, 1999));
  expect(years("FORD", "Taurus Wagon")).toEqual(run(1986, 2005));
  expect(years("SUBARU", "Hatchback")).toEqual(run(1985, 1989));
  for (const model of ["Wagon", "Sedan"]) expect(years("SUBARU", model)).toEqual(run(1984, 1989));
  expect(years("SUBARU", "Loyale Wagon")).toEqual(run(1990, 1994));
  expect(years("SUBARU", "Brat")).toEqual(run(1978, 1987));
  // China's Avancier is an SUV; the Japanese wagon of 1999 to 2003 shares only the name.
  expect(years("HONDA", "Avancier", 7)).toEqual(run(2016, 2026));
  expect(years("HONDA", "Avancier", 2)).toEqual(run(1999, 2003));
  expect(years("HONDA", "XR-V")).toEqual(run(2014, 2026));
  expect(years("HONDA", "UR-V")).toEqual(run(2017, 2026));
  expect(years("HONDA", "Breeze")).toEqual(run(2020, 2026));
  expect(years("HONDA", "Crider")).toEqual(run(2014, 2025));
  expect(years("HONDA", "Envix")).toEqual(run(2020, 2025));
  expect(years("HONDA", "Elysion")).toEqual(run(2004, 2026));
  expect(years("HONDA", "Inspire")).toEqual(expect.arrayContaining(run(2018, 2027)));
  expect(years("NISSAN", "Dayz")).toEqual(run(2013, 2026));
  expect(years("NISSAN", "AD")).toEqual(run(1990, 2026));
  // Nissan renamed the truck in May 2024.
  expect(years("NISSAN", "NT100 Clipper")).toEqual(run(2012, 2024));
  expect(years("NISSAN", "Clipper Truck")).toEqual(run(2024, 2026));
});

test("1980s US Pontiacs, Audis, Jaguars and Nissans, Cadillac coaches, Mitsuoka and the Gulf X-Terra keep to their dated years, each body under its own name", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })))
    .filter(r => ["VOLKSWAGEN", "PONTIAC", "AUDI", "CADILLAC", "JAGUAR", "NISSAN", "MITSUOKA"].includes(r.make));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("VOLKSWAGEN", "Passat Wagon")).toEqual(run(1990, 2010));
  expect(years("VOLKSWAGEN", "Vanagon")).toEqual(run(1984, 1991));
  expect(years("VOLKSWAGEN", "Vanagon Camper")).toEqual(run(1986, 1991));
  expect(years("PONTIAC", "Firebird")).toEqual(expect.arrayContaining(run(1967, 2002)));
  expect(years("PONTIAC", "Firebird Formula")).toEqual(run(1993, 1999));
  for (const model of ["Grand Prix", "Bonneville"]) expect(years("PONTIAC", model)).toEqual(expect.arrayContaining(run(1984, 2005)));
  expect(years("PONTIAC", "Fiero")).toEqual(run(1984, 1988));
  // Audi renamed the 5000 to 100 and 200 for 1989; no 100 estate for 1990 or 1991.
  for (const model of ["5000", "5000 Wagon"]) expect(years("AUDI", model)).toEqual(run(1984, 1988));
  expect(years("AUDI", "200 Wagon")).toEqual(run(1989, 1991));
  expect(years("AUDI", "100 Wagon")).toEqual([1989, 1992, 1993, 1994]);
  expect(years("CADILLAC", "Cimarron")).toEqual(run(1982, 1988));
  expect(years("CADILLAC", "Allante")).toEqual(run(1987, 1993));
  expect(years("CADILLAC", "Hearse")).toEqual([...run(1997, 2011), 2015, 2016, 2018]);
  expect(years("CADILLAC", "Limousine")).toEqual([...run(1984, 1987), ...run(1998, 2011)]);
  for (const model of ["XTS Hearse", "XTS Limo"]) expect(years("CADILLAC", model)).toEqual(run(2013, 2019));
  expect(years("JAGUAR", "XJR LWB")).toEqual(run(2014, 2019));
  // In 2018 and 2019 the XJR was sold in the United States with the long wheelbase only.
  expect(years("JAGUAR", "XJR").at(-1)).toBe(2017);
  expect(years("JAGUAR", "XJL")).toEqual(run(2011, 2019));
  expect(years("JAGUAR", "Vanden Plas")).toEqual(run(1990, 2009));
  expect(years("JAGUAR", "XJS")).toEqual(run(1975, 1997));
  expect(years("NISSAN", "300ZX 2+2")).toEqual(run(1984, 1996));
  expect(years("NISSAN", "300ZX")).toEqual(run(1984, 1997));
  expect(years("NISSAN", "Pulsar NX")).toEqual(run(1984, 1990));
  expect(years("NISSAN", "200SX")).not.toContain(1989);
  expect(years("NISSAN", "X-Terra")).toEqual(run(2021, 2026));
  // Mitsuoka ended the Orochi with the Final Orochi of 2014 and the Himiko in 2025; the 2021 Orochi is a Malaysian register entry.
  expect(years("MITSUOKA", "Orochi")).toEqual([...run(2006, 2014), 2021]);
  expect(years("MITSUOKA", "Himiko")).toEqual(run(2008, 2025));
});

test("China's Sylphy and Sylphy Classic, BYD e1 to e3, ROX, Mexico's Urvan, India's Rumion, AC's Cobra GT and Can-Am's Mavericks keep to their dated years", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })))
    .filter(r => ["NISSAN", "TOYOTA", "AC", "BYD", "ROX", "CAN-AM"].includes(r.make));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("NISSAN", "Sylphy")).toEqual(expect.arrayContaining(run(2004, 2026)));
  // The older shape stays on sale beside the Sylphy, under a name of its own.
  expect(years("NISSAN", "Sylphy Classic")).toEqual(run(2017, 2026));
  expect(years("NISSAN", "Urvan")).toEqual(expect.arrayContaining(run(2015, 2027)));
  // The Japanese Corolla Rumion ended in 2015; the Indian MPV of the same name began in 2023.
  expect(years("TOYOTA", "Rumion").filter(year => year > 2015)).toEqual(run(2023, 2026));
  for (const model of ["Cobra GT Roadster", "Cobra GT Coupe"]) expect(years("AC", model)).toEqual([2025, 2026]);
  expect(years("BYD", "e2")).toEqual(run(2019, 2026));
  for (const model of ["e1", "e3"]) expect(years("BYD", model)).toEqual([2019, 2020]);
  // The ADAMAS took the ROX 01's place in China in December 2025.
  expect(years("ROX", "01")).toEqual(run(2023, 2025));
  expect(years("ROX", "ADAMAS")).toEqual([2025, 2026]);
  for (const model of ["Maverick X3", "Maverick Sport", "Maverick Trail"]) expect(years("CAN-AM", model)).toEqual(run(2020, 2027));
  expect(years("CAN-AM", "Maverick R")).toEqual(run(2024, 2027));
});

test("1980s US Pontiacs and the Chevrolet Sprint, US Alpinas, Mitsuoka sedans, Brazil's CG 160 Cargo, Haval H6GT and Hongqi HS5 keep to their dated years, each body under its own name", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })))
    .filter(r => ["PONTIAC", "CHEVROLET", "BMW", "MITSUOKA", "HONDA", "HAVAL", "HONGQI", "GREAT WALL"].includes(r.make));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("PONTIAC", "Sunbird")).toEqual(run(1985, 1995));
  expect(years("PONTIAC", "Sunbird Convertible")).toEqual(run(1985, 1991));
  expect(years("PONTIAC", "Sunbird Wagon")).toEqual(run(1985, 1988));
  for (const model of ["6000", "6000 Wagon"]) expect(years("PONTIAC", model)).toEqual(run(1984, 1991));
  expect(years("PONTIAC", "1000")).toEqual(run(1984, 1987));
  expect(years("PONTIAC", "Sunburst")).toEqual(run(1986, 1989));
  expect(years("PONTIAC", "Turbo Firefly")).toEqual(run(1987, 1990));
  for (const model of ["Parisienne", "Parisienne Wagon"]) expect(years("PONTIAC", model)).toEqual(run(1984, 1986));
  expect(years("PONTIAC", "Safari Wagon")).toEqual(run(1987, 1989));
  expect(years("CHEVROLET", "Sprint")).toEqual(run(1985, 1994));
  expect(years("CHEVROLET", "Turbo Sprint")).toEqual(run(1987, 1990));
  // EPA lists no U.S. Alpina B7 for 2009, 2010 or 2016; the 2022 car is the Alpina B7 xDrive row.
  expect(years("BMW", "Alpina B7")).toEqual([2007, 2008, ...run(2011, 2015), ...run(2017, 2021)]);
  expect(years("BMW", "Alpina B6 Gran Coupe")).toEqual(run(2015, 2019));
  expect(years("BMW", "3 Series Convertible")).toEqual(run(1986, 2013));
  expect(years("MITSUOKA", "Galue")).toEqual(expect.arrayContaining(run(1996, 2019)));
  // No new Viewt was sold in 2011, between the second generation and the third.
  expect(years("MITSUOKA", "Viewt")).toEqual([...run(1993, 2010), ...run(2012, 2023)]);
  expect(years("MITSUOKA", "Nouera")).toEqual(expect.arrayContaining(run(2004, 2010)));
  expect(years("HONDA", "CG 160 Cargo")).toEqual(run(2021, 2026));
  expect(years("HAVAL", "H6GT")).toEqual(run(2022, 2026));
  expect(years("HONGQI", "HS5")).toEqual(run(2019, 2027));
  // The limited Cyber Knight is a 2023 car in the source; no other year is dated.
  expect(years("GREAT WALL", "TANK 300 Cyber Knight")).toEqual([2023]);
});

test("Ram cabs, Japan's Honda and Toyota kei cars and vans, the US Yukon XL and Sierra 2500, the Golf R, Aixam Coupe and Beijing Mofang keep to their dated years, each body under its own name", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, type: r.vehicleTypeId, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })))
    .filter(r => ["RAM", "HONDA", "TOYOTA", "GMC", "VOLKSWAGEN", "AIXAM", "BAIC"].includes(r.make));
  const years = (make: string, model: string, type: number) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase() && r.type === type).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  // 2011 and 2012 since 2.239.0, from the same NHTSA safety ratings.
  for (const model of ["1500 Crew Cab", "1500 Quad Cab"]) expect(years("RAM", model, 3)).toEqual(run(2011, 2026));
  expect(years("RAM", "1500 Regular Cab", 3)).toEqual(run(2011, 2018));
  for (const cab of ["Regular Cab", "Quad Cab", "Crew Cab"]) expect(years("RAM", `1500 Classic ${cab}`, 3)).toEqual(run(2019, 2023));
  for (const cab of ["Regular Cab", "Crew Cab", "Mega Cab"]) {
    expect(years("RAM", `2500 ${cab}`, 3)).toEqual(run(2013, 2026));
    expect(years("RAM", `3500 ${cab}`, 3)).toEqual(run(2013, 2018));
  }
  // The Today and the Z are kei cars here; the scooter and the motorcycle of those names are type 1.
  expect(years("HONDA", "Today", 2)).toEqual(run(1985, 1998));
  expect(years("HONDA", "Today Associe", 2)).toEqual(run(1993, 1996));
  expect(years("HONDA", "Z", 2)).toEqual(run(1998, 2002));
  expect(years("HONDA", "Zest", 2)).toEqual(run(2006, 2012));
  expect(years("TOYOTA", "Prius PHV", 2)).toEqual(run(2012, 2023));
  expect(years("TOYOTA", "RegiusAce", 7)).toEqual(expect.arrayContaining(run(1999, 2019)));
  expect(years("GMC", "Yukon XL", 7)).toEqual(expect.arrayContaining(run(2000, 2027)));
  expect(years("GMC", "Sierra 2500", 3)).toEqual(run(1993, 2004));
  expect(years("VOLKSWAGEN", "Golf R", 2)).toEqual(run(2010, 2027));
  expect(years("AIXAM", "Coupe", 2)).toEqual(run(2012, 2026));
  expect(years("BAIC", "BEIJING Mofang", 2)).toEqual(run(2022, 2024));
});

test("Dutch BMW bodies, the late F-Type, Newmar's Dutch Star, 1980s Mitsubishis, Nissan's high-roof van, the E36 Alpinas and Chevrolet's medium-duty trucks keep to their dated years", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, type: r.vehicleTypeId, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })))
    .filter(r => ["BMW", "JAGUAR", "NEWMAR", "MITSUBISHI", "NISSAN", "RAM", "CHEVROLET"].includes(r.make));
  const years = (make: string, model: string, type: number) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase() && r.type === type).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  // The register shows two 120i Coupes first admitted in 2014, under the three a year needs.
  expect(years("BMW", "120I COUPE", 2)).toEqual(run(2010, 2013));
  expect(years("BMW", "330CI CABRIO", 2)).toEqual(run(2000, 2006));
  expect(years("BMW", "330I TOURING", 2)).toEqual(expect.arrayContaining([...run(2000, 2006), ...run(2015, 2024)]));
  // No 330i Touring in 2013 and 2014: the F31 was sold as the 328i until its 2015 facelift.
  for (const year of [2013, 2014]) expect(years("BMW", "330I TOURING", 2)).not.toContain(year);
  expect(years("BMW", "Alpina B8", 2)).toEqual([...run(1995, 1998), ...run(2022, 2025)]);
  expect(years("BMW", "Alpina B3", 2)).toEqual([...run(1993, 1999), 2024, 2025]);
  expect(years("BMW", "Z3 Coupe", 2)).toEqual(run(1998, 2002));
  expect(years("JAGUAR", "F-Type Convertible", 2)).toEqual(run(2013, 2024));
  expect(years("JAGUAR", "F-Type Coupe", 2)).toEqual(run(2014, 2024));
  for (const model of ["Dutch Star", "Dutch Star 4369"]) expect(years("NEWMAR", model, 7)).toEqual(run(2014, 2027));
  expect(years("MITSUBISHI", "Mighty Max", 3)).toEqual(run(1984, 1996));
  expect(years("MITSUBISHI", "Mirage Wagon", 2)).toEqual(run(1988, 1990));
  expect(years("NISSAN", "NV Cargo High Roof", 3)).toEqual(run(2012, 2021));
  expect(years("NISSAN", "Van Cargo", 3)).toEqual([1987, 1988]);
  expect(years("RAM", "C/V", 3)).toEqual(run(2012, 2015));
  for (const model of ["Low Cab Forward 3500", "Low Cab Forward 4500"]) expect(years("CHEVROLET", model, 3)).toEqual(run(2016, 2027));
  expect(years("CHEVROLET", "Low Cab Forward 5500 XD", 3)).toEqual(run(2017, 2027));
  for (const model of ["Silverado 4500HD", "Silverado 5500HD", "Silverado 6500HD"]) expect(years("CHEVROLET", model, 3)).toEqual(run(2019, 2026));
});

test("Renault's US Alliance family, the UK Focus Estate and i30 Fastback, Yamaha's sport and adventure bikes, Tiffin's Phaeton, MCI coaches and Chatenet's quadricycles keep to their dated years", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, type: r.vehicleTypeId, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })))
    .filter(r => ["RENAULT", "FORD", "HYUNDAI", "YAMAHA", "TIFFIN", "MOTOR COACH INDUSTRIES", "CHATENET"].includes(r.make));
  const years = (make: string, model: string, type: number) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase() && r.type === type).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("RENAULT", "Alliance", 2)).toEqual(run(1983, 1987));
  // Recall filings also name a 1983 and a 1987 Encore; EPA certifies it from 1984 to 1986 only.
  expect(years("RENAULT", "Encore", 2)).toEqual(run(1984, 1986));
  expect(years("RENAULT", "Alliance Convertible", 2)).toEqual([1986, 1987]);
  expect(years("RENAULT", "Fuego", 2)).toEqual(expect.arrayContaining(run(1984, 1986)));
  expect(years("FORD", "Focus Estate", 2)).toEqual(run(2009, 2024));
  expect(years("HYUNDAI", "i30 Fastback", 2)).toEqual(run(2018, 2022));
  expect(years("HYUNDAI", "i30 Fastback N", 2)).toEqual(run(2019, 2022));
  expect(years("YAMAHA", "YZF-R1", 1)).toEqual(run(1998, 2026));
  expect(years("YAMAHA", "YZF-R7", 1)).toEqual(run(2022, 2026));
  expect(years("YAMAHA", "Tenere 700", 1)).toEqual(run(2020, 2026));
  for (const model of ["Phaeton", "Phaeton 37 BH", "Phaeton 40 IH", "Phaeton 44 OH"]) expect(years("TIFFIN", model, 7)).toEqual(run(2020, 2026));
  expect(years("TIFFIN", "Phaeton 35 CH", 7)).toEqual(run(2024, 2026));
  expect(years("TIFFIN", "Phaeton 36 SH", 7)).toEqual(run(2021, 2023));
  for (const model of ["Phaeton 40 AH", "Phaeton 40 QBH", "Phaeton 40 QKH"]) expect(years("TIFFIN", model, 7)).toEqual(run(2020, 2022));
  expect(years("MOTOR COACH INDUSTRIES", "102C3", 5)).toEqual(run(1987, 1993));
  expect(years("MOTOR COACH INDUSTRIES", "D4500", 5)).toEqual(run(2000, 2023));
  expect(years("MOTOR COACH INDUSTRIES", "J4500", 5)).toEqual(run(2001, 2027));
  expect(years("CHATENET", "CH22", 2)).toEqual(run(2004, 2008));
  expect(years("CHATENET", "CH26", 2)).toEqual(run(2009, 2018));
  // One CH40 each in 2025 and 2026: too few to date a year.
  expect(years("CHATENET", "CH40", 2)).toEqual(run(2018, 2024));
  expect(years("CHATENET", "CH46", 2)).toEqual(run(2020, 2026));
});

test("Volkswagen's Chinese Santana and ID. cars, the Kylaq, Indian's Chiefs, Sterling, Vector, late Hombres and NQR/NRR, the Forte GT and New Zealand's Holdens keep to their dated years", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, type: r.vehicleTypeId, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })))
    .filter(r => ["VOLKSWAGEN", "SKODA", "INDIAN", "STERLING MOTOR CAR", "VECTOR AEROMOTIVE CORPORATION", "ISUZU", "KIA", "HOLDEN"].includes(r.make));
  const years = (make: string, model: string, type: number) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase() && r.type === type).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  // The first Santana ended in 2006; the car Shanghai Volkswagen built from 2012 is another one.
  expect(years("VOLKSWAGEN", "Santana", 2)).toEqual([...run(1981, 2006), ...run(2012, 2023)]);
  for (const model of ["ID. Aura T6", "ID. ERA 5X", "ID. ERA 8X"]) expect(years("VOLKSWAGEN", model, 7)).toEqual([2026]);
  expect(years("VOLKSWAGEN", "ID. ERA 5S", 2)).toEqual([2026]);
  expect(years("SKODA", "Kylaq", 7)).toEqual([2025, 2026]);
  expect(years("INDIAN", "Chief Vintage", 1)).toEqual([...run(2014, 2020), 2026]);
  expect(years("INDIAN", "Chief Classic", 1)).toEqual(run(2014, 2019));
  expect(years("INDIAN", "Scout Bobber", 1)).toEqual(run(2018, 2027));
  expect(years("STERLING MOTOR CAR", "825", 2)).toEqual([1987, 1988]);
  expect(years("STERLING MOTOR CAR", "827", 2)).toEqual(run(1988, 1991));
  expect(years("VECTOR AEROMOTIVE CORPORATION", "W8", 2)).toEqual([1992, 1993]);
  expect(years("VECTOR AEROMOTIVE CORPORATION", "M12", 2)).toEqual([1996, 1997]);
  expect(years("ISUZU", "Hombre", 3)).toEqual(run(1996, 2002));
  expect(years("ISUZU", "NQR", 3)).toEqual(run(1999, 2027));
  expect(years("ISUZU", "NRR", 3)).toEqual([...run(1991, 1998), ...run(2011, 2027)]);
  expect(years("ISUZU", "NQR/NRR", 3)).toEqual(run(2005, 2015));
  expect(years("KIA", "Forte GT", 2)).toEqual(run(2020, 2024));
  expect(years("KIA", "Sportage X-pro", 7)).toEqual(run(2023, 2027));
  expect(years("HOLDEN", "Astra", 2)).toEqual([...run(1995, 2010), ...run(2015, 2020)]);
  expect(years("HOLDEN", "Astra Convertible", 2)).toEqual(run(2003, 2009));
  expect(years("HOLDEN", "Vectra", 2)).toEqual(run(1995, 2006));
  expect(years("HOLDEN", "Vectra Hatchback", 2)).toEqual(run(1996, 2007));
});

test("Suzuki's US soft-tops and hardtop, the Chinese TANK 300, Indonesia's Livina, Volkswagen's Cross models, Fendt's Vario tractors, Korea's first Mohave and Turkey's first Symbol keep to their dated years", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, type: r.vehicleTypeId, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })))
    .filter(r => ["SUZUKI", "GWM", "NISSAN", "VOLKSWAGEN", "FENDT", "KIA", "RENAULT"].includes(r.make));
  const years = (make: string, model: string, type: number) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase() && r.type === type).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("SUZUKI", "Samurai Convertible", 7)).toEqual(run(1986, 1994));
  expect(years("SUZUKI", "Samurai Hardtop", 7)).toEqual(run(1987, 1991));
  expect(years("SUZUKI", "Sidekick Convertible", 7)).toEqual(run(1989, 1993));
  expect(years("GWM", "TANK 300", 7)).toEqual(run(2021, 2026));
  // Brazil's Livina ended in 2014; the car Nissan Indonesia sold from 2019 is another one.
  expect(years("NISSAN", "Livina", 7)).toEqual([...run(2009, 2014), ...run(2019, 2022)]);
  expect(years("VOLKSWAGEN", "CrossPolo", 2)).toEqual(run(2006, 2018));
  expect(years("VOLKSWAGEN", "CrossTouran", 2)).toEqual(run(2007, 2014));
  expect(years("VOLKSWAGEN", "CrossGolf", 2)).toEqual(run(2007, 2013));
  const fendt: Record<string, number[]> = {
    "207": run(2010, 2019), "208": run(2010, 2026), "209": run(2010, 2026), "210": run(2010, 2026), "211": run(2010, 2026),
    "309": run(2006, 2016), "310": run(2003, 2020), "311": run(2006, 2026), "312": run(2006, 2026), "313": run(2012, 2026),
    "314": run(2020, 2026), "409": run(2000, 2007), "410": run(2000, 2007), "411": run(2000, 2013), "412": run(2001, 2014),
    "413": run(2007, 2013), "414": run(2007, 2010), "415": run(2007, 2014), "512": run(2013, 2023), "513": run(2013, 2024),
    "514": run(2013, 2026), "516": run(2012, 2026), "616": run(2025, 2026), "618": run(2025, 2026), "620": run(2024, 2026),
    "711": run(2000, 2007), "712": run(1999, 2012), "714": run(1999, 2019), "716": run(1999, 2024), "718": run(2007, 2026),
    "720": run(2011, 2026), "722": run(2011, 2025), "724": run(2011, 2026), "726": run(2024, 2026), "728": run(2023, 2026),
    "815": run(2003, 2007), "818": run(2002, 2011), "820": run(2006, 2012), "822": run(2011, 2013), "824": run(2010, 2019),
    "826": run(2010, 2023), "828": run(2010, 2023), "832": run(2025, 2026), "916": run(1998, 2006), "920": run(2005, 2007),
    "922": run(2007, 2009), "924": run(1999, 2010), "926": run(1996, 2006), "927": run(2007, 2015), "930": run(2003, 2025),
    "933": run(2013, 2015), "936": run(2007, 2026), "939": run(2011, 2023), "942": run(2019, 2026), "1050": run(2016, 2019),
  };
  for (const [number, dated] of Object.entries(fendt)) expect(years("FENDT", `${number} Vario`, 10002)).toEqual(dated);
  expect(years("KIA", "Mohave", 7)).toEqual(run(2008, 2023));
  expect(years("RENAULT", "Symbol", 2)).toEqual(run(1999, 2021));
});

test("Romania's AROs, the Navigator L, Buick's wagons and GNX, Subaru's 3 Door and Impreza bodies, Alfa Romeo's Alfettas and Crosswagon, Mitsuoka's Ryoga and Rock Star, and Suzuki's Every and Landy keep to their dated years", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })))
    .filter(r => ["ARO", "LINCOLN", "BUICK", "SUBARU", "BMW", "ALFA ROMEO", "MITSUOKA", "SUZUKI"].includes(r.make));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("ARO", "IMS 57")).toEqual(run(1957, 1958));
  expect(years("ARO", "M59")).toEqual(run(1959, 1963));
  expect(years("ARO", "M461")).toEqual(run(1964, 1971));
  expect(years("ARO", "24")).toEqual(run(1972, 2003));
  expect(years("ARO", "10")).toEqual(run(1980, 2003));
  expect(years("LINCOLN", "Navigator L")).toEqual(run(2007, 2027));
  expect(years("BUICK", "GNX")).toEqual([1987]);
  expect(years("BUICK", "Century Wagon")).toEqual(run(1984, 1996));
  expect(years("BUICK", "Skyhawk Wagon")).toEqual(run(1984, 1989));
  expect(years("BUICK", "Roadmaster Wagon")).toEqual(run(1991, 1996));
  expect(years("SUBARU", "3 Door")).toEqual(run(1986, 1989));
  expect(years("SUBARU", "Impreza 4-Door")).toEqual(run(2010, 2023));
  expect(years("SUBARU", "Impreza 5-Door")).toEqual(run(2010, 2023));
  expect(years("BMW", "M4 Convertible")).toEqual(run(2014, 2027));
  // 1991 and 2022 are registration years older releases published.
  expect(years("ALFA ROMEO", "Alfetta")).toEqual([...run(1972, 1984), 1991, 2022]);
  expect(years("ALFA ROMEO", "Alfetta GT")).toEqual(run(1974, 1979));
  expect(years("ALFA ROMEO", "Alfetta GTV")).toEqual(run(1976, 1982));
  expect(years("ALFA ROMEO", "Crosswagon Q4")).toEqual(run(2004, 2006));
  expect(years("MITSUOKA", "Ryoga")).toEqual(run(1998, 2004));
  // Mitsuoka built all 200 Rock Stars by 2021; 2023 is a Malaysian registration year.
  expect(years("MITSUOKA", "Rock Star")).toEqual([...run(2019, 2021), 2023]);
  expect(years("SUZUKI", "Every")).toEqual(run(1985, 2026));
  expect(years("SUZUKI", "Landy").filter(year => year >= 2007)).toEqual(run(2007, 2026));
});

test("Volkswagen's Chinese line-up, Ski-Doo's snowmobiles, Chile's Evoltis, Daihatsu's Wake and Sonica and Alfa Romeo's 1970s and 1980s cars keep to their dated years", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })))
    .filter(r => ["VOLKSWAGEN", "SKI-DOO", "SUBARU", "DAIHATSU", "ALFA ROMEO"].includes(r.make));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("VOLKSWAGEN", "ID. UNYX")).toEqual([2024]);
  expect(years("VOLKSWAGEN", "ID. UNYX 06")).toEqual(run(2025, 2026));
  for (const model of ["ID. UNYX 07", "ID. UNYX 08", "ID. UNYX 09", "ID. ERA 9X"]) expect(years("VOLKSWAGEN", model)).toEqual([2026]);
  expect(years("VOLKSWAGEN", "Talagon")).toEqual(run(2021, 2026));
  for (const model of ["MXZ", "MXZ Neo", "Renegade", "Summit", "Skandic"]) expect(years("SKI-DOO", model)).toEqual(run(2024, 2027));
  // BRP lists the electric sleds for 2026 only.
  for (const model of ["Expedition Electric", "Grand Touring Electric"]) expect(years("SKI-DOO", model)).toEqual([2026]);
  expect(years("SUBARU", "Evoltis")).toEqual(run(2021, 2027));
  expect(years("DAIHATSU", "Wake").filter(year => year <= 2022)).toEqual(run(2014, 2022));
  expect(years("DAIHATSU", "Sonica")).toEqual(run(2006, 2009));
  expect(years("ALFA ROMEO", "6")).toEqual(run(1979, 1986));
  expect(years("ALFA ROMEO", "Alfasud Giardinetta")).toEqual(run(1976, 1981));
  expect(years("ALFA ROMEO", "33 Giardinetta")).toEqual(run(1984, 1988));
  expect(years("ALFA ROMEO", "33 Sport Wagon")).toEqual(run(1988, 1994));
  expect(years("ALFA ROMEO", "Arna")).toEqual(run(1983, 1987));
  expect(years("ALFA ROMEO", "GT V6 2.5")).toEqual(run(1984, 1985));
  expect(years("ALFA ROMEO", "Spider Veloce 2000")).toEqual(run(1984, 1985));
  expect(years("ALFA ROMEO", "Spider").filter(year => year < 1990)).toEqual(run(1966, 1989));
});

test("Jaguar's UK X-Type Estate is its own model in the years Jaguar UK offered it, and the saloon stays the X-Type", () => {
  for (const year of [2004, 2005, 2006, 2007, 2008, 2009]) {
    const hit = searchVehicles(`${year} Jaguar X-Type Estate`, { fuzzy: false }).find(r => r.kind === "model");
    expect(hit).toMatchObject({ makeId: 442, matchKind: "exact", modelName: "X-Type Estate" });
    expect(hit?.years).toContain(year);
    expect(searchVehicles(`${year} Jaguar X-Type`, { fuzzy: false }).find(r => r.kind === "model")?.modelName.toUpperCase()).toMatch(/^X[ -]TYPE$/);
  }
});

test("Bugatti's Bolide and La Voiture Noire and BMW's 2002 Turbo are their own models in the years a source dates", () => {
  const years = (make: string, model: string) => getAvailableYears().filter(year =>
    getModels({ year }).some(m => m.makeName === make && m.modelName === model)).sort((a, b) => a - b);
  expect(years("BUGATTI", "Bolide")).toEqual([2024, 2025]);
  expect(years("BUGATTI", "La Voiture Noire")).toEqual([2021]);
  expect(years("BMW", "2002 Turbo")).toEqual([1974, 1975]);
  // BMW Group Classic: built 01/1968 to 10/1975. The later years are registration records.
  expect(years("BMW", "2002").filter(year => year < 1990)).toEqual([1968, 1969, 1970, 1971, 1972, 1973, 1974, 1975]);
});

test("BMW's first 6 Series and Z1, Honda's Vamos, Buick's GS and the long Kangoo and G 500 keep to their dated years", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })))
    .filter(r => ["BMW", "HONDA", "BUICK", "RENAULT", "GENESIS", "MERCEDES-BENZ"].includes(r.make));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("BMW", "630 CS")).toEqual(run(1976, 1979));
  expect(years("BMW", "633 CSi")).toEqual(run(1976, 1984));
  expect(years("BMW", "628 CSi")).toEqual(run(1979, 1987));
  expect(years("BMW", "635 CSi")).toEqual(run(1978, 1989));
  expect(years("BMW", "M635 CSi")).toEqual(run(1984, 1989));
  expect(years("BMW", "6 Series").filter(year => year < 1990)).toEqual(run(1976, 1989));
  expect(years("BMW", "Z1").filter(year => year < 1992)).toEqual(run(1988, 1991));
  expect(years("BMW", "523i Touring")).toEqual(run(2010, 2020));
  expect(years("HONDA", "Vamos")).toEqual(run(1999, 2018));
  expect(years("HONDA", "Vamos Hobio")).toEqual(run(2003, 2018));
  expect(years("HONDA", "N-BOX")[0]).toBe(2011);
  for (const model of ["GS", "GS 455", "GS 455 Convertible"]) expect(years("BUICK", model)).toEqual([1970]);
  expect(years("BUICK", "Somerset Regal")).toEqual([1985]);
  expect(years("BUICK", "Somerset")).toEqual([1986, 1987]);
  expect(years("BUICK", "Funeral Coach/Hearse")).toEqual([1996]);
  expect(years("RENAULT", "Kangoo Van L2")).toEqual(run(2023, 2026));
  expect(years("GENESIS", "Electrified GV70")).toEqual(run(2023, 2027));
  expect(years("MERCEDES-BENZ", "G500L")).toEqual(run(1998, 2010));
});

test("Subaru's Impreza Sports Wagon is its own model for 1992-2007, never the Impreza saloon or the later 5-door hatchback", () => {
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(getAvailableYears().filter(year => getModels({ year }).some(m => m.makeId === 523 && m.modelName === "Impreza Sports Wagon")).sort((a, b) => a - b)).toEqual(run(1992, 2007));
  for (const year of [1996, 2003, 2007]) {
    expect(searchVehicles(`${year} Subaru Impreza Sports Wagon`, { fuzzy: false }).find(r => r.kind === "model")).toMatchObject({ makeId: 523, matchKind: "exact", modelName: "Impreza Sports Wagon" });
    expect(searchVehicles(`${year} Subaru Impreza`, { fuzzy: false }).find(r => r.kind === "model")?.modelName.toUpperCase()).toBe("IMPREZA");
  }
});

test("the Toyota Avensis estate runs 1998-2018 under the names it was sold by, never the saloon", () => {
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const cases: Array<[string, number, number]> = [["Avensis Estate", 1998, 2002], ["Avensis Tourer", 2003, 2014], ["Avensis Touring Sports", 2015, 2018]];
  for (const [name, from, to] of cases) {
    expect(getAvailableYears().filter(year => getModels({ year }).some(m => m.makeId === 448 && m.modelName.toLowerCase() === name.toLowerCase())).sort((a, b) => a - b)).toEqual(run(from, to));
    for (const year of [from, to]) {
      expect(searchVehicles(`${year} Toyota ${name}`, { fuzzy: false }).find(r => r.kind === "model")?.modelName.toLowerCase()).toBe(name.toLowerCase());
      expect(searchVehicles(`${year} Toyota Avensis`, { fuzzy: false }).find(r => r.kind === "model")?.modelName.toUpperCase()).toBe("AVENSIS");
    }
  }
});

test("European and Japanese estates dated by the Dutch register and Carsensor keep their own names, never the saloon or the hatchback", () => {
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const cases: Array<[string, number, string, string, number, number]> = [
    ["Toyota", 448, "Corolla Estate", "COROLLA", 1998, 2007],
    ["Mazda", 473, "6 Estate", "6", 2002, 2011],
    ["Mazda", 473, "6 Tourer", "6", 2012, 2024],
    ["Citroen", 100102, "C5 Estate", "C5", 2001, 2007],
    ["Nissan", 478, "Primera Estate", "PRIMERA", 1998, 2007],
    ["Volkswagen", 482, "Polo Estate", "POLO", 1998, 2001],
    ["Mitsubishi", 481, "Galant Estate", "GALANT", 1997, 2004],
    ["Subaru", 523, "Legacy Touring Wagon", "LEGACY", 2002, 2014],
  ];
  for (const [make, makeId, name, plain, from, to] of cases) {
    const carried = getAvailableYears().filter(year => getModels({ year }).some(m => m.makeId === makeId && m.modelName.toLowerCase() === name.toLowerCase()));
    expect(carried.sort((a, b) => a - b), name).toEqual(run(from, to));
    for (const year of [from, to]) {
      expect(searchVehicles(`${year} ${make} ${name}`, { fuzzy: false }).find(r => r.kind === "model")?.modelName.toLowerCase()).toBe(name.toLowerCase());
      expect(searchVehicles(`${year} ${make} ${plain}`, { fuzzy: false }).find(r => r.kind === "model")?.modelName.toUpperCase()).toBe(plain);
    }
  }
});

test("three-door hatchbacks counted by the Dutch register are rows of their own, and the plain name stays the plain car", () => {
  const observed = JSON.parse(readFileSync(new URL("../data/evidence/rdw-nl-body-derivatives-observed.json", import.meta.url), "utf8")) as {
    derivatives: { make: string; model: string; doors?: number; years: { year: number }[] }[];
  };
  const threeDoors = observed.derivatives.filter(row => row.doors === 2);
  expect(threeDoors.length).toBe(45);
  expect(threeDoors.reduce((sum, row) => sum + row.years.length, 0)).toBe(446);
  const carried = new Set(getAvailableYears().flatMap(year => getModels({ year }).map(m => `${year} ${m.makeName} ${m.modelName}`.toUpperCase())));
  for (const { make, model: name, years } of threeDoors) {
    const plain = name.replace(/ (3-DOOR|COUPE|SC)$/, "");
    for (const { year } of years) for (const row of [name, plain]) expect(carried.has(`${year} ${make} ${row}`), `${year} ${make} ${row}`).toBe(true);
  }
  // Every row's first and last year is searched in scripts/fixtures/resolution-replay.json.
  const model = (query: string) => searchVehicles(query, { fuzzy: false }).find(r => r.kind === "model")?.modelName.toUpperCase();
  for (const [query, plain, named] of [["2005 Volkswagen Golf", "GOLF", "3-Door"], ["2010 Mazda 2", "2", "3-Door"], ["2003 Peugeot 206", "206", "3-Door"], ["2007 Citroen C4", "C4", "Coupe"], ["2012 SEAT Ibiza", "IBIZA", "SC"]] as const) {
    expect(model(query), query).toBe(plain);
    expect(model(`${query} ${named}`), `${query} ${named}`).toBe(`${plain} ${named.toUpperCase()}`);
  }
  // Generations sold without a three-door have no such row.
  for (const query of ["2015 Ford Focus 3-Door", "2021 Volkswagen Golf 3-Door", "2016 Renault Clio 3-Door", "2008 Kia Picanto 3-Door"]) expect(model(query), query).toBeUndefined();
});

test("vans counted by the Dutch register are rows of their own by body and length, and the plain name stays the plain vehicle", () => {
  const observed = JSON.parse(readFileSync(new URL("../data/evidence/rdw-nl-body-derivatives-observed.json", import.meta.url), "utf8")) as {
    derivatives: { make: string; model: string; van?: unknown; years: { year: number }[] }[];
  };
  const vans = observed.derivatives.filter(row => row.van);
  expect(vans.length).toBe(43);
  expect(vans.reduce((sum, row) => sum + row.years.length, 0)).toBe(685);
  const carried = new Set(getAvailableYears().flatMap(year => getModels({ year }).map(m => `${year} ${m.makeName} ${m.modelName}`.toUpperCase())));
  for (const { make, model: name, years } of vans) {
    const plain = name.replace(/ (CREW VAN|MAXI VAN|VAN|CARGO|MIXTO)( L2| MAXI| XL| LONG| COMPACT)?$/, "");
    for (const { year } of years) for (const row of [name, plain]) {
      // The register names every Combo of 1996-1998 a Combo Van.
      if (row === "COMBO" && year < 1999) continue;
      expect(carried.has(`${year} ${make} ${row}`), `${year} ${make} ${row}`).toBe(true);
    }
  }
  // Every row's first and last year is searched in scripts/fixtures/resolution-replay.json.
  const model = (query: string) => searchVehicles(query, { fuzzy: false }).find(r => r.kind === "model")?.modelName.toUpperCase();
  for (const [query, ...bodies] of [
    ["2018 Renault Trafic", "Van", "Van L2", "Crew Van"], ["2016 Ford Transit Connect", "Van", "Van L2"], ["2021 Opel Vivaro", "Van", "Van L2", "Crew Van", "Combi"],
    ["2012 Volkswagen Caddy", "Van", "Maxi Van"], ["2022 Volkswagen Caddy", "Cargo", "Cargo Maxi"], ["2018 Mercedes-Benz Vito", "Van", "Mixto"], ["2019 Toyota Proace", "Van", "Van Compact", "Van Long", "Crew Van"],
  ] as const) {
    const plain = query.replace(/^\d+ (Mercedes-Benz|\w+) /, "").toUpperCase();
    expect(model(query), query).toBe(plain);
    for (const body of bodies) expect(model(`${query} ${body}`), `${query} ${body}`).toBe(`${plain} ${body.toUpperCase()}`);
  }
  // No register row: the Berlingo and the Transit Connect have no crew van there, and the Primastar was not sold in 2018.
  for (const query of ["2016 Citroen Berlingo Crew Van", "2016 Ford Transit Connect Crew Van", "2018 Nissan Primastar Van", "2024 Volkswagen Caddy Van"]) expect(model(query), query).toBeUndefined();
});

test("Chevrolet's classics, full-size Blazers and heaviest Low Cab Forwards, Audi's 4000, Saturn's L-Series, the Caterham Classic and Supersport and the Africa Twin keep to their dated years", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })))
    .filter(r => ["CHEVROLET", "AUDI", "SATURN", "CONSULIER GTP", "CATERHAM", "HONDA"].includes(r.make));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  // No 1983 Corvette was sold.
  expect(years("CHEVROLET", "Corvette")).toEqual([...run(1953, 1982), ...run(1984, 2027)]);
  expect(years("CHEVROLET", "Corvette Coupe").filter(year => year < 1994)).toEqual(run(1963, 1982));
  expect(years("CHEVROLET", "Corvette Convertible").filter(year => year < 1986)).toEqual(run(1963, 1975));
  expect(years("CHEVROLET", "Camaro").filter(year => year < 2003)).toEqual(run(1967, 2002));
  expect(years("CHEVROLET", "Camaro SS").filter(year => year < 2000)).toEqual(run(1967, 1972));
  expect(years("CHEVROLET", "Camaro Convertible").filter(year => year < 1987)).toEqual(run(1967, 1969));
  expect(years("CHEVROLET", "Chevelle")).toEqual(run(1964, 1977));
  expect(years("CHEVROLET", "Chevelle Convertible")).toEqual(run(1964, 1972));
  expect(years("CHEVROLET", "Chevelle Wagon")).toEqual(run(1964, 1977));
  expect(years("CHEVROLET", "Chevelle Malibu SS")).toEqual([1964, 1965]);
  expect(years("CHEVROLET", "Chevelle SS")).toEqual(run(1966, 1973));
  expect(years("CHEVROLET", "K10 Blazer 4WD")).toEqual(run(1984, 1986));
  expect(years("CHEVROLET", "V10 Blazer 4WD")).toEqual([1987, 1988]);
  expect(years("CHEVROLET", "S-10 Blazer").filter(year => year < 1999)).toEqual(run(1984, 1994));
  for (const model of ["Blazer V1500 4WD", "Suburban V1500 4WD", "R1500 Suburban 2WD"]) expect(years("CHEVROLET", model)).toEqual(run(1989, 1991));
  expect(years("CHEVROLET", "Suburban")).toEqual(run(1984, 2027));
  expect(years("CHEVROLET", "Low Cab Forward 6500 XD")).toEqual(run(2018, 2027));
  expect(years("CHEVROLET", "Low Cab Forward 7500 XD")).toEqual(run(2020, 2027));
  for (const model of ["4000", "Coupe GT"]) expect(years("AUDI", model)).toEqual(run(1984, 1987));
  for (const model of ["L200", "LW200"]) expect(years("SATURN", model)).toEqual(run(2001, 2003));
  for (const model of ["L300", "LW300"]) expect(years("SATURN", model)).toEqual(run(2001, 2005));
  expect(years("CONSULIER GTP", "GTP")).toEqual(run(1990, 2026));
  expect(years("CATERHAM", "Seven Classic")).toEqual(run(2000, 2012));
  expect(years("CATERHAM", "Seven Supersport")).toEqual(run(2011, 2013));
  expect(years("HONDA", "Africa Twin")).toEqual([...run(1988, 2000), ...run(2016, 2019)]);
});

test("pickup cabs dated by NHTSA's safety ratings and the makers' own pages are rows of their own, and the plain name stays the plain truck", () => {
  const model = (query: string) => searchVehicles(query, { fuzzy: false }).find(r => r.kind === "model")?.modelName.toUpperCase();
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const byYear = new Map<number, Set<string>>();
  const carried = (year: number) => {
    if (!byYear.has(year)) byYear.set(year, new Set(getModels({ year }).map(m => `${m.makeName} ${m.modelName}`.toUpperCase())));
    return byYear.get(year)!;
  };
  for (const [name, cab, years] of [
    ["Chevrolet Silverado 1500", "Extended Cab", range(2000, 2013)], ["Chevrolet Silverado 1500", "Double Cab", range(2014, 2027)],
    ["Chevrolet Silverado 1500", "Regular Cab", range(2004, 2027)], ["Chevrolet Silverado 1500", "Crew Cab", range(2004, 2027)],
    ["GMC Sierra 1500", "Extended Cab", range(2000, 2013)], ["GMC Sierra 1500", "Double Cab", range(2014, 2027)],
    ["GMC Sierra 1500", "Regular Cab", range(2004, 2027)], ["GMC Sierra 1500", "Crew Cab", range(2004, 2027)],
    ["Dodge Ram 1500", "Quad Cab", range(2002, 2010)], ["Dodge Ram 1500", "Regular Cab", range(2002, 2010)], ["Dodge Ram 1500", "Crew Cab", [2009, 2010]],
    ["Ford Ranger", "Super Cab", range(2000, 2023)], ["Ford Ranger", "Regular Cab", range(2001, 2011)], ["Ford Ranger", "SuperCrew", range(2019, 2027)],
    ["Mazda BT-50", "Freestyle Cab", range(2011, 2026)],
    ["Isuzu D-MAX", "Space Cab Chassis", range(2010, 2026)],
  ] as const) {
    const [, ...nameplate] = name.split(" ");
    const row = `${nameplate.join(" ")} ${cab}`.toUpperCase();
    for (const year of years) expect(carried(year).has(`${name} ${cab}`.toUpperCase()), `${year} ${name} ${cab}`).toBe(true);
    for (const year of [years[0], years.at(-1)]) expect(model(`${year} ${name} ${cab}`), `${year} ${name} ${cab}`).toBe(row);
  }
  for (const [query, plain] of [["2024 Chevrolet Silverado", "SILVERADO"], ["2024 GMC Sierra", "SIERRA"], ["2006 Dodge Ram 1500", "RAM 1500"], ["2016 Ford Ranger", "RANGER"]]) expect(model(query), query).toBe(plain);
  // General Motors renamed its extended cab for 2014.
  for (const query of ["2014 Chevrolet Silverado 1500 Extended Cab", "2013 GMC Sierra 1500 Double Cab"]) expect(model(query), query).toBeUndefined();
});

test("Daewoo's Korean range, Cadillac's 1980s sedans, the Wagon R and Solio families, the Nexon and Safari Storme, Nissan's older imports and the Starlet keep to their dated years", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, name: `${r.makeName} ${r.modelName}`.toUpperCase() })));
  const years = (name: string) => [...new Set(rows.filter(r => r.name === name.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  for (const [name, from, to] of [
    ["Daewoo Tosca", 2006, 2010], ["Daewoo Winstorm", 2006, 2010], ["Daewoo Winstorm MAXX", 2008, 2010], ["Daewoo Gentra", 2005, 2010], ["Daewoo Gentra X", 2007, 2010],
    ["Daewoo Lacetti", 2003, 2008], ["Daewoo Lacetti Premiere", 2008, 2010], ["Daewoo Veritas", 2008, 2010], ["Daewoo Matiz Creative", 2009, 2010],
    ["Citroen XM Break", 1992, 1993], ["Citroen CX Estate", 1988, 1989], ["Cadillac Fleetwood", 1984, 1996], ["Cadillac Brougham", 1987, 1992],
    ["Suzuki Wagon R", 1993, 2026], ["Suzuki Wagon R Stingray", 2007, 2022], ["Suzuki Wagon R Smile", 2021, 2026], ["Suzuki Solio", 2001, 2026], ["Suzuki Solio Bandit", 2012, 2026],
    ["Tata Nexon", 2017, 2026], ["Tata Safari Storme", 2012, 2018], ["Toyota Yaris Sedan", 2007, 2011], ["Toyota Starlet 3-Door", 1978, 1989],
  ] as const) expect(years(name).filter(year => name !== "Cadillac Fleetwood" || year < 1997), name).toEqual(run(from, to));
  for (const [name, from, to] of [["Cadillac DeVille", 1984, 2005], ["Nissan Cedric", 1981, 2001], ["Nissan Laurel", 1980, 2002], ["Nissan Cefiro", 1988, 2003], ["Nissan 180SX", 1989, 1998], ["Nissan Safari", 1980, 1998], ["Toyota Starlet", 1978, 2000]] as const) {
    expect(years(name).filter(year => year <= to), name).toEqual(run(from, to));
  }
  expect(years("Nissan Gloria").filter(year => year < 1994)).toEqual(run(1987, 1993));
  expect(years("Nissan S-Cargo")).toEqual([1989]);
  // Toyota built its Classic in 1996 only; the 1998 row is a register year.
  expect(years("Toyota Classic")).toEqual([1996, 1998]);
});

test("hatchbacks, estates and open bodies counted by the Dutch register are rows of their own, and the plain name stays the plain car", () => {
  const observed = JSON.parse(readFileSync(new URL("../data/evidence/rdw-nl-body-derivatives-observed.json", import.meta.url), "utf8")) as {
    derivatives: { make: string; model: string; years: { year: number }[] }[];
  };
  const names = ["RIO HATCHBACK", "ALMERA 5-DOOR", "AVENSIS LIFTBACK", "COROLLA LIFTBACK", "COROLLA HATCHBACK", "LAGUNA HATCHBACK", "LAGUNA ESTATE", "LAGUNA COUPE", "VECTRA HATCHBACK", "6 HATCHBACK", "MONDEO HATCHBACK", "MONDEO ESTATE", "TIPO HATCHBACK", "RAPID SPACEBACK", "CLK CABRIOLET", "CROSSFIRE ROADSTER", "MEGANE COUPE-CABRIOLET", "MEGANE COUPE", "CLS SHOOTING BRAKE", "ENYAQ COUPE", "UP 5-DOOR", "740 ESTATE", "940 ESTATE", "960 ESTATE", "CIVIC 5 DR"];
  const bodies = observed.derivatives.filter(row => names.includes(row.model));
  expect(bodies.length).toBe(names.length);
  expect(bodies.reduce((sum, row) => sum + row.years.length, 0)).toBe(268);
  const carried = new Set(getAvailableYears().flatMap(year => getModels({ year }).map(m => `${year} ${m.makeName} ${m.modelName}`.toUpperCase())));
  for (const { make, model: name, years } of bodies) for (const { year } of years) expect(carried.has(`${year} ${make} ${name}`), `${year} ${make} ${name}`).toBe(true);
  // Every row's first and last year is searched in scripts/fixtures/resolution-replay.json.
  const model = (query: string) => searchVehicles(query, { fuzzy: false }).find(r => r.kind === "model")?.modelName.toUpperCase();
  for (const [query, plain, named] of [["2005 Mazda 6", "6", "Hatchback"], ["2010 Ford Mondeo", "MONDEO", "Hatchback"], ["2015 Skoda Rapid", "RAPID", "Spaceback"], ["2017 Fiat Tipo", "TIPO", "Hatchback"]] as const) {
    expect(model(query), query).toBe(plain);
    expect(model(`${query} ${named}`), `${query} ${named}`).toBe(`${plain} ${named.toUpperCase()}`);
  }
  // Generations sold without the body have no such row.
  for (const query of ["2018 Mazda 6 Hatchback", "2015 Toyota Avensis Liftback", "2021 Mercedes-Benz CLS Shooting Brake", "2003 Chrysler Crossfire Roadster"]) expect(model(query), query).toBeUndefined();
});

test("Federal Coach's 1995 coaches, the Low Cab Forward HD and XD, the 1958 Chevrolets and the Astra estate keep to their dated years", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })))
    .filter(r => ["FEDERAL COACH", "CHEVROLET", "OPEL"].includes(r.make));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  // EPA lists the coachbuilder's vehicles under its own name in 1995 only.
  const coaches = ["24E", "85J", "Eagle", "Formal", "Heritage", "Lincoln 100J", "Lincoln 24E", "Lincoln 85J", "Lincoln Eagle/Windsor", "Lincoln Eaton", "Lincoln Stratford", "Renaissance", "Six Door", "Windsor"];
  expect([...new Set(rows.filter(r => r.make === "FEDERAL COACH").map(r => r.model))].sort()).toEqual(coaches.map(name => name.toUpperCase()).sort());
  for (const name of coaches) expect(years("FEDERAL COACH", name), name).toEqual([1995]);
  for (const name of ["4500 HD", "4500 XD"]) expect(years("CHEVROLET", `Low Cab Forward ${name}`), name).toEqual(run(2017, 2027));
  expect(years("CHEVROLET", "Low Cab Forward 5500 HD")).toEqual(run(2016, 2024));
  expect(years("CHEVROLET", "Low Cab Forward 3500 HD")).toEqual(run(2016, 2019));
  for (const name of ["Bel Air Impala Sport Coupe", "Bel Air Impala Convertible", "Biscayne", "Delray", "Brookwood", "Yeoman"]) expect(years("CHEVROLET", name), name).toEqual([1958]);
  expect(years("CHEVROLET", "Bel Air")).toContain(1958);
  expect(years("OPEL", "Astra Station Wagon")).toEqual(run(1991, 2014));
});

test("the short, raised and long bodies the Dutch register tells apart by doors, length and wheelbase are rows of their own", () => {
  const observed = JSON.parse(readFileSync(new URL("../data/evidence/rdw-nl-body-derivatives-observed.json", import.meta.url), "utf8")) as {
    derivatives: { make: string; model: string; years: { year: number }[] }[];
  };
  const names = ["LOGAN MCV STEPWAY", "LOGAN MCV", "FREELANDER 3-DOOR", "LAND CRUISER 90 3-DOOR", "LAND CRUISER 120 3-DOOR", "WRANGLER 2-DOOR", "A CLASS HATCHBACK", "TIGUAN ALLSPACE", "OMEGA CARAVAN", "VECTRA STATION WAGON"];
  const bodies = observed.derivatives.filter(row => names.includes(row.model));
  expect(bodies.length).toBe(names.length);
  expect(bodies.reduce((sum, row) => sum + row.years.length, 0)).toBe(91);
  const carried = new Set(getAvailableYears().flatMap(year => getModels({ year }).map(m => `${year} ${m.makeName} ${m.modelName}`.toUpperCase())));
  for (const { make, model: name, years } of bodies) for (const { year } of years) expect(carried.has(`${year} ${make} ${name}`), `${year} ${make} ${name}`).toBe(true);
  // Every row's first and last year is searched in scripts/fixtures/resolution-replay.json.
  const model = (query: string) => searchVehicles(query, { fuzzy: false }).find(r => r.kind === "model")?.modelName.toUpperCase();
  for (const [query, plain] of [["2010 Jeep Wrangler", "WRANGLER"], ["2003 Land Rover Freelander", "FREELANDER"], ["2019 Volkswagen Tiguan", "TIGUAN"], ["2018 Dacia Logan MCV", "LOGAN MCV"]] as const) expect(model(query), query).toBe(plain);
  // Years and generations without the body have no such row.
  for (const query of ["2008 Land Rover Freelander 3-Door", "2016 Dacia Logan MCV Stepway", "2005 Jeep Wrangler 2-Door", "2026 Volkswagen Tiguan Allspace"]) expect(model(query), query).toBeUndefined();
});

test("the Mustang GT, Pinto, Police Interceptor Sedan, S-Presso, Omega, Levin and Trueno keep to their dated years", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("FORD", "Mustang GT")).toEqual(expect.arrayContaining(run(1982, 1996)));
  // The GT left the range after 1969 and came back in 1982.
  expect(years("FORD", "Mustang GT")).not.toContain(1981);
  expect(years("FORD", "Pinto")).toEqual(run(1971, 1980));
  expect(years("FORD", "Police Interceptor Sedan")).toEqual(run(2013, 2019));
  expect(years("FORD", "Postal Vehicle")).toEqual([2000]);
  expect(years("FORD", "Th!nk")).toEqual([2001]);
  expect(years("DODGE", "CSX")).toEqual([1989]);
  // Two cars: the 1986 GLH-S is an Omni, the 1987 one a Charger.
  expect(years("DODGE", "GLH-S")).toEqual([1986]);
  expect(years("DODGE", "Charger GLH-S")).toEqual([1987]);
  expect(years("DODGE", "Grand Caravan")).toEqual(run(1987, 2023));
  expect(years("EVANS AUTOMOBILES", "Series 1")).toEqual(run(1989, 1991));
  expect(years("SUZUKI", "S-Presso")).toEqual(run(2020, 2026));
  expect(years("OPEL", "Corsa")).toEqual(run(1990, 2026));
  expect(years("OPEL", "Omega")).toEqual(run(1986, 2003));
  expect(years("OPEL", "Omega Caravan")).toEqual(run(1987, 2003));
  for (const name of ["Corolla Levin", "Sprinter Trueno"]) expect(years("TOYOTA", name), name).toEqual(expect.arrayContaining(run(1981, 2000)));
  // The BYD "New e2" sold in Uruguay is the Dolphin: 2023 to 2026 are dated by Chinese sources instead (2.264.0).
  expect(years("BYD", "e2")).toEqual(run(2019, 2026));
});

test("the UK three-door Corsa and Astra H, the Astra GTC and the Changan CS15 keep to their dated years", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("VAUXHALL", "Corsa 3-Door")).toEqual(run(2007, 2019));
  expect(years("VAUXHALL", "Astra Sport Hatch")).toEqual(run(2005, 2011));
  expect(years("VAUXHALL", "Astra GTC")).toEqual(run(2011, 2018));
  // Changan issued no 2018 model year.
  expect(years("CHANGAN", "CS15")).toEqual([2016, 2017, 2019, 2020, 2021, 2026]);
  // The plain names stay the plain cars.
  for (const model of ["Corsa", "Astra"]) expect(years("VAUXHALL", model), model).toEqual(expect.arrayContaining(run(2005, 2019)));
});

test("the Vauxhall estates keep to the years of Vauxhall's price guides", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })));
  const years = (model: string) => [...new Set(rows.filter(r => r.make === "VAUXHALL" && r.model === model).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("ASTRA ESTATE")).toEqual(run(2007, 2010));
  expect(years("ASTRA SPORTS TOURER")).toEqual(run(2011, 2026));
  expect(years("VECTRA ESTATE")).toEqual([2007, 2008]);
  expect(years("INSIGNIA SPORTS TOURER")).toEqual(run(2009, 2018));
  // The hatchback is on sale beside the 2026 estate, so the plain name is never the estate.
  expect(years("ASTRA")).toContain(2026);
});

test("the plain Mustang runs from 1979 and the Chinese e2 to 2026, each beside its own namesakes", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("FORD", "Mustang")).toEqual(expect.arrayContaining(run(1979, 1990)));
  // The GT came back in 1982 and the convertible in 1983: the plain rows do not move them.
  for (const year of [1979, 1980, 1981]) expect(years("FORD", "Mustang GT")).not.toContain(year);
  for (const year of [1979, 1980, 1981, 1982]) expect(years("FORD", "Mustang Convertible")).not.toContain(year);
  expect(years("BYD", "e2")).toEqual(run(2019, 2026));
});

test("Australian cab chassis rows keep to their cab, and the 2.265.0 widenings to their dated years", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase(), type: r.vehicleTypeId })));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("TOYOTA", "HiLux Single Cab Chassis")).toEqual(run(2005, 2026));
  expect(years("TOYOTA", "HiLux Double Cab Chassis")).toEqual(run(2014, 2026));
  // The extra cab-chassis was dropped with the new generation and brought back in September 2017.
  expect(years("TOYOTA", "HiLux Extra Cab Chassis")).toEqual([2014, 2015, ...run(2017, 2026)]);
  // The double cab joined the LandCruiser 79 in 2012.
  expect(years("TOYOTA", "LandCruiser 79 Single Cab Chassis")).toEqual(run(2007, 2026));
  expect(years("TOYOTA", "LandCruiser 79 Double Cab Chassis")).toEqual(run(2012, 2026));
  expect(years("MAZDA", "BT-50 Single Cab Chassis")).toEqual(run(2006, 2026));
  expect(years("MAZDA", "BT-50 Dual Cab Chassis")).toEqual(run(2016, 2026));
  expect(years("MAZDA", "BT-50 Freestyle Cab Chassis")).toEqual(run(2014, 2026));
  expect(years("MITSUBISHI", "Triton Single Cab Chassis")).toEqual(run(2010, 2026));
  expect(years("MITSUBISHI", "Triton Club Cab Chassis")).toEqual(run(2012, 2026));
  expect(years("MITSUBISHI", "Triton Double Cab Chassis")).toEqual(run(2016, 2026));
  for (const row of rows.filter(r => /(HILUX|LANDCRUISER 79|BT-50|TRITON) .*CAB CHASSIS$/.test(r.model))) expect(row.type, row.model).toBe(3);

  expect(years("ACURA", "Legend")).toEqual(run(1986, 1995));
  // The coupe came a year after the sedan.
  expect(years("ACURA", "Legend Coupe")).toEqual(run(1987, 1995));
  expect(years("ACURA", "Integra")).toEqual(expect.arrayContaining(run(1986, 2001)));
  // The XJ changed over in 2004 without a Super V8.
  expect(years("JAGUAR", "Super V8")).toEqual([2002, 2003, ...run(2005, 2009)]);
  expect(years("HONDA", "Civic CRX")).toEqual(run(1984, 1991));
  expect(years("HONDA", "Accord")).toEqual(run(1977, 2027));
  expect(years("HONDA", "Accord Sedan")).toEqual(expect.arrayContaining(run(1984, 1992)));
  expect(years("LAND ROVER", "Range Rover Sport SVR")).toEqual(run(2015, 2022));
  // No Defender was built between the first one, which ended in 2016, and the new one of 2020.
  expect(years("LAND ROVER", "Defender 90")).toEqual([...run(1984, 2016), ...run(2021, 2027)]);
  expect(years("LAND ROVER", "Defender 110")).toEqual([...run(1983, 2016), ...run(2020, 2027)]);
  expect(years("LAND ROVER", "Defender 130")).toEqual([...run(1992, 2016), ...run(2022, 2027)]);
});

test("open 911s, BMW bodies and the 300C keep to their dated years, each beside its parent", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase(), type: r.vehicleTypeId })));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("PORSCHE", "911")).toEqual(run(1964, 2027));
  expect(years("PORSCHE", "911 Carrera Cabriolet")).toEqual(run(1983, 2027));
  expect(years("PORSCHE", "911 Carrera S Cabriolet")).toEqual(run(2005, 2027));
  expect(years("PORSCHE", "911 Carrera 4S Cabriolet")).toEqual(run(2003, 2027));
  // No GTS between the 997, which ended in 2012, and October 2014, nor in 2020.
  expect(years("PORSCHE", "911 Carrera GTS Cabriolet")).toEqual([2010, 2011, 2012, ...run(2014, 2019), ...run(2021, 2027)]);
  expect(years("PORSCHE", "911 Carrera 4 GTS Cabriolet")).toEqual([2011, 2012, ...run(2014, 2019), ...run(2021, 2027)]);
  // The first open Turbo ended in 1989; the next came in 2003.
  for (const year of run(1990, 2002)) expect(years("PORSCHE", "911 Turbo Cabriolet")).not.toContain(year);
  expect(years("PORSCHE", "911 Turbo Cabriolet")).toEqual(expect.arrayContaining([1987, 1988, 1989, ...run(2007, 2025)]));
  expect(years("PORSCHE", "911 Turbo S Cabriolet")).toEqual([2004, 2005, ...run(2010, 2027)]);

  // No M6 was built between the E63, which ended in 2010, and the F13.
  expect(years("BMW", "M6 Coupe")).toEqual([...run(2005, 2010), ...run(2013, 2017)]);
  for (const body of ["Gran Coupe", "Coupe", "Convertible"]) expect(years("BMW", `430i ${body}`)).toEqual(run(2016, 2027));
  expect(years("BMW", "M235i xDrive Gran Coupe")).toEqual(run(2019, 2025));
  expect(years("BMW", "M850i xDrive Coupe")).toEqual(run(2018, 2026));
  expect(years("BMW", "M850i xDrive Convertible")).toEqual(run(2018, 2026));
  expect(years("BMW", "M850i xDrive Gran Coupe")).toEqual(run(2019, 2026));
  expect(years("BMW", "M3 CS Sedan")).toEqual([2018, 2019, 2023, 2024, 2025]);

  expect(years("CHRYSLER", "300C")).toEqual(expect.arrayContaining([1957, 2023]));
  expect(years("CHRYSLER", "300C SRT8")).toEqual(run(2005, 2010));
  expect(years("MITSUBISHI", "Nativa")).toEqual(run(1998, 2004));
  expect(years("RED SHIFT", "Delta 204T")).toEqual([1987, 1988]);
});

test("A5 and S5 bodies, early Range Rovers, 80s, 90s and 504s keep to their dated years", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("AUDI", "A5 Coupe")).toEqual(run(2007, 2025));
  expect(years("AUDI", "S5 Coupe")).toEqual(run(2007, 2024));
  // The five-door followed the coupe in 2009, and as an S5 in 2010.
  expect(years("AUDI", "A5 Sportback")[0]).toBe(2009);
  expect(years("AUDI", "S5 Sportback")[0]).toBe(2010);
  expect(years("AUDI", "80").slice(0, 18)).toEqual(run(1973, 1990));
  expect(years("AUDI", "90").slice(0, 6)).toEqual(run(1985, 1990));
  expect(years("LAND ROVER", "Range Rover")).toEqual(run(1971, 2027));
  expect(years("HYUNDAI", "Sonata")[0]).toBe(1989);
  expect(years("PONTIAC", "Sunrunner Convertible")).toEqual([1995, 1996, 1997]);
  expect(years("PONTIAC", "Sunrunner Van")).toEqual([1995]);
  expect(years("RENAULT", "Megane Sport Tourer")).toEqual(run(2009, 2023));
  expect(years("TOYOTA", "Corolla Cross")).toEqual(run(2020, 2027));
  expect(years("DATSUN", "on-DO")).toEqual(run(2014, 2020));
  expect(years("DATSUN", "mi-DO")).toEqual(run(2015, 2020));
  expect(years("PEUGEOT", "504").slice(0, 23)).toEqual(run(1968, 1990));
  // The two-door 504s ended in 1983, before the saloon.
  expect(years("PEUGEOT", "504 Coupe")).toEqual(run(1969, 1983));
  expect(years("PEUGEOT", "504 Cabriolet")).toEqual(run(1969, 1983));
});

test("Avante, Santa Fe XL, Rio Sedan, LeBaron bodies and SVR Jaguars keep to their dated years", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("HYUNDAI", "Avante")).toEqual(run(1995, 2026));
  expect(years("HYUNDAI", "Santa Fe XL")).toEqual(run(2013, 2026));
  expect(years("KIA", "Rio Sedan")).toEqual(run(2001, 2023));
  expect(years("JAGUAR", "F-Pace SVR")).toEqual(run(2018, 2026));
  expect(years("JAGUAR", "F-Type SVR Coupe")).toEqual(run(2016, 2020));
  expect(years("CHRYSLER", "LeBaron")).toEqual(run(1978, 1995));
  expect(years("CHRYSLER", "LeBaron Convertible")).toEqual(run(1982, 1995));
  expect(years("CHRYSLER", "LeBaron GTS")).toEqual(run(1985, 1989));
  expect(years("FORD", "Sportka")).toEqual(run(2003, 2008));
  expect(years("MERCEDES-BENZ", "AMG GLE 63 S")).toEqual(run(2015, 2026));
  expect(years("MERCEDES-BENZ", "Maybach GLS")).toEqual(run(2021, 2026));
});

test("Esprit, XJ, Galant, 505, Mono and their bodies keep to their dated years", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("LOTUS", "Esprit").filter(y => y <= 1990)).toEqual(run(1976, 1990));
  expect(years("LOTUS", "Turbo Esprit")).toEqual(run(1981, 2000));
  expect(years("JAGUAR", "XJ")).toEqual(run(1968, 2026));
  expect(years("JAGUAR", "XJ12")).toEqual([...run(1972, 1985), ...run(1991, 1997)]);
  expect(years("JAGUAR", "XJS")).toEqual(run(1975, 1997));
  expect(years("JAGUAR", "XJ-SC")).toEqual(run(1985, 1989));
  expect(years("JAGUAR", "XJ-S Convertible")).toEqual(run(1988, 1996));
  expect(years("MITSUBISHI", "Galant").filter(y => y <= 2012)).toEqual(run(1977, 2012));
  expect(years("MITSUBISHI", "Galant Hatchback")).toEqual(run(1989, 1995));
  expect(years("MITSUBISHI", "Galant Sigma")).toEqual([1988]);
  expect(years("PEUGEOT", "505").filter(y => y <= 1995)).toEqual(run(1979, 1995));
  expect(years("PEUGEOT", "505 Estate")).toEqual(run(1982, 1992));
  expect(years("BITTER", "SC")).toEqual(run(1984, 1987));
  expect(years("CCC ENGINEERING", "Duntov GT")).toEqual([1987, 1988]);
  expect(years("DODGE", "SX 2.0")).toEqual(run(2003, 2005));
  // The maker dates no Mono other than the Mono R in 2021 and 2022.
  expect(years("BAC", "Mono")).toEqual([...run(2011, 2020), 2023, 2024, 2025, 2027]);
  expect(years("BAC", "Mono R")).toEqual(run(2020, 2024));
});

test("1980s Chryslers, early Saabs, Holden Commodores and Barinas, Mach 1, Zodiac, Seal and Monza keep to their dated years", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("CHRYSLER", "Conquest")).toEqual(run(1987, 1989));
  expect(years("PLYMOUTH", "Conquest")).toEqual(run(1984, 1986));
  expect(years("CHRYSLER", "Laser")).toEqual(run(1984, 1986));
  expect(years("CHRYSLER", "Fifth Avenue")).toEqual(run(1983, 1993));
  expect(years("CHRYSLER", "New Yorker").filter(y => y <= 1997)).toEqual(run(1983, 1997));
  expect(years("CHRYSLER", "E Class")).toEqual([1983, 1984]);
  expect(years("CHRYSLER", "Executive Limousine")).toEqual(run(1983, 1986));
  expect(years("CHRYSLER", "TC")).toEqual(run(1989, 1991));
  expect(years("CHRYSLER", "Town and Country Wagon")).toEqual(run(1982, 1988));
  expect(years("SAAB", "900 Cabriolet")).toEqual(run(1986, 1998));
  expect(years("SAAB", "900").filter(y => y <= 1998)).toEqual(run(1979, 1998));
  expect(years("SAAB", "9000").filter(y => y <= 1998)).toEqual(run(1985, 1998));
  expect(years("SAAB", "9000 CD")).toEqual(run(1988, 1997));
  expect(years("FERRARI", "Monza SP1")).toEqual(run(2018, 2023));
  expect(years("FERRARI", "Monza SP2")).toEqual(run(2018, 2024));
  expect(years("BYD", "Seal")).toEqual(run(2022, 2026));
  // The register names no Mach 1 between the first Mustangs and the car of 2003.
  expect(years("FORD", "Mustang Mach 1")).toEqual([...run(1969, 1973), 2003, 2004, ...run(2021, 2023)]);
  expect(years("FORD", "Mustang").filter(y => y <= 2020)).toEqual(run(1964, 2020));
  expect(years("FORD", "Zodiac")).toEqual(run(1954, 1972));
  expect(years("FORD", "Zephyr").filter(y => y <= 1990)).toEqual(run(1951, 1972));
  expect(years("HOLDEN", "Commodore")).toEqual(run(1978, 2020));
  expect(years("HOLDEN", "Commodore Wagon")).toEqual(run(1979, 2020));
  expect(years("HOLDEN", "Barina")).toEqual(run(1985, 2019));
  expect(years("HOLDEN", "Barina 5-Door")).toEqual(run(2001, 2011));
  expect(years("HOLDEN", "Barina 3-Door")).toEqual(run(2001, 2011));
});

test("C-Class coupes, Chairmans, first Alcyone, 300C Touring, Ka Sedan and Excel keep to their dated years", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("MERCEDES-BENZ", "C300 Coupe")).toEqual(run(2017, 2023));
  expect(years("MERCEDES-BENZ", "C300 4matic Coupe")).toEqual(run(2017, 2023));
  expect(years("MERCEDES-BENZ", "AMG C43 4matic Coupe")).toEqual(run(2017, 2023));
  // The first Chairman became the Chairman H when the larger Chairman W arrived in 2008.
  expect(years("SSANGYONG", "Chairman")).toEqual(run(1997, 2007));
  expect(years("SSANGYONG", "Chairman H")).toEqual(run(2008, 2014));
  expect(years("SSANGYONG", "Chairman W")).toEqual(run(2008, 2017));
  expect(years("SUBARU", "Alcyone")).toEqual(run(1985, 1996));
  expect(years("CHRYSLER", "300C Touring")).toEqual(run(2004, 2011));
  expect(years("FORD", "Ka Sedan")).toEqual(run(2014, 2021));
  expect(years("HYUNDAI", "Excel").filter(y => y <= 1994)).toEqual(run(1986, 1994));
  expect(years("HYUNDAI", "Excel Sedan")).toEqual(run(1988, 1990));
});

test("US body rows of the 2000s, the Kubvan and the LLV keep to their dated years", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("AUDI", "S4 Cabriolet")).toEqual(run(2004, 2009));
  expect(years("AUDI", "RS4 Cabriolet")).toEqual([2008]);
  expect(years("CHEVROLET", "Aveo5")).toEqual(run(2005, 2011));
  expect(years("CHEVROLET", "Cobalt Sedan")).toEqual(run(2005, 2010));
  expect(years("CHEVROLET", "Cobalt Coupe")).toEqual(run(2005, 2010));
  // Badged Silverado 2500 for 2004.
  expect(years("CHEVROLET", "Silverado 1500HD")).toEqual([2001, 2002, 2003, 2005, 2006]);
  expect(years("LAMBORGHINI", "Murcielago Roadster")).toEqual(run(2004, 2010));
  expect(years("SUZUKI", "Forenza Wagon")).toEqual(run(2005, 2008));
  expect(years("SUZUKI", "Forsa")).toEqual([1987, 1988]);
  // The sedan ended with 2002, the convertible during 2000.
  expect(years("PONTIAC", "Sunfire Sedan")).toEqual(run(1995, 2002));
  expect(years("PONTIAC", "Sunfire Convertible")).toEqual(run(1995, 2000));
  expect(years("PONTIAC", "Sunfire Coupe")).toEqual(run(1995, 2005));
  expect(years("PONTIAC", "Vibe GT")).toEqual([2009, 2010]);
  expect(years("MAZDA", "Mazda3 Hatchback")).toEqual(run(2004, 2026));
  expect(years("MAZDA", "Mazda3 Sedan")).toEqual(run(2004, 2026));
  expect(years("GRUMMAN OLSON", "Kubvan")).toEqual([1984, 1985]);
  expect(years("GRUMMAN ALLIED INDUSTRIES", "LLV")).toEqual(run(1987, 1994));
});

test("long-wheelbase, five-door and first-generation rows keep to their dated years", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("KIA", "Spectra5")).toEqual(run(2005, 2009));
  expect(years("KIA", "Rio5")).toEqual(run(2006, 2011));
  expect(years("JEEP", "TJ")).toEqual(run(1997, 2006));
  expect(years("JEEP", "TJ Unlimited")).toEqual([2005, 2006]);
  // The two-door on the long wheelbase; the four-door follows from 2007.
  expect(years("JEEP", "Wrangler Unlimited").filter(y => y <= 2007)).toEqual(run(2004, 2007));
  expect(years("MITSUBISHI", "L100 EV")).toEqual(run(2024, 2026));
  expect(years("LEXUS", "LS 460 L")).toEqual(run(2007, 2017));
  expect(years("SPYKER", "C8 Double 12 S")).toEqual(run(2002, 2007));
  expect(years("SPYKER", "C8 Laviolette")).toEqual(run(2005, 2007));
  expect(years("SPYKER", "C8 Spyder")).toEqual(run(2005, 2007));
  expect(years("MERCEDES-BENZ", "G-Class 5-Door")).toEqual(run(1979, 1993));
  expect(years("MERCEDES-BENZ", "G-Class 3-Door")).toEqual(run(1979, 1993));
  expect(years("DAIHATSU", "Rugger")).toEqual(run(1984, 1996));
  expect(years("DAIHATSU", "Feroza").filter(y => y <= 1990)).toEqual([1989, 1990]);
  expect(years("NISSAN", "Micra 3-Door")).toEqual(run(1983, 2010));
  expect(years("NISSAN", "Micra").filter(y => y <= 1990)).toEqual(run(1983, 1990));
});

test("the Vauxhall vans keep their bodies to the years of the UK register and Vauxhall's price guides", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })));
  const years = (model: string) => [...new Set(rows.filter(r => r.make === "VAUXHALL" && r.model === model).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("VIVARO VAN")).toEqual(run(2001, 2026));
  expect(years("VIVARO VAN L2")).toEqual(run(2002, 2026));
  expect(years("VIVARO CREW VAN")).toEqual(run(2006, 2026));
  // The register stops naming a Combi after 2019, when the Vivaro Life takes over.
  expect(years("VIVARO COMBI")).toEqual(run(2005, 2019));
  expect(years("VIVARO LIFE")).toEqual(run(2019, 2026));
  expect(years("COMBO VAN")).toEqual(run(1993, 2018));
  expect(years("COMBO VAN L2")).toEqual(run(2012, 2018));
  expect(years("COMBO CREW VAN")).toEqual(run(2006, 2026));
  expect(years("COMBO CARGO")).toEqual(run(2019, 2026));
  expect(years("COMBO CARGO XL")).toEqual(run(2019, 2026));
  expect(years("COMBO LIFE")).toEqual(run(2018, 2025));
  // The guides of 2022 to 2025 price a chassis crew cab, never a crew van.
  expect(years("MOVANO CREW VAN")).toEqual([...run(2007, 2021), 2026]);
});

test("the Volvo 760 estate is its own row beside the saloon", () => {
  const years = (model: string) => getAvailableYears().filter(year => getModels({ year }).some(r => r.makeName.toUpperCase() === "VOLVO" && r.modelName.toUpperCase() === model));
  expect(years("760 ESTATE")).toHaveLength(6);
  for (let year = 1985; year <= 1990; year += 1) expect(years("760 ESTATE")).toContain(year);
  for (let year = 1982; year <= 1991; year += 1) expect(years("760")).toContain(year);
});

test("US, Rolls-Royce and Maybach body rows keep to their dated years", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  // The five-door of 2001-2005 and the hatchback of 2013-2020; nothing carried the name between them.
  expect(years("HYUNDAI", "Elantra GT")).toEqual([...run(2001, 2005), ...run(2013, 2020)]);
  expect(years("HYUNDAI", "Elantra Touring")).toEqual(run(2009, 2012));
  expect(years("RENAULT", "18i Sportwagon")).toEqual(run(1984, 1986));
  // The sedan's last US year; from 1985 the EPA file lists only the wagon.
  expect(years("RENAULT", "18i")).toEqual([1984]);
  // The two-door to 2003, then the four-door Sport.
  expect(years("FORD", "Explorer Sport")).toEqual([...run(1991, 2003), ...run(2012, 2019)]);
  expect(years("FORD", "ZX2")).toEqual(run(1998, 2003));
  for (const cab of ["Regular Cab", "Super Cab", "Super Crew"]) expect(years("FORD", `Foose F150 ${cab}`)).toEqual([2008]);
  expect(years("ROLLS-ROYCE", "Phantom Coupe")).toEqual([...run(2008, 2017), 2020]);
  expect(years("ROLLS-ROYCE", "Phantom Drophead Coupe").filter(y => y <= 2017)).toEqual(run(2007, 2017));
  expect(years("ROLLS-ROYCE", "Phantom EWB")).toEqual(run(2005, 2025));
  expect(years("MAYBACH", "57 S")).toEqual(run(2006, 2012));
  expect(years("MAYBACH", "62 S")).toEqual(run(2007, 2012));
  expect(years("MAYBACH", "Landaulet")).toEqual([2012]);
  expect(years("GMC", "Envoy XUV")).toEqual(run(2004, 2006));
});

test("Ram, Saleen, TVR, Isuzu and CrossGolf rows keep to their dated years, coupe and open car apart", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("RAM", "3500")).toEqual(run(2010, 2027));
  expect(years("RAM", "2500")).toEqual(run(2010, 2027));
  expect(years("SALEEN", "S281")).toEqual(run(1999, 2009));
  // The 2009 source names the S281 family without a body.
  expect(years("SALEEN", "S281 Convertible")).toEqual(run(1999, 2008));
  expect(years("SALEEN", "S331")).toEqual([2007, 2008]);
  expect(years("TVR", "280i Coupe")).toEqual([1985, 1986]);
  expect(years("TVR", "280i Convertible")).toEqual([1985, 1986]);
  expect(years("LAMBORGHINI", "Gallardo Spyder")).toEqual(run(2005, 2014));
  expect(years("AUDI", "R8 Spyder")).toEqual(run(2010, 2025));
  expect(years("MERCURY", "Marauder")).toEqual([2003, 2004]);
  // Not sold from 1995 to 1997; renamed Rodeo Sport for 2001.
  expect(years("ISUZU", "Amigo")).toEqual([...run(1989, 1994), ...run(1998, 2000)]);
  expect(years("ISUZU", "Rodeo Sport")).toEqual([2001, 2002, 2003]);
  expect(years("VOLKSWAGEN", "CrossGolf")).toEqual(run(2007, 2013));
});

test("estates run through every year the Dutch register dates, and stop where the body left sale", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  // The fifth Clio has no estate.
  expect(years("RENAULT", "Clio Sport Tourer")).toEqual(run(2008, 2020));
  expect(years("KIA", "Ceed Sportswagon")).toEqual(run(2012, 2026));
  // Sold as the K5 saloon only after this body.
  expect(years("KIA", "Optima Sportswagon")).toEqual(run(2016, 2020));
  expect(years("PEUGEOT", "306 Estate")).toEqual(run(1997, 2002));
  expect(years("PEUGEOT", "406 Estate")).toEqual(run(1997, 2004));
  // One body under two names, never both in a year; the second 9-5 has no estate.
  expect(years("SAAB", "9-5 Wagon")).toEqual(run(1999, 2005));
  expect(years("SAAB", "9-5 Estate")).toEqual([]);
  expect(years("SAAB", "9-5 SportCombi")).toEqual(run(2006, 2010));
  expect(years("SAAB", "9-3 SportCombi")).toEqual(run(2005, 2012));
  expect(years("VOLVO", "740 Estate")).toEqual(run(1985, 1992));
});

test("1980s Plymouths, US and Canadian Volkswagens, Blazer doors and Classic trucks keep to their dated years", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("PLYMOUTH", "Reliant")).toEqual(run(1981, 1989));
  // The last Reliant was sold as a sedan only.
  expect(years("PLYMOUTH", "Reliant Wagon")).toEqual(run(1981, 1988));
  // The larger Gran Fury before 1982 is another car.
  expect(years("PLYMOUTH", "Gran Fury")).toEqual(run(1982, 1989));
  expect(years("PLYMOUTH", "Caravelle")).toEqual(run(1985, 1988));
  // The Colt Vista of 1992 is another car.
  expect(years("PLYMOUTH", "Colt Vista")).toEqual(run(1984, 1991));
  expect(years("PLYMOUTH", "Turismo")).toEqual(run(1983, 1987));
  expect(years("PLYMOUTH", "Horizon")).toEqual(run(1984, 1990));
  expect(years("PLYMOUTH", "Sundance")).toEqual(run(1987, 1994));
  expect(years("PLYMOUTH", "Acclaim")).toEqual(run(1989, 1995));
  expect(years("PLYMOUTH", "Colt")).toEqual(run(1984, 1995));
  expect(years("VOLKSWAGEN", "CC")).toEqual([...run(2009, 2018), 2026]);
  expect(years("VOLKSWAGEN", "Fox")).toEqual([...run(1987, 1993), ...run(2003, 2021)]);
  expect(years("VOLKSWAGEN", "Fox Wagon")).toEqual(run(1987, 1990));
  expect(years("VOLKSWAGEN", "Jetta SportWagen")).toEqual(run(2008, 2014));
  expect(years("VOLKSWAGEN", "Golf Wagon")).toEqual(run(2010, 2014));
  expect(years("CHEVROLET", "Blazer 2-Door")).toEqual(run(1995, 2005));
  expect(years("CHEVROLET", "Blazer 4-Door")).toEqual(run(1995, 2005));
  expect(years("CHEVROLET", "Silverado Classic 1500")).toEqual([2007]);
  expect(years("GMC", "Sierra Classic 1500")).toEqual([2007]);
  expect(years("CHEVROLET", "Silverado EV")).toEqual(run(2024, 2027));
  expect(years("MITSUBISHI", "Delica Mini")).toEqual(run(2023, 2026));
  expect(years("NISSAN", "Crew")).toEqual(run(1993, 2009));
});

test("US Mercedes CL, Volvo 240 and Expedition EL, AU Ranger cab chassis and Chinese CS35 Plus keep to their dated years", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("MERCEDES-BENZ", "CL 55 AMG")).toEqual(run(2000, 2006));
  // No CL 65 was sold before the 2005 model year.
  expect(years("MERCEDES-BENZ", "CL 65 AMG")).toEqual(run(2005, 2014));
  expect(years("MERCEDES-BENZ", "CL 63 AMG")).toEqual(run(2007, 2014));
  expect(years("MERCEDES-BENZ", "CL 600")).toEqual(run(1997, 2014));
  expect(years("MERCEDES-BENZ", "CL 550")).toEqual(run(2007, 2014));
  // From 2018 the longer body is the Expedition MAX.
  expect(years("FORD", "Expedition EL")).toEqual(run(2007, 2017));
  expect(years("FORD", "Focus Electric")).toEqual(run(2012, 2018));
  expect(years("VOLVO", "240").filter(year => year < 1994)).toEqual(run(1981, 1993));
  expect(years("VOLVO", "245").filter(year => year < 1994)).toEqual(run(1981, 1993));
  expect(years("CHANGAN", "CS35 Plus")).toEqual(run(2018, 2025));
  expect(years("DEEPAL", "S07")).toEqual(run(2024, 2026));
  expect(years("ASTON MARTIN", "Vulcan")).toEqual([2015, 2016]);
  for (const body of ["Single Cab Chassis", "Double Cab Chassis", "Super Cab Chassis", "Super Cab Pick-Up"])
    expect(years("FORD", `Ranger ${body}`)).toEqual(run(2015, 2026));
});

test("Vitara and Sportage doors, TSX and IS wagons, Pony hatchbacks and GM passenger vans keep to their dated years", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  // Suzuki cut the two-door after 2003; only the wagon stayed for 2004.
  expect(years("SUZUKI", "Vitara 2-Door")).toEqual(run(1999, 2003));
  expect(years("SUZUKI", "Vitara 4-Door")).toEqual(run(1999, 2004));
  expect(years("ARTEGA", "GT")).toEqual(run(2010, 2012));
  expect(years("AURORA CARS LTD", "Aurora")).toEqual([1988]);
  expect(years("ACURA", "TSX Sport Wagon")).toEqual(run(2011, 2014));
  expect(years("ACURA", "Integra Type S")).toEqual(run(2024, 2027));
  expect(years("HYUNDAI", "Pony 3-Door")).toEqual(run(1987, 1994));
  expect(years("HYUNDAI", "Pony 5-Door")).toEqual(run(1985, 1994));
  expect(years("CHEVROLET", "Express Passenger")).toEqual(run(1996, 2027));
  expect(years("GMC", "Savana Passenger")).toEqual(run(1996, 2027));
  // The SportCross joined the sedan a year after it.
  expect(years("LEXUS", "IS 300 SportCross")).toEqual(run(2002, 2005));
  expect(years("KIA", "Sportage 4-Door")).toEqual(run(1995, 2002));
  expect(years("KIA", "Sportage 2-Door")).toEqual(run(1998, 2002));
});

test("1980s Isuzus, Forest River motorhomes and the Alfa 1750 and 2000 keep to their dated years", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  // The first series ended with 2008; the next Superleggera is the LP 570-4.
  expect(years("LAMBORGHINI", "Gallardo Superleggera")).toEqual([2007, 2008, 2010, 2011]);
  expect(years("ISUZU", "I-Mark")).toEqual(run(1981, 1989));
  // The coupe was the rear-drive I-Mark; the hatchback came with the front-drive one.
  expect(years("ISUZU", "I-Mark Coupe")).toEqual(run(1981, 1983));
  expect(years("ISUZU", "I-Mark Hatchback")).toEqual(run(1985, 1989));
  expect(years("ISUZU", "Impulse")).toEqual(run(1983, 1992));
  expect(years("ISUZU", "Pickup")).toEqual(run(1982, 1995));
  expect(years("ISUZU", "Pickup Space Cab")).toEqual(run(1986, 1989));
  expect(years("ISUZU", "Trooper II")).toEqual(run(1984, 1991));
  expect(years("CAN-AM", "Commander")).toEqual(run(2011, 2027));
  expect(years("FOREST RIVER", "Forester")).toEqual(run(2010, 2027));
  expect(years("FOREST RIVER", "Sunseeker")).toEqual(run(2010, 2027));
  expect(years("FOREST RIVER", "Georgetown").filter(year => year >= 2005)).toEqual(run(2005, 2025));
  expect(years("ALFA ROMEO", "2000 Berlina")).toEqual(run(1971, 1976));
  expect(years("ALFA ROMEO", "1750 Berlina")).toEqual(run(1968, 1972));
  expect(years("ALFA ROMEO", "2000 GTV")).toEqual(run(1971, 1976));
  expect(years("ALFA ROMEO", "1750 GTV")).toEqual(run(1968, 1972));
  expect(years("ALPINA", "Roadster V8")).toEqual([2002, 2003]);
  expect(years("BMW", "M6 Convertible")).toEqual([...run(2006, 2010), ...run(2012, 2018)]);
  expect(years("BMW", "4 Series Gran Coupe")).toEqual(run(2014, 2027));
  expect(years("BMW", "4 Series Coupe")).toEqual(run(2013, 2027));
});

test("Jaguar R models, late-1990s Bentleys, 1980s Supras and Mercedes estates, Persona and Envision Plus keep to their dated years", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  // No XJR between the X350 of 2009 and the X351 of 2013.
  expect(years("JAGUAR", "XJR").filter(year => year >= 2007)).toEqual([2007, 2008, 2009, ...run(2013, 2017)]);
  expect(years("JAGUAR", "S-Type R")).toEqual(run(2002, 2008));
  expect(years("JAGUAR", "XK8 Convertible")).toEqual(run(1996, 2006));
  expect(years("JAGUAR", "XKR Convertible")).toEqual(run(1998, 2014));
  expect(years("BENTLEY", "Brooklands R Limo")).toEqual([1998, 1999]);
  expect(years("BENTLEY", "Continental SC")).toEqual(run(1998, 2001));
  // The EPA lists only the Arnage for Bentley in 2002.
  expect(years("BENTLEY", "Continental T")).toEqual([...run(1997, 2001), 2003]);
  expect(years("TOYOTA", "Celica Supra")).toEqual(run(1981, 1986));
  expect(years("TOYOTA", "Supra").filter(year => year < 1994)).toEqual(run(1983, 1993));
  expect(years("MERCEDES-BENZ", "230 TE")).toEqual(run(1980, 1993));
  expect(years("MERCEDES-BENZ", "300 TD")).toEqual(run(1978, 1993));
  expect(years("MAZDA", "Persona")).toEqual(run(1988, 1992));
  expect(years("BUICK", "Envision Plus")).toEqual(run(2021, 2026));
  expect(years("BYD", "Song PLUS").slice(0, 3)).toEqual([2020, 2021, 2022]);
  expect(years("MG", "Windsor EV").slice(0, 2)).toEqual([2024, 2025]);
});

test("Impala SS, the first M6, Arnage LWB and RL, RAV4 EV, Taurus SHO, Datsun GO and U.S. AMG wagons keep to their dated years", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("CHEVROLET", "Impala SS")).toEqual([...run(1962, 1969), 1994, 1995, 1996]);
  expect(years("CHEVROLET", "Impala").filter(year => year < 1990)).toEqual(run(1959, 1985));
  expect(years("BMW", "M6").filter(year => year <= 1990)).toEqual(run(1987, 1990));
  expect(years("BMW", "Z4 Coupe")).toEqual(run(2006, 2008));
  expect(years("BMW", "Z3 Roadster")).toEqual(run(1996, 2002));
  expect(years("BMW", "325xi Touring")).toEqual(run(2001, 2007));
  expect(years("BMW", "535i xDrive Touring")).toEqual([2009, 2010]);
  // The EPA names the long Arnage LWB to 2007 and RL after it.
  expect(years("BENTLEY", "Arnage LWB")).toEqual(run(2003, 2007));
  expect(years("BENTLEY", "Arnage RL")).toEqual([2008, 2009]);
  expect(years("TOYOTA", "RAV4 EV")).toEqual([...run(1997, 2003), ...run(2012, 2014)]);
  expect(years("FORD", "Taurus SHO")).toEqual([...run(1989, 1999), ...run(2010, 2019)]);
  expect(years("FORD", "Mustang Mach-E GT Performance")).toEqual(run(2021, 2023));
  expect(years("DATSUN", "GO")).toEqual(run(2014, 2021));
  expect(years("DATSUN", "GO Plus")).toEqual(run(2014, 2021));
  // No U.S. wagon of the first W212 E 63 AMG.
  expect(years("MERCEDES-BENZ", "E 63 AMG Wagon")).toEqual([...run(2007, 2009), ...run(2012, 2016)]);
  expect(years("MERCEDES-BENZ", "AMG E 63 S Wagon")).toEqual(run(2018, 2023));
  expect(years("MERCEDES-BENZ", "CLK 55 AMG Cabriolet")).toEqual([2002, 2004, 2005, 2006]);
  expect(years("MERCEDES-BENZ", "C-Class Coupe").filter(year => year < 2012)).toEqual(run(2002, 2005));
  // The M cars of the Z4 are the catalog's M Coupe and M Roadster: no second row.
  expect(years("BMW", "Z4 M Coupe")).toEqual([]);
  expect(years("BMW", "M Coupe")).toEqual(expect.arrayContaining([2006, 2007, 2008]));
});

test("Cayenne Coupes, SX4 Sedan, XFR, DS 5LS, W124 and W202 AMGs and 1970s-1980s Maseratis keep to their dated years", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("PORSCHE", "Cayenne Turbo Coupe")).toEqual(run(2019, 2023));
  expect(years("PORSCHE", "Cayenne Coupe").slice(0, 5)).toEqual(run(2019, 2023));
  expect(years("PORSCHE", "Cayenne S Coupe").slice(0, 3)).toEqual(run(2020, 2022));
  expect(years("PORSCHE", "Cayenne GTS Coupe").slice(0, 5)).toEqual(run(2021, 2025));
  expect(years("PORSCHE", "Cayenne e-Hybrid Coupe").slice(0, 5)).toEqual(run(2020, 2024));
  expect(years("PORSCHE", "Cayenne Turbo S e-Hybrid Coupe")).toEqual(run(2020, 2023));
  expect(years("PORSCHE", "911 Targa 4").filter(year => year < 2013)).toEqual(run(2006, 2012));
  expect(years("SUZUKI", "SX4 Sedan")).toEqual(run(2008, 2013));
  expect(years("JAGUAR", "XFR")).toEqual(run(2009, 2015));
  expect(years("DS", "DS3 Crossback")).toEqual(run(2018, 2023));
  expect(years("DS", "DS 5LS")).toEqual(run(2014, 2016));
  // One C 36 AMG: the register's saloon name to 1996, C36 AMG in 1997, never both in a year.
  expect(years("MERCEDES-BENZ", "C 36 AMG SEDAN")).toEqual(run(1993, 1996));
  expect(years("MERCEDES-BENZ", "C36 AMG")).toEqual([1997]);
  expect(years("MERCEDES-BENZ", "C 43 AMG Estate")).toEqual(run(1998, 2000));
  expect(years("MERCEDES-BENZ", "E50 AMG")).toEqual([1996, 1997]);
  expect(years("MERCEDES-BENZ", "E 36 AMG Coupe")).toEqual(run(1994, 1996));
  expect(years("MERCEDES-BENZ", "E 36 AMG Estate")).toEqual(run(1994, 1996));
  expect(years("MERCEDES-BENZ", "E 36 AMG Cabriolet")).toEqual([1995, 1996]);
  expect(years("MASERATI", "228")).toEqual(run(1987, 1991));
  expect(years("MASERATI", "Biturbo").slice(0, 9)).toEqual(run(1982, 1990));
  expect(years("MASERATI", "Spyder").slice(0, 5)).toEqual(run(1986, 1990));
  expect(years("MASERATI", "Bora")).toEqual(run(1971, 1977));
  expect(years("MASERATI", "Merak").filter(year => year < 1990)).toEqual(run(1973, 1984));
  expect(years("MASERATI", "Indy")).toEqual(run(1969, 1974));
});

test("Peugeot coupe cabriolets, Taycan estates, classic Lotus, Mazda pickups, Frontier Pro, Marussia and Mounty keep to their dated years", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("PEUGEOT", "206 CC")).toEqual(run(2000, 2007));
  expect(years("PEUGEOT", "207 CC")).toEqual(run(2007, 2014));
  expect(years("PEUGEOT", "307 CC")).toEqual(run(2003, 2009));
  // The 2013 car is carried as "308CC": one row a year, never both spellings.
  expect(years("PEUGEOT", "308 CC")).toEqual([...run(2009, 2012), 2014]);
  expect(years("PEUGEOT", "308CC")).toEqual([2013]);
  for (const model of ["Taycan 4 Cross Turismo", "Taycan 4S Cross Turismo", "Taycan Turbo Cross Turismo", "Taycan Turbo S Cross Turismo"])
    expect(years("PORSCHE", model).slice(0, 5)).toEqual(run(2021, 2025));
  for (const model of ["Taycan 4S Sport Turismo", "Taycan Turbo Sport Turismo", "Taycan Turbo S Sport Turismo"])
    expect(years("PORSCHE", model)).toEqual(run(2022, 2025));
  expect(years("LOTUS", "Excel")).toEqual(run(1982, 1992));
  expect(years("LOTUS", "Elan").filter(year => year < 1992)).toEqual([...run(1962, 1973), ...run(1989, 1991)]);
  expect(years("LOTUS", "Elan Plus 2")).toEqual(run(1967, 1974));
  expect(years("LOTUS", "Elite").filter(year => year < 1990)).toEqual([...run(1958, 1963), ...run(1974, 1982)]);
  expect(years("LOTUS", "Eclat").filter(year => year < 1990)).toEqual(run(1975, 1982));
  expect(years("MAZDA", "B1600")).toEqual(run(1972, 1988));
  expect(years("MAZDA", "B2000")).toEqual(run(1982, 1991));
  expect(years("MAZDA", "B2200")).toEqual(run(1981, 1997));
  expect(years("MAZDA", "121").filter(year => year < 1992)).toEqual([...run(1976, 1981), ...run(1987, 1991)]);
  expect(years("NISSAN", "Frontier Pro")).toEqual([2025, 2026]);
  expect(years("NISSAN", "Frontier Pro PHEV")).toEqual([2025]);
  expect(years("MARUSSIA", "B1")).toEqual([2010]);
  expect(years("MARUSSIA", "B2")).toEqual([2010]);
  expect(years("REFORM", "Mounty 100")).toEqual([2004, 2011]);
});

test("BMW 8 Series and 2 Series bodies, Dacias before the Logan, FAW Chile, Verito, Mahindra electrics, Dodge Atos and Dongfeng Italy keep to their dated years", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  for (const base of ["840i", "840i xDrive", "M8 Competition"])
    for (const body of ["Convertible", "Coupe", "Gran Coupe"])
      expect(years("BMW", `${base} ${body}`).slice(0, 7)).toEqual(run(2019, 2025));
  expect(years("BMW", "8 Series Gran Coupe")[0]).toBe(2019);
  expect(years("BMW", "2 Series Active Tourer")).toEqual(run(2014, 2026));
  expect(years("BMW", "2 Series Gran Tourer")).toEqual(run(2015, 2022));
  expect(years("DACIA", "1100")).toEqual(run(1968, 1972));
  expect(years("DACIA", "1300")).toEqual(run(1969, 1979));
  expect(years("DACIA", "1325 Liberta")).toEqual(run(1990, 1996));
  expect(years("DACIA", "Nova")).toEqual(run(1995, 2000));
  expect(years("DACIA", "SupeRNova")).toEqual(run(2000, 2003));
  expect(years("DACIA", "Solenza")).toEqual(run(2003, 2005));
  for (const model of ["F-2250", "F-2650", "F-2650 EV", "F-2655", "F-1724", "F-1726", "F-916", "F-1117 L", "F-1419 L", "F-513", "F-615"])
    expect(years("FAW", model)).toEqual([2026]);
  // The register's spelling carries the whole run: never a second "Polo Classic".
  expect(years("VOLKSWAGEN", "POLO-CLASSIC")).toEqual(run(1995, 2000));
  expect(years("VOLKSWAGEN", "Polo Classic")).toEqual([]);
  expect(years("VOLKSWAGEN", "GOLF VI")).toEqual(run(2008, 2012));
  expect(years("MAHINDRA", "Verito")).toEqual(run(2011, 2018));
  expect(years("MAHINDRA", "Verito Vibe")).toEqual(run(2013, 2016));
  expect(years("MAHINDRA", "BE 6")).toEqual([2025, 2026]);
  expect(years("MAHINDRA", "XEV 9e")).toEqual([2025, 2026]);
  expect(years("MAHINDRA", "XEV 9S")).toEqual([2026]);
  expect(years("BYD", "ATTO 1")).toEqual([2025, 2026]);
  expect(years("DODGE", "Atos")).toEqual([2008, 2009, 2010]);
  expect(years("DONGFENG", "Huge")).toEqual([2025, 2026]);
  for (const model of ["Mage", "Mage PHEV", "Shine", "Shine GS"]) expect(years("DONGFENG", model)).toEqual([2026]);
});

test("Mercedes-Benz 123 and 124 series, Pullmans, Citroen AX and Evasion, Peugeot estates, Ferrari XX cars and the Camaro Z28 keep to their dated years", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase() })));
  const years = (make: string, model: string) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase()).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const MB = "MERCEDES-BENZ";
  expect(years(MB, "200 D")).toEqual(run(1976, 1993));
  expect(years(MB, "220 D")).toEqual(run(1976, 1979));
  expect(years(MB, "230 E")).toEqual(run(1980, 1992));
  expect(years(MB, "240 D")).toEqual(run(1976, 1985));
  expect(years(MB, "250 D")).toEqual(run(1985, 1993));
  expect(years(MB, "280 E")).toEqual([...run(1975, 1985), 1993]);
  expect(years(MB, "300 D")).toEqual(run(1976, 1993));
  expect(years(MB, "300 E")).toEqual(run(1985, 1992));
  for (const model of ["240 D", "250", "300 D"]) expect(years(MB, `${model} Long Wheelbase`)).toEqual(run(1977, 1985));
  expect(years(MB, "230 C")).toEqual(run(1977, 1980));
  expect(years(MB, "280 C")).toEqual(run(1977, 1980));
  expect(years(MB, "280 CE")).toEqual(run(1977, 1985));
  // No coupe of either series in 1986.
  expect(years(MB, "230 CE")).toEqual([...run(1980, 1985), ...run(1987, 1992)]);
  expect(years(MB, "300 CE")).toEqual(run(1987, 1993));
  expect(years(MB, "E-Class Coupe")[0]).toBe(2009);
  expect(years(MB, "E-Class Cabriolet")[0]).toBe(2010);
  expect(years(MB, "S 600 Pullman")).toEqual(run(1995, 2000));
  expect(years(MB, "S 500 Pullman")).toEqual(run(1997, 2000));
  expect(years("CITROEN", "EVASION")).toEqual(run(1994, 2002));
  expect(years("CITROEN", "AX 5-Door")).toEqual(run(1988, 1996));
  expect(years("CITROEN", "AX 3-Door")).toEqual(run(1986, 1996));
  expect(years("CITROEN", "AX").slice(0, 12)).toEqual(run(1986, 1997));
  expect(years("PEUGEOT", "207 SW")).toEqual(run(2007, 2013));
  expect(years("PEUGEOT", "307 SW")).toEqual(run(2002, 2008));
  expect(years("FERRARI", "550 Maranello")).toEqual(run(1996, 2001));
  expect(years("FERRARI", "FXX")).toEqual([2005]);
  expect(years("FERRARI", "599XX")).toEqual([2009]);
  expect(years("FERRARI", "FXX-K")).toEqual(run(2015, 2017));
  // No Z28 in 1975-1976 or 1988-1990, and none after the 2015 Z/28.
  expect(years("CHEVROLET", "Camaro Z28")).toEqual([...run(1967, 1974), ...run(1977, 1987), ...run(1991, 2002), 2014, 2015]);
});

test("the plain Nissan Kicks runs through 2027 beside the Kicks AWD", () => {
  const nissan = (year: number) => getModels({ year }).filter(r => r.makeName.toUpperCase() === "NISSAN");
  const named = (year: number, model: string) => nissan(year).filter(r => r.modelName.toUpperCase() === model);
  for (let year = 2016; year <= 2027; year += 1) expect(named(year, "KICKS").length).toBeGreaterThan(0);
  // One plain row, apart from the AWD row.
  expect(named(2027, "KICKS")).toHaveLength(1);
  expect(named(2027, "KICKS AWD")).toHaveLength(1);
  expect(named(2027, "KICKS")[0].modelId).not.toBe(named(2027, "KICKS AWD")[0].modelId);
});

test("2.292.0 carries the G6 and Aileron bodies, the Canadian G3 Wave, the Mexican Chevy and two EPA makers", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase(), type: r.vehicleTypeId })));
  const years = (make: string, model: string, type = 2) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase() && r.type === type).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("PONTIAC", "G6 Convertible")).toEqual(run(2006, 2009));
  expect(years("PONTIAC", "G6 Coupe")).toEqual(run(2006, 2009));
  expect(years("PONTIAC", "G3 Wave")).toEqual([2009]);
  // The Canadian hatchback is the United States G3 under another name, not a second row.
  expect(years("PONTIAC", "G3 Wave 5")).toEqual([]);
  expect(years("SPYKER", "C8 Aileron")).toEqual(run(2009, 2016));
  expect(years("SPYKER", "C8 Aileron Spyder")).toEqual(run(2009, 2016));
  // The Mexican hatchback is a car; the Brazilian Chevy of 1990-1995 is a pickup.
  expect(years("CHEVROLET", "Chevy")).toEqual(run(1996, 2012));
  expect(years("CHEVROLET", "Chevy", 3)).toEqual(run(1990, 1995));
  expect(years("CHEVROLET", "Chevy Sedan")).toEqual(run(2004, 2012));
  expect(years("SATURN", "SL")).toEqual(run(1991, 2002));
  expect(years("VOLVO", "C40 Recharge", 7)).toEqual(run(2021, 2024));
  expect(years("E. P. DUTTON, INC.", "Funeral Coach")).toEqual([1985]);
  expect(years("ENVIRONMENTAL RSCH AND DEVP CORP", "ERD 1")).toEqual([1989]);
});

test("2.293.0 carries the first Pajero and Lancer bodies, the Dacia 1310 family, the 116 and 126 series and the Chevrolet Vitaras of Colombia", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase(), type: r.vehicleTypeId })));
  const years = (make: string, model: string, type = 2) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase() && r.type === type).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("LEXUS", "UX")[0]).toBe(2018);
  // EPA's "Excalibur Autos" is the maker vPIC names in full, not a second make.
  expect(years("EXCALIBUR AUTOMOBILE CORPORATION", "Phaeton")).toEqual(run(1985, 2026));
  expect(rows.some(r => r.make === "EXCALIBUR AUTOS")).toBe(false);
  expect(years("CHEVROLET", "Grand Vitara", 7)).toEqual(run(2000, 2013));
  expect(years("CHEVROLET", "Grand Vitara XL7", 7)).toEqual([2004, 2005]);
  expect(years("CHEVROLET", "Vitara", 7)).toEqual([...run(1993, 2000), ...run(2002, 2014)]);
  expect(years("VOLVO", "XC40 Recharge", 7)).toEqual(run(2020, 2024));
  expect(years("VOLVO", "S60 R")).toEqual(run(2003, 2007));
  expect(years("VOLVO", "V70 R")).toEqual(run(2003, 2007));
  expect(years("FERRARI", "612 Scaglietti")).toEqual(run(2004, 2011));
  expect(years("FERRARI", "456 GT")).toEqual(run(1993, 1998));
  expect(years("MITSUBISHI", "Pajero 3-Door")).toEqual(run(1982, 1991));
  // The long wheelbase followed in July 1983.
  expect(years("MITSUBISHI", "Pajero 5-Door")).toEqual(run(1983, 1991));
  expect(years("MITSUBISHI", "Pajero")[0]).toBe(1982);
  expect(years("MITSUBISHI", "Lancer Hatchback")).toEqual(run(1988, 1992));
  expect(years("MITSUBISHI", "Lancer")[0]).toBe(1976);
  expect(years("MITSUBISHI", "Lancer Wagon")[0]).toBe(1984);
  expect(years("DACIA", "1310")).toEqual(run(1979, 2004));
  expect(years("DACIA", "1310 Break")).toEqual(run(1979, 2004));
  expect(years("DACIA", "1300 Break")).toEqual(run(1973, 1979));
  expect(years("DACIA", "1410 Sport")).toEqual(run(1983, 1992));
  expect(years("MERCEDES-BENZ", "S-Class")).toEqual(run(1972, 2027));
  expect(years("MERCEDES-BENZ", "280 SEL")).toEqual(run(1974, 1985));
  expect(years("MERCEDES-BENZ", "450 SEL 6.9")).toEqual(run(1975, 1980));
});

test("2.294.0 carries the fortwo BRABUS, the Chinese Viaggio and Ottimo, the European Escort bodies, the Mexican Pointer and Derby and the Indian Innova and Tata EV runs", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase(), type: r.vehicleTypeId })));
  const years = (make: string, model: string, type = 2) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase() && r.type === type).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("SMART", "Fortwo Brabus")).toEqual(run(2003, 2018));
  expect(years("SMART", "Fortwo Coupe Brabus")).toEqual(run(2003, 2019));
  expect(years("SMART", "Fortwo Cabrio Brabus")).toEqual(run(2003, 2019));
  expect(years("FIAT", "Viaggio")).toEqual(run(2012, 2017));
  // The hatchback followed the saloon, shown in November 2013.
  expect(years("FIAT", "Ottimo")).toEqual(run(2014, 2017));
  expect(years("FORD", "Escort 3-Door")).toEqual(run(1980, 1999));
  expect(years("FORD", "Escort 5-Door")).toEqual(run(1981, 1999));
  expect(years("FORD", "Escort")[0]).toBe(1968);
  expect(years("TOYOTA", "Corolla Altis")).toEqual(run(2001, 2026));
  // The Escort-based Brazilian Pointer, then the Mexican one, which is a Gol.
  expect(years("VOLKSWAGEN", "Pointer")).toEqual([...run(1993, 1996), ...run(1998, 2009)]);
  expect(years("VOLKSWAGEN", "Derby")).toEqual([...run(1995, 2006), 2008, 2009]);
  expect(years("AUDI", "A3 Sedan")).toEqual(run(2013, 2026));
  expect(years("TOYOTA", "Innova Crysta", 7)).toEqual(run(2016, 2026));
  expect(years("TOYOTA", "Innova Hycross", 7)).toEqual(run(2022, 2026));
  expect(years("TOYOTA", "Innova", 7)).toEqual(run(2005, 2026));
  expect(years("TATA", "Nexon EV", 7)).toEqual(run(2020, 2026));
  expect(years("TATA", "Tiago EV")).toEqual(run(2022, 2026));
  expect(years("TATA", "Punch EV", 7)).toEqual(run(2024, 2026));
});

test("2.295.0 carries the US lines EPA dates for 2027 under badge names only", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase(), type: r.vehicleTypeId })));
  const has = (make: string, model: string, year: number, type: number) => rows.some(r => r.make === make && r.model === model.toUpperCase() && r.year === year && r.type === type);
  for (const model of ["5 Series", "7 Series"]) expect(has("BMW", model, 2027, 2), model).toBe(true);
  for (const model of ["GLE", "GLC", "GLS"]) expect(has("MERCEDES-BENZ", model, 2027, 7), model).toBe(true);
  for (const model of ["CLA", "EQS"]) expect(has("MERCEDES-BENZ", model, 2027, 2), model).toBe(true);
  for (const model of ["Q5 Sportback", "Q6 e-tron", "SQ6 e-tron"]) for (const year of [2026, 2027]) expect(has("AUDI", model, year, 7), `${model} ${year}`).toBe(true);
  for (const year of [2026, 2027]) expect(has("AUDI", "S6 e-tron", year, 2), `S6 e-tron ${year}`).toBe(true);
  expect(has("AUDI", "A8", 2027, 2)).toBe(true);
  // Cars EPA does not list for 2027 stay out.
  for (const model of ["Z4", "i4", "8 Series"]) expect(rows.some(r => r.make === "BMW" && r.model === model.toUpperCase() && r.year === 2027), model).toBe(false);
  expect(rows.some(r => r.make === "TESLA" && r.model === "MODEL X" && r.year === 2027)).toBe(false);
});

test("the modern Defender 130 resolves in every US model year EPA lists and nowhere it is not evidenced", () => {
  for (const year of [2023, 2024, 2025, 2026, 2027]) {
    const r = resolveVehicle(`${year} Land Rover Defender 130`, { market: "US" });
    expect(r.status, String(year)).toBe("MATCHED");
    if (r.status === "MATCHED") expect(r.selection.identityId).toBe("lr:defender:l663:130");
  }
  // The exterior is evidenced for 2023 only, and the 2005 truck is another vehicle.
  expect(resolveVehicle("2026 Land Rover Defender 130", { market: "US", depth: "visual" }).status).not.toBe("MATCHED");
  for (const [year, market] of [[2005, "US"], [2026, "GB"]] as const) expect(resolveVehicle(`${year} Land Rover Defender 130`, { market }).status).not.toBe("MATCHED");
});

test("2.296.0 carries the Korean Equus and its limousine, the first Palisades, the Slingshot, the Dutch Bluebird and Patrol bodies, the 107 series SL and SLC and the Regal GS", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase(), type: r.vehicleTypeId })));
  const years = (make: string, model: string, type = 2) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase() && r.type === type).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("HYUNDAI", "Equus")).toEqual(run(1999, 2016));
  expect(years("HYUNDAI", "Equus Limousine")).toEqual(run(1999, 2015));
  expect(years("HYUNDAI", "Palisade", 7)).toEqual(run(2018, 2027));
  // NHTSA vPIC files the three-wheeler as a motorcycle.
  expect(years("POLARIS", "Slingshot", 1)).toEqual(run(2015, 2026));
  expect(years("NISSAN", "Bluebird Sedan")).toEqual(run(1984, 1990));
  expect(years("NISSAN", "Bluebird Wagon")).toEqual(run(1984, 1990));
  // The hatchback came with the second front-wheel-drive Bluebird.
  expect(years("NISSAN", "Bluebird Hatchback")).toEqual(run(1986, 1990));
  expect(years("NISSAN", "Patrol 3-Door")).toEqual(run(1981, 2010));
  expect(years("NISSAN", "Patrol 5-Door")).toEqual(run(1981, 2010));
  // The coupe of the 107 series, then the renamed SLK roadster: two cars, one name.
  expect(years("MERCEDES-BENZ", "SLC").filter(y => y < 2015)).toEqual(run(1972, 1981));
  expect(years("MERCEDES-BENZ", "450 SLC")).toEqual(run(1973, 1980));
  expect(years("MERCEDES-BENZ", "380 SL")).toEqual(run(1980, 1985));
  expect(years("MERCEDES-BENZ", "A-Class Long Wheelbase")).toEqual(run(2001, 2004));
  expect(years("BUICK", "Regal GS")).toEqual(run(2012, 2020));
  expect(years("BUICK", "Regal")[0]).toBe(1984);
  expect(years("SSANGYONG", "Kyron")[0]).toBe(2005);
  expect(years("FIAT", "500e")).toEqual([...run(2013, 2019), ...run(2021, 2027)]);
});

test("2.297.0 carries the Cobalt SS by body, the Geo Spectrum, the Honda That's, the Cayenne S Transsyberia, the Double 12 Spyder, the SX4 S-Cross run and the Peugeot 205 of the 1980s", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase(), type: r.vehicleTypeId })));
  const years = (make: string, model: string, type = 2) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase() && r.type === type).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("CHEVROLET", "Cobalt SS Coupe")).toEqual(run(2005, 2010));
  // Renamed Sport for 2008, when the turbocharged SS was a coupe only.
  expect(years("CHEVROLET", "Cobalt SS Sedan")).toEqual([2006, 2007, 2009]);
  expect(years("GEO", "Spectrum")).toEqual([1989]);
  expect(years("HONDA", "That's")).toEqual(run(2002, 2007));
  expect(years("PORSCHE", "Cayenne S Transsyberia", 7)).toEqual([2010]);
  expect(years("SPYKER", "C8 Double 12 Spyder")).toEqual([2007]);
  expect(years("SUZUKI", "SX4 S-Cross")).toEqual(run(2013, 2025));
  expect(years("FERRARI", "599 GTB Fiorano")).toEqual(run(2006, 2011));
  expect(years("PEUGEOT", "205").slice(0, 7)).toEqual(run(1983, 1989));
  expect(years("PEUGEOT", "205 GTI")).toEqual(run(1984, 1995));
  expect(years("PEUGEOT", "205 CTI Cabriolet")).toEqual(run(1986, 1994));
  expect(years("PEUGEOT", "205 Rallye")).toEqual(run(1988, 1990));
});

test("2.298.0 carries the PT Cruiser Convertible, the Ram SRT-10 by cab, the 360 Modena, 360 and F430 Spiders, the 1980s Voyagers, the Sierra EV run and the first 718 Spyder, R8 Spyder and Solutos", () => {
  const rows = getAvailableYears().flatMap(year => getModels({ year }).map(r => ({ year, make: r.makeName.toUpperCase(), model: r.modelName.toUpperCase(), type: r.vehicleTypeId })));
  const years = (make: string, model: string, type = 2) =>
    [...new Set(rows.filter(r => r.make === make && r.model === model.toUpperCase() && r.type === type).map(r => r.year))].sort((a, b) => a - b);
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  expect(years("CHRYSLER", "PT Cruiser Convertible")).toEqual(run(2005, 2008));
  expect(years("DODGE", "Ram SRT-10", 3)).toEqual(run(2004, 2007));
  // A regular cab only in its first year.
  expect(years("DODGE", "Ram SRT-10 Quad Cab", 3)).toEqual([2005, 2006]);
  expect(years("FERRARI", "360 Modena Spider")).toEqual(run(2001, 2005));
  expect(years("FERRARI", "360 Modena")).toEqual(run(1999, 2005));
  expect(years("FERRARI", "F430 Spider")).toEqual(run(2005, 2009));
  expect(years("PLYMOUTH", "Voyager", 7).slice(0, 7)).toEqual(run(1984, 1990));
  // The long wheelbase came with 1987.
  expect(years("PLYMOUTH", "Grand Voyager", 7).slice(0, 4)).toEqual(run(1987, 1990));
  expect(years("GMC", "Sierra EV", 3)).toEqual(run(2024, 2027));
  expect(years("KIA", "Soluto")).toEqual(run(2019, 2026));
  expect(years("PORSCHE", "718 Spyder")).toEqual(run(2019, 2026));
});
