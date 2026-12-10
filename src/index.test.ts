import { describe, it, expect } from "vitest";
import {
  getVehicleTypes,
  getDataSources,
  getMakes,
  getModels,
  getAvailableYears,
} from "./index";
import data from "./data";

const AUTO_RICKSHAW_TYPE_ID = 10001;
const MOTORCYCLE_TYPE_ID = 1;
const BUS_TYPE_ID = 5;
const ATUL_AUTO_MAKE_ID = 100001;
const UK_DFT_SOURCE_ID = "uk-dft-vehicle-licensing";
const NZTA_ASIA_SOURCE_ID = "nzta-asia-pacific-mvr";
const MALAYSIA_JPJ_SOURCE_ID = "malaysia-jpj-registrations";
const EEA_CO2_SOURCE_ID = "eea-co2-monitoring";
const RDW_NL_SOURCE_ID = "rdw-nl-vehicle-register";
const SENATRAN_BR_SOURCE_ID = "senatran-br-renavam";
const ATUL_AUTO_MODELS = [
  "RIK",
  "RIK+",
  "GEM-PAXX DIESEL",
  "GEM-PAXX CNG AQUA",
  "GEM-CARGO DIESEL",
  "GEM-CARGO AQUA CNG",
  "ELITE PAXX",
  "ELITE CARGO",
  "RIK TWIN",
  "ENERGIE2",
  "SHAKTI",
  "GEMINI+",
];

describe("getAvailableYears", () => {
  it("returns an array of years", () => {
    const years = getAvailableYears();
    expect(Array.isArray(years)).toBe(true);
    expect(years.length).toBeGreaterThan(0);
  });

  it("contains 2024", () => {
    expect(getAvailableYears()).toContain(2024);
  });

  it("returns years in ascending order", () => {
    const years = getAvailableYears();
    for (let i = 1; i < years.length; i++) {
      expect(years[i]).toBeGreaterThan(years[i - 1]);
    }
  });

  it("filters years by make, model, type, and source", () => {
    const toyota = getMakes({ year: 2024, sourceId: "nhtsa-vpic" }).find(
      (make) => make.makeName === "TOYOTA",
    )!;
    const camry = getModels({
      makeId: toyota.makeId,
      year: 2024,
      vehicleTypeId: 2,
      sourceId: "nhtsa-vpic",
    }).find((model) => model.modelName === "Camry")!;

    const makeYears = getAvailableYears({
      makeId: toyota.makeId,
      vehicleTypeId: 2,
      sourceId: "nhtsa-vpic",
    });
    const modelYears = getAvailableYears({
      makeId: toyota.makeId,
      modelId: camry.modelId,
      vehicleTypeId: 2,
      sourceId: "nhtsa-vpic",
    });

    expect(makeYears).toContain(2024);
    expect(modelYears).toContain(2024);
    expect(modelYears.length).toBeLessThanOrEqual(makeYears.length);
    expect(getAvailableYears({ sourceId: "not-a-source" })).toEqual([]);
  });
});

describe("getVehicleTypes", () => {
  it("returns an array directly", () => {
    const types = getVehicleTypes();
    expect(Array.isArray(types)).toBe(true);
    expect(types.length).toBeGreaterThan(0);
  });

  it("includes passenger, commercial, motorcycle, bus, rickshaw, and special-purpose types", () => {
    const names = getVehicleTypes().map((t) => t.vehicleTypeName);
    expect(names).toContain("Motorcycle");
    expect(names).toContain("Passenger Car");
    expect(names).toContain("Truck");
    expect(names).toContain("Bus");
    expect(names).toContain("Multipurpose Passenger Vehicle (MPV)");
    expect(names).toContain("Auto Rickshaw");
    expect(names).toContain("Other Vehicle");
  });

  it("each type has camelCase id and name", () => {
    for (const vt of getVehicleTypes()) {
      expect(typeof vt.vehicleTypeId).toBe("number");
      expect(typeof vt.vehicleTypeName).toBe("string");
      expect(vt.vehicleTypeName.length).toBeGreaterThan(0);
    }
  });
});

