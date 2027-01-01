[← README](../README.md)

# Markets

## Where a vehicle was on the road (markets)

`@meterapp/vehicle-db/markets` answers, per market (ISO 3166-1 alpha-2), whether a catalog row was on the road there, without name guessing by the caller:

```typescript
import { getRowMarkets, isOfferedIn, getMarketCoverage } from "@meterapp/vehicle-db/markets";

const { makeId, modelId } = { makeId: 452, modelId: 2638960540 }; // BMW 320i, from getMakes() and getModels()
isOfferedIn({ makeId, modelId, year: 2020, market: "GB" }); // "listed" | "absent" | "unknown"
getRowMarkets({ makeId, modelId, year: 2020, markets: ["GB", "AU"] });
// [{ market: "GB", answer: "listed", evidence: ["uk-dft-vehicle-licensing"], via: "line" },
//  { market: "AU", answer: "listed", evidence: ["au-gvg"], via: "line" }]
getMarketCoverage(); // reviewed makes, the registers that can answer absent, reviewed offers
```

- **`listed`**: a source of that market holds the row's name (spaces and punctuation ignored) or another name of its model **line**, within a year either way; or a reviewed row, a market-scoped identity or a reviewed offer names the market. `via` says whether the row's own name or only its line was found.
- **`absent`**: the make's line linkage is reviewed, and a register complete for that market, vehicle type and year holds no name of the line. A year after a register's last is `unknown`.
- **`unknown`**: anything else. A make whose lines are not reviewed never answers `absent`.

Registers name the same car differently: the UK register files `BMW 320i`, `330i` and `M340i` under `3 SERIES`, `GLA 180` under `GLA CLASS`, the Evoque under `RANGE ROVER EVOQUE`. Line linkage is reviewed data, one file per make in `data/evidence/market-lines/`, built from the UK register's own model descriptions beside each family label. The first reviewed makes are BMW, Mercedes-Benz, Audi, Toyota, Lexus, Land Rover, Volkswagen, Ford, Chevrolet, Nissan, Kia, Hyundai and Honda (about a third of car, MPV and truck rows since 2015); the rest are backfilled one make per run ([runbook](market-lines.md)).

`getDataSources()` says which market each source proves (`markets`), whether markets are per row (`rowMarkets`, the reviewed manufacturer sources) and where it is complete (`complete`): the UK DfT register for GB (manufacture years 2000–2025), vPIC for US (2000 on), RDW for NL (2005 on) and Malaysia JPJ for MY (2016 on), for cars, trucks and MPVs. New Zealand's register (Asian-origin vehicles only), Australia's Green Vehicle Guide (until its line linkage is reviewed), the Indian and Brazilian catalogs and FuelEconomy.gov prove presence only; the EU register keeps no country per row and proves no single market. Registered is not sold new: a register lists personal imports, so the UK's 4-Runners make the 4Runner `listed` in GB.

Markets without a register (Australia, Japan, South Africa, Ireland...) are covered by reviewed offers in `data/evidence/market-offers.json`, verified on the seller's own pages: the Ram 1500, 2500 and 3500 in Australia and New Zealand, the Silverado 1500 and HD in Australia, the F-150 and Tundra in Australia, the GMC Yukon in Australia and New Zealand, and Alpina in Great Britain.

Generations and facelifts dated against the UK and Dutch (and US) registers carry those registers as their `markets` with `marketBasis: "registers"`: the scope says where the dates were checked, not that the car was sold there, so it never makes a row `listed` (the Cybertruck, R1T and Lucid Air are dated so and are not listed in GB by it). Only scopes resting on evidence of a market (the Australian HiLux, Ranger and Navara, Vauxhall in GB, Opel in DE, Vietnamese and Indian catalogs) count.

`resolveVehicle(query, { market })` now says what a `MATCHED` rests on: `marketEvidence: "scoped"` when a reviewed row or an identity scoped to that market matched, `"unscoped"` when only identities with no market scope did (the Tesla Cybertruck matches under any market).
