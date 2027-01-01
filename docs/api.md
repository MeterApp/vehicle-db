[← README](../README.md)

# API

## Query the catalog directly

`getMakes`, `getModels` and `getAvailableYears` return the catalog's own records, filtered by source. They keep every spelling and vehicle type a source uses, so one car can appear more than once; the [picker](picker.md#build-a-year-make-and-model-picker) merges them.

```typescript
import {
  getDataSources,
  getVehicleTypes,
  getMakes,
  getModels,
  getAvailableYears,
} from "@meterapp/vehicle-db";

// Inspect provenance and coverage before querying.
const sources = getDataSources();

// All seven categories, including Motorcycle (1) and Bus (5).
const types = getVehicleTypes();

// All makes with a 2024 motorcycle in the international UK fleet source.
const motorcycleMakes = getMakes({
  year: 2024,
  vehicleTypeId: 1,
  sourceId: "uk-dft-vehicle-licensing",
});

// Honda motorcycle models manufactured in 2024.
const honda = motorcycleMakes.find((make) => make.makeName === "HONDA");
const hondaMotorcycles = getModels({
  makeId: honda!.makeId,
  year: 2024,
  vehicleTypeId: 1,
  sourceId: "uk-dft-vehicle-licensing",
});

// Coach and transit bus makes/models use vehicle type 5.
const busMakes = getMakes({ year: 2024, vehicleTypeId: 5 });
const alexanderDennis = busMakes.find((make) => make.makeName === "ALEXANDER DENNIS");
const buses = getModels({
  makeId: alexanderDennis!.makeId,
  year: 2024,
  vehicleTypeId: 5,
});

// Japanese domestic and kei models from the Asian-origin NZTA slice.
const nztaAsiaMakes = getMakes({
  year: 2022,
  sourceId: "nzta-asia-pacific-mvr",
});
const hondaAsia = nztaAsiaMakes.find((make) => make.makeName === "HONDA");
const hondaAsiaModels = getModels({
  makeId: hondaAsia!.makeId,
  year: 2022,
  sourceId: "nzta-asia-pacific-mvr",
}); // Includes N-BOX.

// Southeast Asian market models such as Perodua Myvi and Proton S70.
const malaysiaMakes = getMakes({
  year: 2026,
  sourceId: "malaysia-jpj-registrations",
});

// Models registered as new in the EU, Iceland, and Norway, e.g. BYD Seal U.
const euMakes = getMakes({ year: 2024, sourceId: "eea-co2-monitoring" });
const bydEu = euMakes.find((make) => make.makeName === "BYD");
const bydEuModels = getModels({
  makeId: bydEu!.makeId,
  year: 2024,
  sourceId: "eea-co2-monitoring",
});

// Current-year European registrations from the Dutch register, e.g. BYD Atto 2.
const bydNl = getMakes({ year: 2026, sourceId: "rdw-nl-vehicle-register" }).find(
  (make) => make.makeName === "BYD",
);
const bydNlModels = getModels({
  makeId: bydNl!.makeId,
  year: 2026,
  sourceId: "rdw-nl-vehicle-register",
});

// Models in Brazil's national vehicle register, e.g. Fiat Argo, Mobi, and Toro.
const fiatBr = getMakes({ year: 2024, sourceId: "senatran-br-renavam" }).find(
  (make) => make.makeName === "FIAT",
);
const fiatBrModels = getModels({
  makeId: fiatBr!.makeId,
  year: 2024,
  sourceId: "senatran-br-renavam",
});

// Existing queries remain valid.
const toyota = getMakes({ year: 2024 }).find((make) => make.makeName === "TOYOTA");
const toyotaModels = getModels({ makeId: toyota!.makeId, year: 2024 });
const years = getAvailableYears({
  makeId: toyota!.makeId,
  vehicleTypeId: 2,
  sourceId: "nhtsa-vpic",
});
```

## API

### `getDataSources(): DataSource[]`

