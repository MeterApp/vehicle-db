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

    it("maps only reviewed makes and bodies with the maker's designation and bounded years", () => {
      const reviewed = loadBodyDerivatives();
      expect(reviewed.length).toBeGreaterThan(0);
      for (const derivative of reviewed) {
        expect(derivative.model).toBe(derivative.model.toUpperCase());
        expect(derivative.commercialNames.length).toBeGreaterThan(0);
        expect(derivative.years.from).toBeLessThanOrEqual(derivative.years.to);
        expect(derivative.minVehicles).toBeGreaterThanOrEqual(3);
        for (const body of [derivative.inrichting].flat()) expect(["coupe", "cabriolet", "stationwagen", "hatchback", "sedan", "MPV"]).toContain(body);
        // A door count in the name is what the register was asked for, and the other way round.
        if (/ 3-DOOR$/.test(derivative.model)) expect(derivative.doors).toBe(2);
      }
    });
  });
});