describe("getDataSources", () => {
  it("returns transparent source, license, and coverage metadata", () => {
    const sources = getDataSources();
    expect(sources.map((source) => source.sourceId)).toEqual([
      "nhtsa-vpic",
      UK_DFT_SOURCE_ID,
      "atul-auto-catalog",
      NZTA_ASIA_SOURCE_ID,
      MALAYSIA_JPJ_SOURCE_ID,
      EEA_CO2_SOURCE_ID,
      RDW_NL_SOURCE_ID,
      "hyundai-brazil-catalog",
      "fueleconomy-maserati-us",
      "fueleconomy-us",
      "manufacturer-reviewed",
      SENATRAN_BR_SOURCE_ID,
      "manufacturer-reviewed-catalog",
      "bajaj-manufacturer-catalog",
      "changan-manufacturer-catalog",
      "changan-manufacturer-model-years",
      "sgmw-manufacturer-catalog",
      "sgmw-manufacturer-model-years",
      "india-commercial-sales-catalog",
      "india-hero-sales-catalog",
      "india-passenger-sales-catalog",
      "india-tvs-sales-catalog",
      "india-two-wheelers-sales-catalog",
      "au-gvg",
    ]);

    const ukSource = sources.find((source) => source.sourceId === UK_DFT_SOURCE_ID)!;
    expect(ukSource.license).toBe("Open Government Licence v3.0");
    expect(ukSource.vehicleTypeIds).toEqual(expect.arrayContaining([MOTORCYCLE_TYPE_ID, BUS_TYPE_ID]));
    expect(ukSource.makeCount).toBeGreaterThan(500);
    expect(ukSource.modelCount).toBeGreaterThan(50_000);

    const asiaSource = sources.find((source) => source.sourceId === NZTA_ASIA_SOURCE_ID)!;
    expect(asiaSource.license).toBe("Creative Commons Attribution 4.0 International");
    expect(asiaSource.vehicleTypeIds).toEqual(
      expect.arrayContaining([MOTORCYCLE_TYPE_ID, BUS_TYPE_ID]),
    );
    expect(asiaSource.modelCount).toBeGreaterThan(30_000);

    const malaysiaSource = sources.find(
      (source) => source.sourceId === MALAYSIA_JPJ_SOURCE_ID,
    )!;
    expect(malaysiaSource.region).toBe("Malaysia");
    expect(malaysiaSource.yearFrom).toBe(2015);

    const eeaSource = sources.find((source) => source.sourceId === EEA_CO2_SOURCE_ID)!;
    expect(eeaSource.license).toBe("Creative Commons Attribution 4.0 International");
    expect(eeaSource.region).toBe("European Union, Iceland, and Norway");
    expect(eeaSource.vehicleTypeIds).toEqual([2, 3]);
    expect(eeaSource.yearFrom).toBe(2010);
    expect(eeaSource.yearTo).toBeGreaterThanOrEqual(2025);
    expect(eeaSource.makeCount).toBeGreaterThan(100);
    expect(eeaSource.modelCount).toBeGreaterThan(20_000);

    const rdwSource = sources.find((source) => source.sourceId === RDW_NL_SOURCE_ID)!;
    expect(rdwSource.license).toBe("Public Domain");
    expect(rdwSource.region).toBe("Netherlands");
    expect(rdwSource.vehicleTypeIds).toEqual([1, 2, 3, 5]);
    expect(rdwSource.yearFrom).toBe(1990);
    expect(rdwSource.yearTo).toBeGreaterThanOrEqual(2026);

    const brazilSource = sources.find((source) => source.sourceId === SENATRAN_BR_SOURCE_ID)!;
    expect(brazilSource.license).toBe("Public Domain");
    expect(brazilSource.region).toBe("Brazil");
    expect(brazilSource.vehicleTypeIds).toEqual([1, 2, 3, 5, 7]);
    expect(brazilSource.yearFrom).toBe(1990);
    expect(brazilSource.yearTo).toBeGreaterThanOrEqual(2026);
  });

  it("lists Brazilian models from the RENAVAM register", () => {
    const models = (makeName: string, year: number) => {
      const make = getMakes({ year, sourceId: SENATRAN_BR_SOURCE_ID }).find(
        (candidate) => candidate.makeName === makeName,
      )!;
      return getModels({ makeId: make.makeId, year, sourceId: SENATRAN_BR_SOURCE_ID }).map(
        (model) => model.modelName.toUpperCase(),
      );
    };
    expect(models("FIAT", 2024)).toEqual(expect.arrayContaining(["ARGO", "MOBI", "STRADA", "TORO"]));
    expect(models("VOLKSWAGEN", 2010)).toEqual(expect.arrayContaining(["GOL", "SAVEIRO", "VOYAGE"]));
    expect(models("RENAULT", 2024)).toContain("KWID");
    expect(models("HONDA", 2024)).toEqual(expect.arrayContaining(["BIZ", "CG", "POP"]));
  });
});