Returns the provenance, license, region, retrieval date, year range, vehicle types, and record counts for every source.

```typescript
interface DataSource {
  sourceId: string;
  sourceName: string;
  sourceUrl: string;
  license: string;
  licenseUrl?: string;
  region: string;
  description: string;
  retrievedAt: string;
  vehicleTypeIds: number[];
  yearFrom: number;
  yearTo: number;
  makeCount: number;
  modelCount: number;
  markets: string[];          // ISO 3166-1 alpha-2 markets a row of this source proves presence in
  rowMarkets?: boolean;       // the market is recorded per row (reviewed manufacturer sources)
  complete?: { yearFrom: number; yearTo: number; vehicleTypeIds: number[] }; // absence means not on the road there
}
```

### `getVehicleTypes(): VehicleType[]`

Returns every vehicle category in the bundled catalog.

```typescript
interface VehicleType {
  vehicleTypeId: number;
  vehicleTypeName: string;
}
```

### `getMakes(options?): Make[]`

Returns makes, optionally filtered by `year`, `vehicleTypeId`, and/or `sourceId`.

```typescript
getMakes();
getMakes({ year: 2024 });
getMakes({ year: 2024, vehicleTypeId: 5 });
getMakes({ sourceId: "uk-dft-vehicle-licensing" });
```

```typescript
interface Make {
  makeId: number;
  makeName: string;
}
```

### `getModels(options?): Model[]`

Returns models, optionally filtered by `year`, `vehicleTypeId`, `makeId`, `modelId`, and/or `sourceId`. `sourceIds` preserves provenance when equivalent records appear in more than one source.

```typescript
getModels({ makeId: 474, year: 2024 });
getModels({ modelId: 2469, year: 2024 });
getModels({ year: 2024, vehicleTypeId: 1 });
getModels({ year: 2024, vehicleTypeId: 5, sourceId: "uk-dft-vehicle-licensing" });
```

```typescript
interface Model {
  modelId: number;
  modelName: string;
  makeId: number;
  makeName: string;
  vehicleTypeId: number;
  vehicleTypeName: string;
  sourceIds: string[];
}
```

### `getAvailableYears(options?): number[]`

Returns years present in the combined catalog, optionally filtered by `makeId`, `modelId`, `vehicleTypeId`, and/or `sourceId`. Results are sorted ascending.

```typescript
getAvailableYears();
getAvailableYears({ makeId: 448, vehicleTypeId: 2, sourceId: "nhtsa-vpic" });
getAvailableYears({ modelId: 2469, sourceId: "nhtsa-vpic" });
```

### `searchVehicles(query, options?): VehicleSearchResult[]`

Import from `@meterapp/vehicle-db/search`. Returns deterministic make and grouped model candidates for free-form input. Options include `year`, `vehicleTypeId`, `sourceId`, `limit` (default 10, maximum 100), and `fuzzy` (default `true`).

Every result has `popularity` (0–15, register volume; see [Driver search and autocomplete](search.md#driver-search-and-autocomplete)). Model results contain `years` and a year-specific `variants` array. Make results intentionally omit models, allowing applications to transition into the existing `getModels` flow after the driver chooses a make.

### `getVehicleProfile(query): VehicleProfile | null`

Everything the package knows about one catalog row, in one call: its selections, market answers, source labels, appearance packages and linked identities. `null` when the catalog has no such row.

```typescript
import { getVehicleProfile } from "@meterapp/vehicle-db/profile";

const profile = getVehicleProfile({ makeId: 515, modelId: 2184, year: 2022, market: "US" });
profile?.modelName; // "IS"
profile?.markets; // [{ market: "US", answer: "listed", ... }]
profile?.appearancePackages.map((p) => p.slug); // ["f-sport"]
```

`market` narrows the market answers, the packages and the identities to that market. Leave it out to get every market's answer; identities then carry their own `markets` scope, and packages with a market scope need `anyMarket: true`. `vehicleTypeId` picks one type when a model id is published under two.
