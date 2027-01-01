[← README](../README.md)

# Search and autocomplete

## Driver search and autocomplete

The optional, zero-dependency search entry point turns free-form driver input into canonical catalog candidates. Its index is built lazily on the first search, and matching runs entirely in memory without network requests.

```typescript
import { searchVehicles } from "@meterapp/vehicle-db/search";

const suggestions = searchVehicles("2020 toy cam", {
  sourceId: "nhtsa-vpic",
  vehicleTypeId: 2,
  limit: 10,
});

const camry = suggestions.find(
  (result) => result.kind === "model" && result.modelName === "Camry",
);

if (camry?.kind === "model") {
  // A query containing a year has one directly selectable variant.
  const selection = camry.variants[0];
  // Persist year, makeId, modelId, and vehicleTypeId — not display text alone.
}
```

Search accepts year, make, and model tokens in any order. It recognizes common punctuation variants such as `F-150`/`f150` and `CR-V`/`crv`, a small set of make aliases such as `VW` and `Chevy`, and conservative misspellings. Results are ranked deterministically by exact, prefix, token, substring, then fuzzy match. Fuzzy matching is only used when no lexical result exists.

Within prefix, token and substring matches the more common vehicle comes first, so `civ` leads with the Honda Civic passenger car and `to` with Toyota. Every result carries `popularity`, from 0 to 15: the vehicles the public registers with counts (UK DfT, Dutch RDW, the EEA register, Brazil's SENATRAN and Malaysia JPJ) list under that make, model and vehicle type, measured against the most counted model of the same register (15), one step lower for each halving. A model takes its best register, so a market's best seller ranks high whatever the size of the market. `0` means none of those registers counts it, which says nothing about markets without one: U.S.-only names are `0` until a U.S. count is added. An exact match always stays ahead of a more common partial match, and exact and fuzzy matches use `popularity` only to break ties.

Queries without a year group a canonical make/model/type across all available years rather than returning duplicate suggestions for every year. Each model result contains `variants`, which provides the preferred catalog `modelId` for every selectable year.

For the simplest driver experience:

1. Infer the relevant market and pass its `sourceId`; year semantics differ by source.
2. Offer one field labelled “Search year, make, or model” and begin suggesting after two characters.
3. If the driver enters only a year, use `getMakes({ year, ... })` for the next step; a year-only search intentionally returns no arbitrary alphabetical suggestions.
4. On empty input, show application-owned recent vehicles. `popularity` orders matches of what the driver typed; it is not a list of suggestions for an empty field.
5. Use the manual fallback Year → Make → Model. `getAvailableYears(options)` supports every step.

Applications with regional telemetry can request more candidates and rerank **within the same `matchKind`**, using `popularity` as the starting order where they have no signal of their own. Text quality and market compatibility should remain ahead of behavioral popularity so an exact result never loses to an unrelated popular vehicle.
