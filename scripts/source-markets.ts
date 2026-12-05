/**
 * Which market (ISO 3166-1 alpha-2) each source proves a catalog row was on the road in, and where its
 * absence means the row was not. Compiled onto `DataSource` (`markets`, `rowMarkets`, `complete`) so that
 * callers never hard-code source ids; read by `@meterapp/vehicle-db/markets`.
 *
 * - `markets`: a row this source holds was registered or offered in these markets. Empty when the source
 *   names no single country (the EU-wide register: a row was registered in some member state, Iceland or
 *   Norway, which one is not kept) or mixes countries without saying which row is which.
 * - `rowMarkets`: the market is recorded per row (the reviewed manufacturer sources, through the
 *   `reviewedMarkets` mask), not per source.
 * - `complete`: inside `yearFrom`–`yearTo` (default: the source's own last year) and for these vehicle types,
 *   the source holds every make and model of its market, so a line it does not hold was not on the road
 *   there. Used only for makes whose line linkage is reviewed (`data/evidence/market-lines/`).
 */
export interface SourceMarketDeclaration {
  markets: string[];
  rowMarkets?: boolean;
  complete?: { yearFrom: number; yearTo?: number; vehicleTypeIds: number[] };
  /** Why, for the reader of this file; not compiled. */
  rationale: string;
}

/**
 * Passenger car, truck and MPV: a register that files MPVs as cars (the UK, RDW) still covers them. Absence is
 * claimed for these types only; line linkage is reviewed for them, not for motorcycles or buses.
 */
const ROAD = [2, 3, 7];

export const SOURCE_MARKETS: Record<string, SourceMarketDeclaration> = {
  "nhtsa-vpic": {
    markets: ["US"],
    complete: { yearFrom: 2000, vehicleTypeIds: ROAD },
    rationale:
      "Manufacturers file every model they sell in the United States with NHTSA for VIN decoding (49 CFR 565), by model year. Older model years are filed unevenly, so absence counts from 2000.",
  },
  "uk-dft-vehicle-licensing": {
    markets: ["GB"],
    complete: { yearFrom: 2000, vehicleTypeIds: ROAD },
    rationale:
      "VEH0124 counts every licensed and SORN vehicle at each year-end since 2014 by make, generic model and model description. A model whose every car left the road before 2014 is missing, so absence means something only from manufacture year 2000. Registered is not the same as sold new: personal imports are listed too.",
  },
  "atul-auto-catalog": { markets: ["IN"], rationale: "Atul Auto's Indian catalog: presence only." },
  "nzta-asia-pacific-mvr": {
    markets: ["NZ"],
    rationale: "The New Zealand register as imported here holds Asian-origin vehicles only: presence only.",
  },
  "malaysia-jpj-registrations": {
    markets: ["MY"],
    complete: { yearFrom: 2016, vehicleTypeIds: ROAD },
    rationale:
      "Every car, MPV, jeep, pickup and window-van registration transaction in Malaysia since 2015, by registration year. The first year starts mid-stream, so absence counts from 2016.",
  },
  "eea-co2-monitoring": {
    markets: [],
    rationale:
      "Registered new in some EU member state, Iceland or Norway; the importer keeps no country per row, so the source proves no single market.",
  },
  "rdw-nl-vehicle-register": {
    markets: ["NL"],
    complete: { yearFrom: 2005, vehicleTypeIds: ROAD },
    rationale:
      "Every vehicle licensed in the Netherlands, by year of first admission anywhere (imports keep their year); three vehicles per model and year at least. It holds today's fleet, so absence counts from 2005.",
  },
  "hyundai-brazil-catalog": { markets: ["BR"], rationale: "Hyundai Motor Brasil line-up: presence only." },
  "fueleconomy-maserati-us": { markets: ["US"], rationale: "FuelEconomy.gov: presence only." },
  "fueleconomy-us": { markets: ["US"], rationale: "FuelEconomy.gov: presence only." },
  "manufacturer-reviewed": {
    markets: [],
    rowMarkets: true,
    rationale: "Each reviewed row carries the market its evidence names (the reviewedMarkets mask).",
  },
  "senatran-br-renavam": {
    markets: ["BR"],
    rationale:
      "Brazil's register, mapped through a reviewed table that drops unmapped strings and keeps ten vehicles per model and year: presence only.",
  },
  "manufacturer-reviewed-catalog": {
    markets: [],
    rowMarkets: true,
    rationale: "Each reviewed row carries the market its evidence names (the reviewedMarkets mask).",
  },
  "bajaj-manufacturer-catalog": {
    markets: [],
    rationale: "India and export country catalogs in one snapshot, without the country per row.",
  },
  "changan-manufacturer-catalog": {
    markets: [],
    rationale: "China with Saudi and Mexican evidence in one snapshot, without the country per row.",
  },
  "changan-manufacturer-model-years": {
    markets: [],
    rationale: "China with Saudi and Mexican evidence in one snapshot, without the country per row.",
  },
  "sgmw-manufacturer-catalog": {
    markets: [],
    rationale: "China with Indonesian evidence in one snapshot, without the country per row.",
  },
  "sgmw-manufacturer-model-years": {
    markets: [],
    rationale: "China with Indonesian evidence in one snapshot, without the country per row.",
  },
  "india-commercial-sales-catalog": { markets: ["IN"], rationale: "Indian sales catalogs: presence only." },
  "india-hero-sales-catalog": { markets: ["IN"], rationale: "Indian sales catalogs: presence only." },
  "india-passenger-sales-catalog": { markets: ["IN"], rationale: "Indian sales catalogs: presence only." },
  "india-tvs-sales-catalog": { markets: ["IN"], rationale: "Indian sales catalogs: presence only." },
  "india-two-wheelers-sales-catalog": { markets: ["IN"], rationale: "Indian sales catalogs: presence only." },
  "au-gvg": {
    markets: ["AU"],
    rationale:
      "The Australian Green Vehicle Guide lists the new light vehicles (up to 3.5 t) offered for sale in Australia since 2004, from each model's Australian release until it stopped being current. It is close to complete for those years, but its names are marketing names (\"A3 Sportback\", \"Q5 SUV\"), so until its line linkage is reviewed it proves presence only.",
  },
};