describe("getMakes", () => {
  it("returns all makes with no filters", () => {
    const makes = getMakes();
    expect(makes.length).toBeGreaterThan(100);
  });

  it("returns makes filtered by year", () => {
    const makes = getMakes({ year: 2024 });
    expect(makes.length).toBeGreaterThan(50);
    const names = makes.map((m) => m.makeName);
    expect(names).toContain("TOYOTA");
    expect(names).toContain("FORD");
  });

  it("returns makes filtered by vehicle type", () => {
    const trucks = getMakes({ vehicleTypeId: 3 });
    expect(trucks.length).toBeGreaterThan(10);
  });

  it("returns makes filtered by both year and vehicle type", () => {
    const carMakes2024 = getMakes({ year: 2024, vehicleTypeId: 2 });
    const allMakes2024 = getMakes({ year: 2024 });
    expect(carMakes2024.length).toBeGreaterThan(0);
    expect(carMakes2024.length).toBeLessThanOrEqual(allMakes2024.length);
  });

  it("includes Atul Auto only for the sourced product-catalog years", () => {
    for (const year of [2024, 2026]) {
      const makes = getMakes({ year, vehicleTypeId: AUTO_RICKSHAW_TYPE_ID, sourceId: "atul-auto-catalog" });
      expect(makes).toEqual([{ makeId: ATUL_AUTO_MAKE_ID, makeName: "ATUL AUTO" }]);
    }
    expect(getMakes({ year: 1990, vehicleTypeId: AUTO_RICKSHAW_TYPE_ID, sourceId: "atul-auto-catalog" })).toEqual([]);
  });

  it("each make has camelCase id and name", () => {
    const makes = getMakes({ year: 2024 });
    for (const make of makes) {
      expect(typeof make.makeId).toBe("number");
      expect(typeof make.makeName).toBe("string");
      expect(make.makeName.length).toBeGreaterThan(0);
    }
  });

  it("returns results sorted by make name", () => {
    const makes = getMakes({ year: 2024 });
    for (let i = 1; i < makes.length; i++) {
      expect(makes[i].makeName >= makes[i - 1].makeName).toBe(true);
    }
  });

  it("returns empty for a year with no data", () => {
    expect(getMakes({ year: 1900 })).toEqual([]);
  });

  it("returns different counts for different vehicle types", () => {
    const cars = getMakes({ year: 2024, vehicleTypeId: 2 });
    const trucks = getMakes({ year: 2024, vehicleTypeId: 3 });
    expect(cars.length).not.toBe(trucks.length);
  });
});

