import { describe, expect, it } from "vitest";
import {
  buildSourceCatalog,
  loadBodyDerivatives,
  observeBodyDerivatives,
  type RdwBodyDerivative,
  type RdwBodyRow,
  type RdwRow,
} from "./import-rdw-nl";

describe("RDW Netherlands importer", () => {
  it("aggregates register rows into model-year entries", () => {
    const rows: RdwRow[] = [
      { year: 2026, merk: "BYD", handelsbenaming: "BYD SEAL U DM-I", voertuigsoort: "Personenauto", n: "2657" },
      { year: 2026, merk: "BYD", handelsbenaming: "SEAL U DM-I", voertuigsoort: "Personenauto", n: "74" },
      { year: 2026, merk: "BYD", handelsbenaming: "SEAL U DMI", voertuigsoort: "Personenauto", n: "1" },
      { year: 2026, merk: "BYD", handelsbenaming: "DOLPIN SURF COMFORT", voertuigsoort: "Personenauto", n: "1" },
      { year: 2026, merk: "BYD", handelsbenaming: "BYD ATTO 2  DM-I", voertuigsoort: "Personenauto", n: "974" },
      { year: 2026, merk: "TOYOTA", handelsbenaming: "TOYOTA AYGO X", voertuigsoort: "Personenauto", n: "5673" },
      { year: 2026, merk: "VW", handelsbenaming: "ID.4 PRO 210KW", voertuigsoort: "Personenauto", n: "1421" },
      { year: 2025, merk: "VOLKSWAGEN", handelsbenaming: "ID.4 PRO", voertuigsoort: "Personenauto", n: "300" },
      { year: 2026, merk: "FORD", handelsbenaming: "TRANSIT CUSTOM", voertuigsoort: "Bedrijfsauto", n: "2435" },
      { year: 2026, merk: "SEAT", handelsbenaming: "CUPRA FORMENTOR", voertuigsoort: "Personenauto", n: "12" },
      { year: 2026, merk: "VDL", handelsbenaming: "CITEA", voertuigsoort: "Bus", n: "40" },
      { year: 2026, merk: "HONDA", handelsbenaming: "CB750", voertuigsoort: "Motorfiets", n: "40" },
      { year: 2026, merk: "BMW", handelsbenaming: "R 1300 GS", voertuigsoort: "Aanhangwagen", n: "40" },
      { year: 2026, merk: "", handelsbenaming: "MYSTERY", voertuigsoort: "Personenauto", n: "40" },
      { year: 2026, merk: "PEUGEOT", handelsbenaming: null, voertuigsoort: "Personenauto", n: "40" },
    ];

    const catalog = buildSourceCatalog(rows, { minCount: 3, retrievedAt: "2026-09-03" });
    expect(catalog.metadata.id).toBe("rdw-nl-vehicle-register");
    expect(catalog.makes.map((make) => make.make_name)).toEqual([
      "BYD",
      "CUPRA",
      "FORD",
      "HONDA",
      "TOYOTA",
      "VDL",
      "VOLKSWAGEN",
    ]);
    expect(catalog.vehicleTypes.map((type) => type.vehicle_type_id)).toEqual([1, 2, 3, 5]);

    const entries = catalog.models.map((model) => {
      const make = catalog.makes.find((candidate) => candidate.make_id === model[1])!;
      return `${model[0]} ${make.make_name} ${catalog.modelNames[model[3]]} ${model[4]}`;
    });
    expect(entries).toEqual([
      "2025 VOLKSWAGEN ID.4 PRO 2",
      "2026 BYD ATTO 2 DM-I 2",
      "2026 BYD SEAL U DM-I 2",
      "2026 CUPRA FORMENTOR 2",
      "2026 FORD TRANSIT CUSTOM 3",
      "2026 HONDA CB750 1",
      "2026 TOYOTA AYGO X 2",
      "2026 VDL CITEA 5",
      "2026 VOLKSWAGEN ID.4 PRO 2",
    ]);
    expect(catalog.makes.every((make) => make.make_id >= 1_000_000_000)).toBe(true);
    expect(buildSourceCatalog(rows, { minCount: 3, retrievedAt: "2026-09-03" })).toEqual(catalog);
  });

  describe("reviewed body derivatives", () => {
    const coupe: RdwBodyDerivative = {
      make: "BMW",
      registerMake: "BMW",
      commercialNames: ["M3", "M3 E2", "M3 3ER REIHE", "M3 COUPE"],
      inrichting: "coupe",
      model: "M3 COUPE",
      bodyStyle: "Coupe",
      years: { from: 1992, to: 2013 },
      minVehicles: 3,
    };
    const rows: RdwBodyRow[] = [
      // Out of the reviewed years: the E30 M3 is not a coupe designation, the 2014 coupe is the M4.
      { year: 1988, merk: "BMW", handelsbenaming: "M3", inrichting: "coupe", n: "40" },
      { year: 2014, merk: "BMW", handelsbenaming: "M3", inrichting: "coupe", n: "40" },
      // Spellings of the commercial name add up.
      { year: 1995, merk: "BMW", handelsbenaming: "M3 E2", inrichting: "coupe", n: "1" },
      { year: 1995, merk: "BMW", handelsbenaming: "BMW M3", inrichting: "coupe", n: "1" },
      { year: 1995, merk: "BMW", handelsbenaming: "M3, 3ER REIHE", inrichting: "coupe", n: "1" },
      // Their own catalog models, another body and too few registrations do not count.
      { year: 1996, merk: "BMW", handelsbenaming: "M3 GT COUPE", inrichting: "coupe", n: "40" },
      { year: 1996, merk: "BMW", handelsbenaming: "M3", inrichting: "sedan", n: "40" },
      { year: 1996, merk: "BMW", handelsbenaming: "M3", inrichting: "coupe", n: "2" },
      { year: 2001, merk: "BMW", handelsbenaming: "M3", inrichting: "coupe", n: "131" },
      { year: 2001, merk: "BMW", handelsbenaming: "M3 CSL", inrichting: "coupe", n: "9" },
    ];

    it("keeps the reviewed years that reach the minimum, as registration years", () => {
      expect(observeBodyDerivatives(rows, [coupe])).toEqual([
        {
          make: "BMW",
          model: "M3 COUPE",
          inrichting: "coupe",
          years: [
            { year: 1995, vehicles: 3, commercialNames: 3 },
            { year: 2001, vehicles: 131, commercialNames: 1 },
          ],
        },
      ]);
    });

    it("publishes the derivative under its own model and leaves the base model alone", () => {
      const register: RdwRow[] = [
        { year: 2001, merk: "BMW", handelsbenaming: "M3", voertuigsoort: "Personenauto", n: "300" },
      ];
      const catalog = buildSourceCatalog(register, {
        minCount: 3,
        retrievedAt: "2026-12-12",
        derivatives: observeBodyDerivatives(rows, [coupe]),
      });
      const entries = catalog.models.map((model) => `${model[0]} ${catalog.modelNames[model[3]]} ${model[4]}`);
      expect(entries).toEqual(["1995 M3 COUPE 2", "2001 M3 2", "2001 M3 COUPE 2"]);
      const derivativeOnly = buildSourceCatalog([], { retrievedAt: "2026-12-12", derivatives: observeBodyDerivatives(rows, [coupe]) });
      const id = (catalog: ReturnType<typeof buildSourceCatalog>) =>
        catalog.models.find((model) => catalog.modelNames[model[3]] === "M3 COUPE")![2];
      expect(id(derivativeOnly)).toBe(id(catalog));
    });

    it("tells a three-door from the five-door by the register's side doors, across its body labels", () => {
      const threeDoor: RdwBodyDerivative = {
        ...coupe,
        make: "FIAT",
        registerMake: "FIAT",
        commercialNames: ["PUNTO"],
        inrichting: ["hatchback", "MPV"],
        doors: 2,
        model: "PUNTO 3-DOOR",
        minVehicles: 20,
      };
      const punto = { year: 2006, merk: "FIAT", handelsbenaming: "FIAT PUNTO" };
      const doorRows: RdwBodyRow[] = [
        { ...punto, inrichting: "hatchback", doors: 2, n: "15" },
        { ...punto, inrichting: "MPV", doors: 2, n: "10" },
        { ...punto, inrichting: "cabriolet", doors: 2, n: "100" },
        // Counted without asking for doors: may be five-doors.
        { ...punto, inrichting: "hatchback", n: "900" },
        { ...punto, inrichting: "hatchback", doors: 4, n: "900" },
        { ...punto, year: 2007, inrichting: "hatchback", doors: 2, n: "19" },
      ];
      expect(observeBodyDerivatives(doorRows, [threeDoor])).toEqual([
        { make: "FIAT", model: "PUNTO 3-DOOR", inrichting: ["hatchback", "MPV"], doors: 2, years: [{ year: 2006, vehicles: 25, commercialNames: 1 }] },
      ]);
      // A mapping without doors never counts the rows fetched for one door count twice.
      expect(observeBodyDerivatives(doorRows, [{ ...threeDoor, doors: undefined }])[0]!.years).toEqual([{ year: 2006, vehicles: 900, commercialNames: 1 }]);
    });

    it("tells a hatchback from the longer estate the register files under the same body", () => {
      const hatchback: RdwBodyDerivative = { ...coupe, make: "FIAT", registerMake: "FIAT", commercialNames: ["TIPO"], inrichting: "MPV", length: { from: 430, to: 445 }, model: "TIPO HATCHBACK", years: { from: 2016, to: 2023 }, minVehicles: 20 };
      const tipo = { year: 2017, merk: "FIAT", handelsbenaming: "FIAT TIPO", inrichting: "MPV" };
      const lengthRows: RdwBodyRow[] = [
        { ...tipo, length: { from: 430, to: 445 }, n: "25" },
        // Counted without asking for a length, or for another one: may be the estate.
        { ...tipo, n: "600" },
        { ...tipo, length: { from: 450, to: 460 }, n: "600" },
      ];
      expect(observeBodyDerivatives(lengthRows, [hatchback])).toEqual([
        { make: "FIAT", model: "TIPO HATCHBACK", inrichting: "MPV", length: { from: 430, to: 445 }, years: [{ year: 2017, vehicles: 25, commercialNames: 1 }] },
      ]);
      expect(observeBodyDerivatives(lengthRows, [{ ...hatchback, length: undefined }])[0]!.years).toEqual([{ year: 2017, vehicles: 600, commercialNames: 1 }]);
    });

    it("tells an estate from the hatchback the register files under the same body by its type-approval code", () => {
      const golf: RdwBodyDerivative = { ...coupe, make: "VOLKSWAGEN", registerMake: "VOLKSWAGEN", commercialNames: ["GOLF"], inrichting: "stationwagen", model: "GOLF VARIANT", minVehicles: 3 };
      const mk4: RdwBodyDerivative = { ...golf, approval: { variantPrefix: "SE" }, years: { from: 1999, to: 2006 } };
      const mk5: RdwBodyDerivative = { ...golf, approval: { type: "1KM" }, years: { from: 2007, to: 2009 } };
      const row = { merk: "VOLKSWAGEN", handelsbenaming: "GOLF", inrichting: "stationwagen" };
      expect(observeBodyDerivatives([
        { ...row, year: 2004, approval: { variantPrefix: "SE" }, n: "336" },
        { ...row, year: 2008, approval: { type: "1KM" }, n: "903" },
        // Outside the mapping's years, and rows counted without asking for the code: may be the hatchback.
        { ...row, year: 2007, approval: { variantPrefix: "SE" }, n: "9" },
        { ...row, year: 2004, n: "369" },
        { ...row, year: 2008, n: "7376" },
      ], [mk4, mk5])).toEqual([
        { make: "VOLKSWAGEN", model: "GOLF VARIANT", inrichting: "stationwagen", approval: { variantPrefix: "SE" }, years: [{ year: 2004, vehicles: 336, commercialNames: 1 }] },
        { make: "VOLKSWAGEN", model: "GOLF VARIANT", inrichting: "stationwagen", approval: { type: "1KM" }, years: [{ year: 2008, vehicles: 903, commercialNames: 1 }] },
      ]);
    });

    it("tells a short body from the long one the register files under the same body by its wheelbase", () => {
      const short: RdwBodyDerivative = { ...coupe, make: "JEEP", registerMake: "JEEP", commercialNames: ["WRANGLER"], inrichting: ["MPV", "cabriolet"], wheelbase: { from: 241, to: 247 }, model: "WRANGLER 2-DOOR", years: { from: 2007, to: 2021 }, minVehicles: 3 };
      const wrangler = { year: 2012, merk: "JEEP", handelsbenaming: "JEEP WRANGLER", inrichting: "MPV" };
      const rows: RdwBodyRow[] = [
        { ...wrangler, wheelbase: { from: 241, to: 247 }, n: "16" },
        { ...wrangler, inrichting: "cabriolet", wheelbase: { from: 241, to: 247 }, n: "9" },
        // Counted without asking for a wheelbase, or for another one: may be the four-door.
        { ...wrangler, n: "600" },
        { ...wrangler, wheelbase: { from: 294, to: 302 }, n: "600" },
      ];
      expect(observeBodyDerivatives(rows, [short])).toEqual([
        { make: "JEEP", model: "WRANGLER 2-DOOR", inrichting: ["MPV", "cabriolet"], wheelbase: { from: 241, to: 247 }, years: [{ year: 2012, vehicles: 25, commercialNames: 1 }] },
      ]);
    });

    it("tells a panel van, its long body and a crew van apart by the register's seats and size", () => {
      const base = { ...coupe, make: "OPEL", registerMake: "OPEL", commercialNames: [], inrichting: "gesloten opbouw", years: { from: 2000, to: 2026 }, minVehicles: 20 };
      const named = { registerName: "VIVARO", namePattern: "^VIVARO\\b(?!.*ELECTRIC)" };
      const long = [{ wheelbase: { from: 345, to: 355 } }, { wheelbase: { from: 326, to: 330 }, length: { from: 528, to: 536 } }];
      const panelL2: RdwBodyDerivative = { ...base, model: "VIVARO VAN L2", van: { ...named, seats: { from: 2, to: 3 }, sizes: long } };
      const crew: RdwBodyDerivative = { ...base, model: "VIVARO CREW VAN", van: { ...named, seats: { from: 4, to: 7 } } };
      const vivaro = { year: 2019, merk: "OPEL", handelsbenaming: "VIVARO-B 2.9T L2H1", inrichting: "gesloten opbouw" };
      const van = (seats?: number, wheelbase?: number, length?: number) => ({ registerName: "VIVARO", seats, wheelbase, length });
      const vanRows: RdwBodyRow[] = [
        { ...vivaro, van: van(3, 350), n: "15" },
        { ...vivaro, handelsbenaming: "VIVARO", van: van(2, 328, 531), n: "10" },
        // The short body, an unknown length where the wheelbase cannot tell, no seat count, the electric twin.
        { ...vivaro, van: van(3, 310), n: "500" },
        { ...vivaro, van: van(3, 328, 496), n: "500" },
        { ...vivaro, van: van(3, 328), n: "500" },
        { ...vivaro, van: van(undefined, 350), n: "500" },
        { ...vivaro, handelsbenaming: "VIVARO ELECTRIC", van: van(3, 350), n: "500" },
        { ...vivaro, van: van(6, 350), n: "40" },
        // Queried under another name, and a passenger car: never this van.
        { ...vivaro, van: { ...van(3, 350), registerName: "VIVARO-B" }, n: "500" },
        { ...vivaro, n: "500" },
      ];
      const years = (derivative: RdwBodyDerivative) => observeBodyDerivatives(vanRows, [derivative])[0]!.years;
      expect(years(panelL2)).toEqual([{ year: 2019, vehicles: 25, commercialNames: 2 }]);
      expect(years(crew)).toEqual([{ year: 2019, vehicles: 40, commercialNames: 1 }]);
      expect(years({ ...panelL2, van: { ...panelL2.van!, seatsUnrecorded: true } })).toEqual([{ year: 2019, vehicles: 525, commercialNames: 2 }]);
      // A passenger-car mapping of the same name and body counts only the row that is no van.
      expect(years({ ...base, commercialNames: ["VIVARO-B 2.9T L2H1"], model: "X" })).toEqual([{ year: 2019, vehicles: 500, commercialNames: 1 }]);
      // A van is a Truck in the catalog, like the register's own rows for it.
      expect(buildSourceCatalog([], { derivatives: observeBodyDerivatives(vanRows, [crew]) }).models.map((row) => [row[0], row[4]])).toEqual([[2019, 3]]);
    });

    it("maps only reviewed makes and bodies with the maker's designation and bounded years", () => {
      const reviewed = loadBodyDerivatives();
      expect(reviewed.length).toBeGreaterThan(0);
      for (const derivative of reviewed) {
        expect(derivative.model).toBe(derivative.model.toUpperCase());
        expect(derivative.commercialNames.length > 0).toBe(!derivative.van);
        expect(derivative.years.from).toBeLessThanOrEqual(derivative.years.to);
        expect(derivative.minVehicles).toBeGreaterThanOrEqual(3);
        if (derivative.van) {
          const { van } = derivative;
          expect(derivative.inrichting).toBe("gesloten opbouw");
          // A panel van and a crew van never count the same vehicle, and the name says which it is.
          expect([[2, 3], [4, 7]]).toContainEqual([van.seats.from, van.seats.to]);
          expect(/ (CREW VAN|MIXTO)$/.test(derivative.model)).toBe(van.seats.from === 4);
          if (van.seatsUnrecorded) expect(van.seats.from).toBe(2);
          expect(van.namePattern).toContain(van.registerName);
          if (/ (L2|MAXI|XL|LONG|COMPACT|MAXI VAN)$/.test(derivative.model)) expect(van.sizes).toBeDefined();
          continue;
        }
        for (const body of [derivative.inrichting].flat()) expect(["coupe", "cabriolet", "stationwagen", "hatchback", "sedan", "MPV", "terreinvoertuig"]).toContain(body);
        // A door count in the name is what the register was asked for: two side doors, three where it counts
        // the Freelander's tailgate, or the wheelbase only the short body has.
        if (/ 3-DOOR$/.test(derivative.model)) expect(derivative.wheelbase !== undefined || derivative.doors === 2 || (derivative.doors === 3 && derivative.model === "FREELANDER 3-DOOR"), derivative.model).toBe(true);
      }
    });
  });
});