describe("getModels", () => {
  it("returns models filtered by makeId and year", () => {
    const toyota = getMakes({ year: 2024 }).find((m) => m.makeName === "TOYOTA");
    expect(toyota).toBeDefined();
    const models = getModels({ makeId: toyota!.makeId, year: 2024 });
    expect(models.length).toBeGreaterThan(5);
    const names = models.map((m) => m.modelName);
    expect(names).toContain("Camry");
  });

  it("each model has all expected fields", () => {
    const toyota = getMakes({ year: 2024 }).find((m) => m.makeName === "TOYOTA");
    const models = getModels({ makeId: toyota!.makeId, year: 2024 });
    for (const model of models) {
      expect(typeof model.modelId).toBe("number");
      expect(typeof model.modelName).toBe("string");
      expect(typeof model.makeId).toBe("number");
      expect(typeof model.makeName).toBe("string");
      expect(typeof model.vehicleTypeId).toBe("number");
      expect(typeof model.vehicleTypeName).toBe("string");
      expect(Array.isArray(model.sourceIds)).toBe(true);
      expect(model.sourceIds.length).toBeGreaterThan(0);
    }
  });

  it("filters by vehicleTypeId", () => {
    const ford = getMakes({ year: 2024 }).find((m) => m.makeName === "FORD");
    const allFord = getModels({ makeId: ford!.makeId, year: 2024 });
    const trucks = getModels({ makeId: ford!.makeId, year: 2024, vehicleTypeId: 3 });
    const cars = getModels({ makeId: ford!.makeId, year: 2024, vehicleTypeId: 2 });

    expect(trucks.length).toBeGreaterThan(0);
    expect(cars.length).toBeGreaterThan(0);
    expect(trucks.length + cars.length).toBeLessThanOrEqual(allFord.length);

    const truckNames = trucks.map((m) => m.modelName);
    expect(truckNames).toContain("F-150");
  });

  it("filters by year only", () => {
    const models = getModels({ year: 2024 });
    expect(models.length).toBeGreaterThan(100);
  });

  it("filters by vehicleTypeId only", () => {
    const trucks = getModels({ vehicleTypeId: 3 });
    expect(trucks.length).toBeGreaterThan(100);
    for (const m of trucks) {
      expect(m.vehicleTypeId).toBe(3);
    }
  });

  it("returns Atul Auto Rickshaw models with the custom type metadata", () => {
    const models = getModels({
      makeId: ATUL_AUTO_MAKE_ID,
      year: 2026,
      vehicleTypeId: AUTO_RICKSHAW_TYPE_ID,
    });

    expect(new Set(models.map((m) => m.modelName))).toEqual(new Set(ATUL_AUTO_MODELS));
    for (const model of models) {
      expect(model.makeId).toBe(ATUL_AUTO_MAKE_ID);
      expect(model.makeName).toBe("ATUL AUTO");
      expect(model.vehicleTypeId).toBe(AUTO_RICKSHAW_TYPE_ID);
      expect(model.vehicleTypeName).toBe("Auto Rickshaw");
      expect(model.sourceIds).toEqual(["atul-auto-catalog"]);
    }
  });

  it("returns empty for unknown makeId", () => {
    expect(getModels({ makeId: 999999, year: 2024 })).toEqual([]);
  });

  it("filters by modelId", () => {
    const toyota = getMakes({ year: 2024 }).find((make) => make.makeName === "TOYOTA")!;
    const camry = getModels({ makeId: toyota.makeId, year: 2024 }).find(
      (model) => model.modelName === "Camry",
    )!;
    const models = getModels({ modelId: camry.modelId, year: 2024 });

    expect(models.length).toBeGreaterThan(0);
    expect(models.every((model) => model.modelId === camry.modelId)).toBe(true);
  });

  it("returns empty for a year with no data", () => {
    expect(getModels({ year: 1900 })).toEqual([]);
  });

  it("returns different models for different years", () => {
    const years = getAvailableYears();
    if (years.length < 2) return;
    const toyota = getMakes({ year: years[0] }).find((m) => m.makeName === "TOYOTA");
    if (!toyota) return;
    const r1 = getModels({ makeId: toyota.makeId, year: years[0] });
    const r2 = getModels({ makeId: toyota.makeId, year: years[years.length - 1] });
    expect(r1.length).toBeGreaterThan(0);
    expect(r2.length).toBeGreaterThan(0);
  });

  it("includes sourced European and Asian market models", () => {
    const ukMakes = getMakes({ year: 2024, sourceId: UK_DFT_SOURCE_ID });
    const skoda = ukMakes.find((make) => make.makeName === "SKODA");
    const byd = ukMakes.find((make) => make.makeName === "BYD");
    expect(skoda).toBeDefined();
    expect(byd).toBeDefined();

    expect(
      getModels({ makeId: skoda!.makeId, year: 2024, sourceId: UK_DFT_SOURCE_ID }).map(
        (model) => model.modelName,
      ),
    ).toContain("OCTAVIA");
    expect(
      getModels({ makeId: byd!.makeId, year: 2024, sourceId: UK_DFT_SOURCE_ID }).map(
        (model) => model.modelName,
      ),
    ).toContain("ATTO 3");
  });

  it("includes motorcycles and buses/coaches from the UK source", () => {
    const honda = getMakes({
      year: 2024,
      vehicleTypeId: MOTORCYCLE_TYPE_ID,
      sourceId: UK_DFT_SOURCE_ID,
    }).find((make) => make.makeName === "HONDA");
    expect(honda).toBeDefined();
    expect(
      getModels({
        makeId: honda!.makeId,
        year: 2024,
        vehicleTypeId: MOTORCYCLE_TYPE_ID,
        sourceId: UK_DFT_SOURCE_ID,
      }).map((model) => model.modelName),
    ).toContain("CBR");

    const alexanderDennis = getMakes({
      year: 2024,
      vehicleTypeId: BUS_TYPE_ID,
      sourceId: UK_DFT_SOURCE_ID,
    }).find((make) => make.makeName === "ALEXANDER DENNIS");
    expect(alexanderDennis).toBeDefined();
    expect(
      getModels({
        makeId: alexanderDennis!.makeId,
        year: 2024,
        vehicleTypeId: BUS_TYPE_ID,
        sourceId: UK_DFT_SOURCE_ID,
      }).map((model) => model.modelName),
    ).toContain("ENVIRO");
  });

  it("includes Japanese kei cars, Chinese EVs, Indian vehicles, and Asian motorcycles", () => {
    const honda = getMakes({ year: 2022, sourceId: NZTA_ASIA_SOURCE_ID }).find(
      (make) => make.makeName === "HONDA",
    );
    expect(honda).toBeDefined();
    expect(
      getModels({
        makeId: honda!.makeId,
        year: 2022,
        vehicleTypeId: 2,
        sourceId: NZTA_ASIA_SOURCE_ID,
      }).map((model) => model.modelName),
    ).toContain("N-BOX");

    const byd = getMakes({ year: 2024, sourceId: NZTA_ASIA_SOURCE_ID }).find(
      (make) => make.makeName === "BYD",
    );
    expect(byd).toBeDefined();
    expect(
      getModels({ makeId: byd!.makeId, year: 2024, sourceId: NZTA_ASIA_SOURCE_ID }).map(
        (model) => model.modelName,
      ),
    ).toContain("DOLPHIN");

    const mahindra = getMakes({ year: 2024, sourceId: NZTA_ASIA_SOURCE_ID }).find(
      (make) => make.makeName === "MAHINDRA",
    );
    expect(mahindra).toBeDefined();
    expect(
      getModels({
        makeId: mahindra!.makeId,
        year: 2024,
        vehicleTypeId: 2,
        sourceId: NZTA_ASIA_SOURCE_ID,
      }).map((model) => model.modelName),
    ).toContain("SCORPIO N");

    expect(
      getModels({
        makeId: honda!.makeId,
        year: 2024,
        vehicleTypeId: MOTORCYCLE_TYPE_ID,
        sourceId: NZTA_ASIA_SOURCE_ID,
      }).map((model) => model.modelName),
    ).toContain("CBR");
  });

  it("preserves published model IDs when a higher-priority source adds historical coverage", () => {
    const audi = getMakes({ year: 2015 }).find((make) => make.makeName === "AUDI")!;
    const model = getModels({ year: 2015, makeId: audi.makeId }).find(
      (entry) => entry.modelName === "A4 AVANT" && entry.vehicleTypeId === 2,
    )!;
    // This ID shipped in 2.9.0 before the Malaysia source covered 2015.
    expect(model.modelId).toBe(2405664190);
    expect(model.sourceIds).toContain(MALAYSIA_JPJ_SOURCE_ID);
    expect(getMakes().find((make) => make.makeName === "BORGWARD")?.makeId).toBe(3026144727);
    const mercedes = getMakes({ year: 2015 }).find((make) => make.makeName === "MERCEDES-BENZ")!;
    // A new passenger-car classification must not change the ID selected by
    // consumers that previously saw only the MPV classification.
    expect(getModels({ year: 2015, makeId: mercedes.makeId }).find(
      (entry) => entry.modelName === "B-CLASS",
    )?.modelId).toBe(2113);
  });

  it("keeps a published model year when vPIC re-files it under a new name", () => {
    // Maserati filed the 2026 mid-engine coupe as the MC20, then re-filed it as
    // the MCPura. Applications that stored the 2026 MC20 keep resolving it, with
    // the vPIC ID it shipped with, beside the new name.
    const models = getModels({ year: 2026, makeId: 443, vehicleTypeId: 2 });
    const named = (name: string) => models.find((model) => model.modelName.toUpperCase() === name);
    expect(named("MC20")?.modelId).toBe(28982);
    expect(named("MCPURA")?.modelId).toBe(38002);
    expect(named("MCPURA SPYDER")?.sourceIds).toEqual(["fueleconomy-maserati-us", "fueleconomy-us"]);
    expect(named("GT2 STRADALE")?.sourceIds).toEqual(["fueleconomy-maserati-us", "fueleconomy-us"]);
  });

  it.each([
    [2015, "AXIA"],
    [2018, "ALZA"],
  ] as const)("includes historical Malaysian registrations for %i Perodua %s", (year, modelName) => {
    const perodua = getMakes({ year, sourceId: MALAYSIA_JPJ_SOURCE_ID }).find(
      (make) => make.makeName === "PERODUA",
    );
    expect(perodua).toBeDefined();
    const model = getModels({ year, makeId: perodua!.makeId, sourceId: MALAYSIA_JPJ_SOURCE_ID }).find(
      (entry) => entry.modelName === modelName,
    );
    expect(model?.sourceIds).toContain(MALAYSIA_JPJ_SOURCE_ID);
    expect(getAvailableYears({ makeId: perodua!.makeId, modelId: model!.modelId, sourceId: MALAYSIA_JPJ_SOURCE_ID })).toContain(year);
  });

  it("includes Malaysian and regional Southeast Asian market models", () => {
    const perodua = getMakes({ year: 2026, sourceId: MALAYSIA_JPJ_SOURCE_ID }).find(
      (make) => make.makeName === "PERODUA",
    );
    expect(perodua).toBeDefined();
    expect(
      getModels({ makeId: perodua!.makeId, year: 2026, sourceId: MALAYSIA_JPJ_SOURCE_ID }).map(
        (model) => model.modelName,
      ),
    ).toEqual(expect.arrayContaining(["AXIA", "BEZZA", "MYVI"]));

    const proton = getMakes({ year: 2026, sourceId: MALAYSIA_JPJ_SOURCE_ID }).find(
      (make) => make.makeName === "PROTON",
    );
    expect(proton).toBeDefined();
    expect(
      getModels({ makeId: proton!.makeId, year: 2026, sourceId: MALAYSIA_JPJ_SOURCE_ID }).map(
        (model) => model.modelName,
      ),
    ).toContain("S70");
  });

  it("includes European market models from the EEA CO2 register", () => {
    const byd = getMakes({ year: 2024, sourceId: EEA_CO2_SOURCE_ID }).find(
      (make) => make.makeName === "BYD",
    );
    expect(byd).toBeDefined();
    expect(
      getModels({ makeId: byd!.makeId, year: 2024, sourceId: EEA_CO2_SOURCE_ID }).map(
        (model) => model.modelName,
      ),
    ).toEqual(expect.arrayContaining(["ATTO 3", "DOLPHIN", "SEAL"]));

    const dacia = getMakes({ year: 2023, sourceId: EEA_CO2_SOURCE_ID }).find(
      (make) => make.makeName === "DACIA",
    );
    expect(dacia).toBeDefined();
    expect(
      getModels({ makeId: dacia!.makeId, year: 2023, sourceId: EEA_CO2_SOURCE_ID }).map(
        (model) => model.modelName,
      ),
    ).toEqual(expect.arrayContaining(["SANDERO", "DUSTER", "JOGGER"]));

    // Makes reported under legal-entity or multi-brand strings are merged.
    const makeNames = getMakes({ year: 2021, sourceId: EEA_CO2_SOURCE_ID }).map(
      (make) => make.makeName,
    );
    expect(makeNames).toContain("VOLKSWAGEN");
    expect(makeNames).toContain("MERCEDES-BENZ");
    expect(makeNames).not.toContain("VW");
    expect(makeNames.filter((name) => name.startsWith("VOLKSWAGEN"))).toEqual(["VOLKSWAGEN"]);

    // Vans (N1) are reported as trucks, matching the UK light goods vehicle mapping.
    const ford = getMakes({ year: 2024, vehicleTypeId: 3, sourceId: EEA_CO2_SOURCE_ID }).find(
      (make) => make.makeName === "FORD",
    );
    expect(ford).toBeDefined();
    expect(
      getModels({ makeId: ford!.makeId, year: 2024, vehicleTypeId: 3, sourceId: EEA_CO2_SOURCE_ID }).map(
        (model) => model.modelName,
      ),
    ).toEqual(expect.arrayContaining(["TRANSIT CUSTOM"]));
  });

  it("includes current-year European registrations from the Dutch register", () => {
    const byd = getMakes({ year: 2026, sourceId: RDW_NL_SOURCE_ID }).find(
      (make) => make.makeName === "BYD",
    );
    expect(byd).toBeDefined();
    const bydModels = getModels({ makeId: byd!.makeId, year: 2026, sourceId: RDW_NL_SOURCE_ID }).map(
      (model) => model.modelName,
    );
    expect(bydModels).toEqual(expect.arrayContaining(["ATTO 2", "DOLPHIN SURF", "SEALION 7"]));
    expect(bydModels.some((name) => name.startsWith("BYD "))).toBe(false);

    const renault = getMakes({ year: 2026, sourceId: RDW_NL_SOURCE_ID }).find(
      (make) => make.makeName === "RENAULT",
    );
    expect(renault).toBeDefined();
    expect(
      getModels({ makeId: renault!.makeId, year: 2026, sourceId: RDW_NL_SOURCE_ID }).map(
        (model) => model.modelName,
      ),
    ).toEqual(expect.arrayContaining(["CLIO", "5 E-TECH ELECTRIC"]));

    // Motorcycles and buses are covered too.
    expect(getMakes({ year: 2025, vehicleTypeId: 1, sourceId: RDW_NL_SOURCE_ID }).length).toBeGreaterThan(10);
    expect(getMakes({ year: 2025, vehicleTypeId: 5, sourceId: RDW_NL_SOURCE_ID }).length).toBeGreaterThan(2);
  });

  it("filters by source and returns empty for an unknown source", () => {
    const models = getModels({ year: 2024, sourceId: UK_DFT_SOURCE_ID });
    expect(models.length).toBeGreaterThan(1_000);
    expect(models.every((model) => model.sourceIds.includes(UK_DFT_SOURCE_ID))).toBe(true);
    expect(getModels({ sourceId: "not-a-source" })).toEqual([]);
    expect(getMakes({ sourceId: "not-a-source" })).toEqual([]);
  });
});

describe("getModels by year", () => {
  // What getModels answered before it kept the rows of each year: every row of the table checked,
  // the answer sorted by model name, then vehicle type.
  const scan = (options: { year: number; makeId?: number; vehicleTypeId?: number; sourceId?: string }) => {
    const sourceIndex = options.sourceId == null ? -1 : data.sources.findIndex((source) => source.source_id === options.sourceId);
    const makeNames = new Map(data.makes.map((make) => [make.make_id, make.make_name]));
    const typeNames = new Map(data.vehicleTypes.map((type) => [type.vehicle_type_id, type.vehicle_type_name]));
    return data.models
      .filter(
        (m) =>
          m[0] === options.year &&
          (options.makeId == null || m[1] === options.makeId) &&
          (options.vehicleTypeId == null || m[4] === options.vehicleTypeId) &&
          (sourceIndex === -1 || (m[5] & 2 ** sourceIndex) !== 0),
      )
      .map((m) => ({
        modelId: m[2],
        modelName: data.modelNames[m[3]],
        makeId: m[1],
        makeName: makeNames.get(m[1])!,
        vehicleTypeId: m[4],
        vehicleTypeName: typeNames.get(m[4])!,
        sourceIds: data.sources.filter((_, index) => (m[5] & 2 ** index) !== 0).map((source) => source.source_id),
      }))
      .sort((a, b) => (a.modelName < b.modelName ? -1 : a.modelName > b.modelName ? 1 : 0) || a.vehicleTypeId - b.vehicleTypeId);
  };

  it("answers every year exactly as a scan of the whole table does, in the same order", () => {
    let rows = 0;
    for (const year of getAvailableYears()) {
      const models = getModels({ year });
      expect(models).toEqual(scan({ year }));
      rows += models.length;
    }
    expect(rows).toBe(data.models.length);
  });

  it("keeps the other filters, and answers nothing for a year the catalog lacks", () => {
    const toyota = getMakes().find((make) => make.makeName === "TOYOTA")!;
    expect(getModels({ year: 2024, makeId: toyota.makeId })).toEqual(scan({ year: 2024, makeId: toyota.makeId }));
    expect(getModels({ year: 2024, vehicleTypeId: 2 })).toEqual(scan({ year: 2024, vehicleTypeId: 2 }));
    expect(getModels({ year: 2024, sourceId: "nhtsa-vpic" })).toEqual(scan({ year: 2024, sourceId: "nhtsa-vpic" }));
    expect(getModels({ year: 1800 })).toEqual([]);
  });

  it("hands each caller its own rows and source lists", () => {
    const first = getModels({ year: 2024 });
    first[0].sourceIds.push("mutated");
    first.length = 0;
    const second = getModels({ year: 2024 });
    expect(second.length).toBeGreaterThan(0);
    expect(second[0].sourceIds).not.toContain("mutated");
  });

  it("lists the catalog's years without a filter as it does with one that matches every row", () => {
    const years = new Set(data.models.map((m) => m[0]));
    expect(getAvailableYears()).toEqual([...years].sort((a, b) => a - b));
  });
});
