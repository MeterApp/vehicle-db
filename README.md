# @meterapp/vehicle-db

[![npm](https://img.shields.io/npm/v/@meterapp/vehicle-db)](https://www.npmjs.com/package/@meterapp/vehicle-db)
![license](https://img.shields.io/npm/l/@meterapp/vehicle-db)
[![playground](https://img.shields.io/badge/playground-carimage.dev-black)](https://carimage.dev/playground?ref=catalog)

<p align="center"><a href="https://carimage.dev/cars/toyota/rav4/2025?ref=catalog"><img src="https://carimage.dev/images/previews/toyota/rav4/2025/silver/front-3-4-600.webp" width="420" alt="2025 Toyota RAV4, front three-quarter view, transparent background, from the Car Image API"></a></p>

An offline, international vehicle make/model catalog for Node.js and TypeScript. The package combines U.S. model-year data, the UK registered fleet, the European Union's new car and van registration register, the daily-updated Dutch vehicle register, Asian-origin vehicles registered in New Zealand, Malaysian registration transactions, the new light vehicles offered for sale in Australia (Green Vehicle Guide), Brazil's national vehicle register, an Indian manufacturer catalog, the Brazil-exclusive Hyundai HB20 family, recent U.S. model configurations from FuelEconomy.gov, and reviewed manufacturer body derivatives and Saudi model-year evidence into one small, zero-dependency API. It never makes runtime network requests.

The current snapshot spans **1931–2027** and includes **1,652 makes** and **43,974 models** in **213,782 model years**, from **24 data sources**. Those are distinct vehicles by name, with case, accents and punctuation normalized while preserving the distinct 03+ badge, which is how the [Car Image API](https://carimage.dev/cars?ref=catalog) counts and lists them. The package's own records number more (1,664 makes from `getMakes()`), because sources spell some makes and models more than one way (`MOTO GUZZI` and `MOTO-GUZZI`) and a few makes have no model in these years; see [Snapshot stats](#snapshot-stats).

The catalog covers seven vehicle types: **Motorcycle**, **Passenger Car**, **Truck**, **Bus**, **Multipurpose Passenger Vehicle (MPV)**, **Auto Rickshaw**, and **Other Vehicle**. The European source adds continental models from Dacia, Cupra, DS, Lynk & Co, Alpine, and the Chinese brands entering Europe such as BYD, MG, Omoda, Xpeng, and Nio, as sold in the EU rather than the UK or U.S. The Dutch register keeps that coverage current: vehicles first registered this year appear within days, so 2026 models such as the BYD Atto 2 and Renault 5 E-Tech are already listed. The Asia-Pacific sources add Japanese domestic and kei models, Chinese EVs, Indian and Korean vehicles, Southeast Asian makes such as Perodua and Proton, and additional motorcycles and commercial vehicles. The Brazilian register adds the cars and motorcycles that fill Brazil's roads but are rarely sold elsewhere, such as the Fiat Argo, Mobi and Toro, the Volkswagen Gol and Saveiro, the Renault Kwid, and the Honda Biz and Pop.

## Demo and playground

This catalog is the backbone of the [Car Image API](https://carimage.dev?ref=catalog), which renders studio-quality, transparent-background images of every vehicle listed here: nine camera views, any paint color, PNG, WebP or JPG. Explore the data in the [interactive playground](https://carimage.dev/playground?ref=catalog) or browse every make and model at [carimage.dev/cars](https://carimage.dev/cars?ref=catalog).

**Need to know where your vehicles operate?** [Geocode AI](https://geocodeai.dev/?ref=catalog) is the boundary API from the same team: get the polygon of any country, state, county, city, district or postcode by name or point, test whether a vehicle's location falls inside a service area, or describe a zone in plain language ("the nine Bay Area counties except San Jose") and get one validated polygon back, for fleet territories, pricing and fare zones, dispatch regions and geofences. REST, MCP and CLI; see [the docs](https://geocodeai.dev/docs?ref=catalog).

**Missing a vehicle?** Add its source-backed identity here; downstream image support and asset sharing are validated separately — see [CONTRIBUTING.md](CONTRIBUTING.md).

## Install

```bash
npm install @meterapp/vehicle-db
```

Requires Node.js 18 or newer. Works with `import` and `require`; types are included. The data is about 11 MB on disk, so keep it on the server and send the browser only the lists it asks for.

## Build a year, make and model picker

`@meterapp/vehicle-db/picker` returns lists ready for a form: one entry per name, with the vehicles known in the user's country or region first. This is a complete server; save it as `server.mjs` and run `node server.mjs`:

```js
import { createServer } from "node:http";
import { getPickerYears, getPickerMakes, getPickerModels } from "@meterapp/vehicle-db/picker";

const page = `<!doctype html><meta charset="utf-8"><title>Your vehicle</title>
<select id="year"><option value="">Year</option></select>
<select id="make" disabled></select>
<select id="model" disabled></select>
<p>Not listed? <input id="other" placeholder="Type your vehicle"></p>
<script>
const country = "DE"; // your user's country, ISO 3166-1 alpha-2
const el = (id) => document.getElementById(id);
const lists = { make: ["makeName", "makeId"], model: ["modelName", "modelId"] };
let request = 0;
function clear(id) { el(id).replaceChildren(new Option(id === "make" ? "Make" : "Model", "")); el(id).disabled = true; }
async function load(id, query) {
  const mine = ++request;
  const items = await (await fetch("/api/" + id + "s?" + new URLSearchParams({ country, ...query }))).json();
  if (mine !== request) return; // a newer choice was made meanwhile
  const [name, value] = lists[id];
  for (const near of [true, false]) {
    const group = document.createElement("optgroup");
    group.label = near ? "In your region" : "Other countries";
    group.append(...items.filter((i) => (i.availability !== "elsewhere") === near).map((i) => new Option(i[name], i[value])));
    if (group.children.length) el(id).append(group);
  }
  el(id).disabled = false;
}
clear("make"); clear("model");
fetch("/api/years").then((r) => r.json()).then((years) => el("year").append(...years.map((y) => new Option(y, y))));
el("year").onchange = () => { request++; clear("make"); clear("model"); if (el("year").value) load("make", { year: el("year").value }); };
el("make").onchange = () => { request++; clear("model"); if (el("make").value) load("model", { year: el("year").value, makeId: el("make").value }); };
</script>`;

createServer((req, res) => {
  const { pathname, searchParams } = new URL(req.url, "http://localhost");
  const year = Number(searchParams.get("year"));
  const country = searchParams.get("country") ?? undefined;
  const json = (value) => res.setHeader("content-type", "application/json").end(JSON.stringify(value));
  try {
    if (pathname === "/api/years") return json(getPickerYears());
    if (pathname === "/api/makes") return json(getPickerMakes({ year, country }));
    if (pathname === "/api/models") return json(getPickerModels({ year, country, makeId: Number(searchParams.get("makeId")) }));
  } catch (error) {
    res.statusCode = 400; // an invalid country code
    return json({ error: error.message });
  }
  res.setHeader("content-type", "text/html; charset=utf-8").end(page);
}).listen(process.env.PORT ?? 3000);
```

Store `year`, `makeId`, `modelId` and `vehicleTypeId` from the chosen model, and the names for display. IDs stay the same across releases.

To show a picture of the chosen vehicle, send the same year, make and model to the [Car Image API](https://carimage.dev/docs/images?ref=catalog). It is a separate hosted service: 30 images are free with an account, then plans are paid.

- **What is included:** cars, SUVs and MPVs, pickups and vans (`vehicleTypeIds: [2, 7, 3]`). Sources classify the same SUV as a car, an MPV or a truck, so ask for all three. For motorcycles pass `vehicleTypeIds: [1]`.
- **`availability`:** `country` means a source of that country lists the name within a year either way, `region` that a neighbouring source does, and `elsewhere` that neither does. `elsewhere` is not proof that the car was not sold there, so show those models too, lower down.
- **Always offer free text.** No catalog has every car.

How good the lists are depends on the country:

| Your users are in | What the lists rest on |
|---|---|
| United States, United Kingdom, Netherlands, Malaysia, Brazil, Australia | A national register or government catalog of that country: good coverage |
| New Zealand | The national register, Asian-origin vehicles only |
| Germany, France, Spain, Italy and the rest of the EU, Iceland, Norway | The EU-wide register of new cars and vans (2010 on) and the Dutch register (1990 on), marked `region`: good coverage, but not proof for one country |
| Japan | New Zealand's register, which includes Japanese-market imports such as the Honda N-BOX, marked `region`: partial |
| India | Current manufacturer catalogs, mostly 2026: thin. Many Indian models of earlier years are missing ([issue 18](https://github.com/MeterApp/vehicle-db/issues/18)), and the Maruti Suzuki Swift is listed under `SUZUKI` as `elsewhere`. Keep the free-text field prominent |
| Anywhere else | Single reviewed models at most; you get the worldwide list |

`getPickerSources("IN")` returns the same as data: the source ids behind a country's lists. To type instead of choosing from lists, use [`searchVehicles`](#driver-search-and-autocomplete).

## Query the catalog directly

`getMakes`, `getModels` and `getAvailableYears` return the catalog's own records, filtered by source. They keep every spelling and vehicle type a source uses, so one car can appear more than once; the [picker](#build-a-year-make-and-model-picker) merges them.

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

## Show a picture of any vehicle in this catalog

A make, model and year picked from this package can be shown as a transparent-background image with one request to the [Car Image API](https://carimage.dev?ref=catalog), in nine views (front, rear, both sides, all four three-quarter corners and top-down) and any paint color. Typical uses are a vehicle picker that shows the car the driver chose, inventory and catalog pages, wrap, tint and PPF visualizers, and dealer tools that start from a VIN.

```bash
curl -H "Authorization: Bearer $CAR_IMAGE_API_KEY" \
  "https://carimage.dev/api/v1/images/car?make=toyota&model=rav4&year=2025&view=front-3-4&color=red" \
  -o rav4.png
```

An agent or script can also buy a single image with no account: the API answers `402` with the price, payable by card or USDC through the [Machine Payments Protocol](https://carimage.dev/docs/mpp?ref=catalog). Boundaries from [Geocode AI](https://geocodeai.dev/docs/authentication?ref=catalog#mpp) are sold per call the same way (USDC only), and its simplified outlines are free without a key.

A free account includes 30 vehicle images, no card needed: [get a key](https://carimage.dev/dashboard?ref=catalog). Code examples for the browser, React, Shopify and WordPress are in the [guides](https://carimage.dev/docs?ref=catalog); [pricing](https://carimage.dev/pricing?ref=catalog) lists the plans.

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

## Conservative identity resolution

`@meterapp/vehicle-db/resolve` is an optional, offline entry point separate from autocomplete:

```typescript
import { resolveVehicle } from "@meterapp/vehicle-db/resolve";

const result = resolveVehicle("2024 BMW 4 Series Gran Coupé", {
  market: "US",
  yearBasis: "model-year",
  depth: "visual",
});
if (result.status === "MATCHED") {
  // Identity is established; the application must still find an appropriate asset.
  console.log(result.selection.lineage, result.selection.visualIdentityIds);
}
```

Queries use an optional leading year, followed by make and full model phrase. Reviewed make aliases `Hero MotoCorp` and `Maruti Suzuki` require `market: "IN"`; category labels such as `Honda Scooters` are not discarded. With `makeId`, the make can be omitted. Only exact normalized phrases and reviewed aliases resolve; autocomplete/fuzzy candidates never silently become resolved identities. Unknown suffixes remain `UNRESOLVED_TOKENS`. Options also include `year`, `vehicleTypeId`, and `sourceId`.

`depth` defaults to `catalog`: a match at this depth establishes catalog presence only, with the source's documented year semantics. Request `generation`, `derivative`, or `visual` for stricter evidence. The curated identity graph is intentionally sparse: most catalog rows return `GENERATION_UNRESOLVED` at visual depth. `MATCHED` includes a `selection`; all results include `candidates`, `unresolvedTokens`, and the identity revision. Missing market/year context cannot satisfy restricted evidence, and overlapping generations remain ambiguous. No nearby year is substituted.

The graph uses **make → line → generation → derivative → specification**, with visual identities for bodies and appearance revisions. BMW Coupe, Convertible and Gran Coupe remain distinct; the 2014 generation and 2024/2025 appearance revisions do not share images implicitly. Aliases such as Prado and the reviewed Macan misspelling resolve only the line, not a generation or render. The maker's name `GLC with EQ Technology` resolves the electric X540 line for model year 2026 (European register row) or 2027 (US), never the combustion X254 GLC. A facelift that changes every body of a generation is a visual identity directly under that generation: the Audi A4, A4 Avant, A5 (with its Avant, Sportback, Coupe and Cabriolet), Q3, Q3 Sportback, Q5 and Q5 Sportback, the Skoda Kodiaq, the Renault Clio and the Peugeot 208, 2008, 308, 3008 and 5008 carry manufacturer-dated generations and facelifts scoped as `catalog-year` in the markets of the linked registers, so `2026 Audi Q3` resolves to the third generation at generation depth, a changeover year that sold two generations stays `AMBIGUOUS`, and a year before the dated generations stays `GENERATION_UNRESOLVED`. The same layer dates the electric models of a Car Image API customer list (Tesla, Hyundai, Kia, Genesis, BMW, Mercedes-Benz, Porsche, Polestar, Volvo, Rivian, Lucid and others), with facelifts such as the 2016 and 2021 Model S fronts, Model Y Juniper and the 2025 IONIQ 5; each line links the rows of its most common vehicle type.

**Markets.** A flat catalog row carries no market of its own, so a request with `market` used to answer `SCOPE_UNVERIFIED` for every row outside the graph. Two kinds of evidence now verify a row for a market:

- **Reviewed rows.** The rows of `manufacturer-reviewed` and `manufacturer-reviewed-catalog` ship the market they were reviewed for (a 4 KB mask in the bundle; the URLs and notes stay in `data/evidence/`). `resolveVehicle("2012 Nissan Navara D40", { market: "AU" })` is `MATCHED`; the same row with `market: "US"` stays `SCOPE_UNVERIFIED`.
- **Market-scoped appearances.** Where a market sold a different shape under a name other markets share, the graph holds `generation` and `visual` identities scoped by `markets`, `years` and `yearBasis` and linked to the catalog rows they describe. Their line carries no name, so they never capture the name: without `market`, `2019 Ford Ranger` resolves exactly as before. With a market, a row answers through the identities linked to it whose whole scope fits the request.

```typescript
const au = { market: "AU", yearBasis: "catalog-year", depth: "visual" } as const;
resolveVehicle("2019 Ford Ranger", au);                              // MATCHED ford:ranger:px:facelift-2015
resolveVehicle("2022 Ford Ranger", au);                              // AMBIGUOUS: the PX and the Next-Generation Ranger were both sold
resolveVehicle("2021 Ford Ranger", { market: "US", depth: "visual" }); // MATCHED ford:ranger:north-america-2019:original
resolveVehicle("2012 Nissan Navara", au);                            // AMBIGUOUS: D22 and D40 were sold side by side
resolveVehicle("2012 Nissan Navara D22", au);                        // MATCHED nissan:navara:d22:documented
```

The Australian Ford Ranger (PX, its 2015 front, Next-Generation), Toyota HiLux (seventh to ninth generation and their fronts), Nissan Navara (D22, D40, D23 and its 2021 front, the 2026 truck) and Toyota LandCruiser 70 (2007, 2009, the 2016 single cab-chassis body, 2023) are dated this way from Ford, Toyota and Nissan Australia sources, as calendar years on sale (`catalog-year`), never converted to model years. A changeover year keeps every shape sold in it. At `catalog` depth the answer is the verified row, with the appearances in scope in `visualIdentityIds`. Years, markets and facelifts without a manufacturer source stay unresolved.

`visualCompatibility` in the graph now records pairs that must not share an appearance although their names suggest it (the Australian PX Ranger and the North American Ranger of 2019-2023, Navara D22 and D40, a generation and its successor in the changeover year). `evaluateVisualCompatibility()` reads them; they are directional and deny wins. The same is recorded for look-alikes of two makes or two cars under one name: the Toyota bZ4X and the Subaru Solterra as launched (jointly developed, different fronts) and the Mercedes-Benz GLC of 2022 against the electric GLC with EQ Technology.

**Twins.** The first `allow` rules name pairs that are one exterior shape sold under two names, so that one image can stand for both: the Opel and Vauxhall Corsa with the 2023 front (2024-2025), Astra as revealed in 2021 (2022-2025) and Mokka as launched in 2021 (2021-2024), Opel dated for Germany and Vauxhall for the United Kingdom, as calendar years on sale.

```typescript
import { getVisualCompatibilityRules } from "@meterapp/vehicle-db/resolve";
import { evaluateVisualCompatibility } from "@meterapp/vehicle-db/identity";
const rules = getVisualCompatibilityRules(); // each with id, decision, rationale, evidenceIds and scope
evaluateVisualCompatibility(rules, "opel:corsa:2019:facelift-2023", "vauxhall:corsa:2019:facelift-2023", { year: 2024, market: "DE", yearBasis: "catalog-year" }); // "allow"
evaluateVisualCompatibility(rules, "vauxhall:corsa:2019:facelift-2023", "opel:corsa:2019:facelift-2023", { year: 2024, market: "GB", yearBasis: "catalog-year" }); // "allow": the other direction is its own rule
evaluateVisualCompatibility(rules, "opel:corsa:2019:facelift-2023", "vauxhall:corsa:2019:facelift-2023", { year: 2023, market: "DE", yearBasis: "catalog-year" }); // "unknown": outside the dated years
evaluateVisualCompatibility(rules, "toyota:bz4x:first:original", "subaru:solterra:first:original", { year: 2024, market: "US", yearBasis: "catalog-year" }); // "deny"
```

An allow is recorded only when the manufacturer's own material shows the two as one car and the only visible difference is the brand emblem and lettering. It says so in its `rationale`: the shape is shared, the emblem is not, so an application that draws badges redraws or checks the views where the emblem shows. Steering side and number plates follow the market and are outside the rule. An allow is scoped by `years`, `markets` (the requesting side's) and `yearBasis`, is recorded once per direction, and is never chained: Opel Corsa → Vauxhall Corsa says nothing about a third car. Pairs whose fronts, lamps, grilles or bumpers differ get a deny or no rule; a pair without a rule is `unknown`, never allowed.

`@meterapp/vehicle-db/identity` exports the graph types and `evaluateVisualCompatibility`; `getVisualCompatibilityRules()` from `@meterapp/vehicle-db/resolve` returns the bundled rules. The latter evaluates direct, directional, scoped allow/deny rules: missing rules return `unknown`, an applicable deny wins, and approvals are never reversed or chained. It is a portable fact evaluator, not an asset database. Applications own reviewed asset bindings and final sharing policy. The bundled allow rules are facts about shapes, not approvals of any image.

Raw configuration and homologation evidence stays in build-time sidecars under `data/evidence/`, outside the npm bundle. See [the implementation plan](docs/catalog-update-plan.md) and [source investigation](docs/source-investigation.md).

## What a model label describes

A register can list a family such as Benelli LEONCINO alongside more specific
catalog models. To find evidence for one selection, pass its IDs and year to
the optional `@meterapp/vehicle-db/labels` entry point.

```typescript
import { getModelLabelEvidence } from "@meterapp/vehicle-db/labels";

getModelLabelEvidence({ makeId: 2741930987, modelId: 1057428879, year: 2024, vehicleTypeId: 1 });
// [{ sourceId: "uk-dft-vehicle-licensing", kind: "model-family" }]
```

The UK register records multiple distinct model codes under this generic label
in 2024. A caller can ask for the specific model before selecting a variant.
Other sources can describe the same selection differently. Pass `sourceId`
to check only that register. A result of `[]` means no evidence is recorded.

The first set covers selected UK `model-family` observations and vPIC labels
classified as `make-only`, `vehicle-class`, `body-style`, `incomplete-vehicle`
or `other-make-prefix` (a model label that starts with another brand).
These describe source wording. They do not establish visual
equivalence, imply that a vehicle was sold or change search or resolution.

## Appearance packages

An appearance package is a factory option that keeps a vehicle's body but changes what its outside looks like (Lexus F SPORT, BMW M Sport, Hyundai N Line). A picture of the base car is not a picture of the package. `@meterapp/vehicle-db/packages` lists the packages offered on a catalog vehicle, so a consumer can ask by the row it already holds:

```typescript
import { getAppearancePackages } from "@meterapp/vehicle-db/packages";

getAppearancePackages({ makeId: 515, modelId: 2184, year: 2021, market: "US" }); // Lexus IS
// [{ slug: "f-sport", name: "F SPORT",
//    specificationId: "lexus:is:third:sedan:fsport:us:2021",
//    visualIdentityId: "lexus:is:third:sedan:fsport:us:2021:exterior",
//    exteriorDifferences: ["grille", "front_bumper", "rear_bumper", "side_skirts", "spoiler", "wheels", "badges", "exhaust"],
//    years: [2021, 2022, 2023, 2024], markets: ["US"], yearBasis: "model-year", evidenceIds: [...] }]
getAppearancePackages({ makeId: 515, modelId: 2184, year: 2021 }); // []: the package is scoped to the US
getAppearancePackages({ makeId: 515, modelId: 2184, year: 2021, anyMarket: true }); // [F SPORT (US)]: every market
```

- `slug` is the maker's package name in lower-case kebab form (`appearancePackageSlug("F SPORT")` is `f-sport`). It is unique per catalog vehicle and year (two packages may share it only in disjoint markets) and stable once published.
- A market-scoped package is returned only when `market` is given and in its scope; with no market, only packages without a market scope are returned.
- `anyMarket: true` returns every package offered on the row in that year in any market, in one call: exactly the union, by `specificationId`, of the call without a market and the call for every market. A package is included when its specification and its exterior are both unscoped, only one of them is market-scoped, or both are scoped and their market lists share a market. `market` is ignored when `anyMarket` is true. The result has the same shape and order (by `slug`, then `specificationId`) as any other call.
- `exteriorDifferences` are the parts the package's evidence shows differ from the base car, from a fixed list (`EXTERIOR_DIFFERENCES`): `grille`, `front_bumper`, `rear_bumper`, `side_skirts`, `wheels`, `badges`, `mirrors`, `spoiler`, `exhaust`, `lamps`, `trim_color`. A part the source does not show is not listed, and options such as a handling package are left out.

In the graph a package is a `specification` identity whose `specification.trim` is the package name, under the derivative (body) it is offered on, with `years`, `markets` and `yearBasis` from its evidence; a `visual` identity under it carries `exteriorDifferences`; and catalog links with `relation: "offered-on"` name the catalog rows it is offered on. Those rows still describe the base car, so `resolveVehicle` ignores offered-on links and never walks from a base car down to a package: `2022 Lexus LX 600` resolves exactly as before, and `2021 Lexus IS F Sport` stays `UNRESOLVED_TOKENS` instead of becoming the IS F. A performance model with its own bodywork (IS F, M3) or a body (Touring, a cab) is a catalog model, never a package.

| Package | Rows offered on | Years | Markets | Exterior differences | Evidence |
| --- | --- | --- | --- | --- | --- |
| Lexus IS F SPORT | IS, IS 350, IS 350 AWD, IS350; IS 300, IS 300 AWD, IS300 (2024) | 2021–2024 (model year) | US | grille, front and rear bumper, side skirts, spoiler, wheels, badges, exhaust | Lexus USA newsroom, 2021–2024 releases |
| Lexus LX 600 F SPORT | LX, LX 600 | 2022 (model year) | US | grille, wheels | Lexus 2022 LX 600 press release |
| Lexus LX 600 F SPORT | LX, LX 600 | 2026 (catalog year) | VN | grille, wheels | Lexus Vietnam LX 600 F SPORT page |

## Factory wheels and calipers

Which wheels and brake calipers a maker offered on a car is a separate package, [`@meterapp/vehicle-options`](packages/options/README.md), which answers by the same `makeId` and `modelId`. Install it only if you need it.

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

Registers name the same car differently: the UK register files `BMW 320i`, `330i` and `M340i` under `3 SERIES`, `GLA 180` under `GLA CLASS`, the Evoque under `RANGE ROVER EVOQUE`. Line linkage is reviewed data, one file per make in `data/evidence/market-lines/`, built from the UK register's own model descriptions beside each family label. The first reviewed makes are BMW, Mercedes-Benz, Audi, Toyota, Lexus, Land Rover, Volkswagen, Ford, Chevrolet, Nissan, Kia, Hyundai and Honda (about a third of car, MPV and truck rows since 2015); the rest are backfilled one make per run ([runbook](docs/market-lines.md)).

`getDataSources()` says which market each source proves (`markets`), whether markets are per row (`rowMarkets`, the reviewed manufacturer sources) and where it is complete (`complete`): the UK DfT register for GB (manufacture years 2000–2025), vPIC for US (2000 on), RDW for NL (2005 on) and Malaysia JPJ for MY (2016 on), for cars, trucks and MPVs. New Zealand's register (Asian-origin vehicles only), Australia's Green Vehicle Guide (until its line linkage is reviewed), the Indian and Brazilian catalogs and FuelEconomy.gov prove presence only; the EU register keeps no country per row and proves no single market. Registered is not sold new: a register lists personal imports, so the UK's 4-Runners make the 4Runner `listed` in GB.

Markets without a register (Australia, Japan, South Africa, Ireland...) are covered by reviewed offers in `data/evidence/market-offers.json`, verified on the seller's own pages: the Ram 1500, 2500 and 3500 in Australia and New Zealand, the Silverado 1500 and HD in Australia, the F-150 and Tundra in Australia, the GMC Yukon in Australia and New Zealand, and Alpina in Great Britain.

Generations and facelifts dated against the UK and Dutch (and US) registers carry those registers as their `markets` with `marketBasis: "registers"`: the scope says where the dates were checked, not that the car was sold there, so it never makes a row `listed` (the Cybertruck, R1T and Lucid Air are dated so and are not listed in GB by it). Only scopes resting on evidence of a market (the Australian HiLux, Ranger and Navara, Vauxhall in GB, Opel in DE, Vietnamese and Indian catalogs) count.

`resolveVehicle(query, { market })` now says what a `MATCHED` rests on: `marketEvidence: "scoped"` when a reviewed row or an identity scoped to that market matched, `"unscoped"` when only identities with no market scope did (the Tesla Cybertruck matches under any market).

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

Every result has `popularity` (0–15, register volume; see [Driver search and autocomplete](#driver-search-and-autocomplete)). Model results contain `years` and a year-specific `variants` array. Make results intentionally omit models, allowing applications to transition into the existing `getModels` flow after the driver chooses a make.

## SQL: SQLite, Postgres and CSV

Every [GitHub release](https://github.com/MeterApp/vehicle-db/releases) carries the same catalog as database files, built from the data the package ships (`pnpm run export:db` builds them locally into `exports/`):

| File | What it is |
|---|---|
| `vehicle-db.sqlite.gz` | Every table with primary keys and indexes, plus `models_search`, a full-text index for autocomplete |
| `vehicle-db.postgres.sql.gz` | Schema `vehicle_db` and its rows; `psql -f` loads it, and reloads it in one transaction |
| `vehicle-db.csv.tar.gz` | One CSV per table, header row first |
| `datapackage.json` | The tables, columns, keys, row counts and checksums |

```bash
gh release download --repo MeterApp/vehicle-db --pattern "vehicle-db.postgres.sql.gz"
gunzip -c vehicle-db.postgres.sql.gz | psql "$DATABASE_URL"
```

The tables come in three layers that share keys, so you load only what you need. A model year's key is `(year, model_id, vehicle_type_id)` everywhere: one model id can be published under two vehicle types.

| Layer | Tables |
|---|---|
| core | `sources`, `vehicle_types`, `makes`, `models`, `model_years`, `model_year_sources` |
| markets | `model_year_markets`, `market_reviewed_makes`, `market_line_names`, `market_offers` |
| identity | `identities`, `identity_links`, `identity_aliases`, `make_aliases`, `visual_compatibility`, `evidence` |

Autocomplete in SQLite (prefix search, longest-published models first):

```sql
SELECT m.make_name, m.model_name, m.first_year, m.last_year
FROM models_search s
JOIN models m ON m.model_id = s.rowid / 100000 AND m.vehicle_type_id = s.rowid % 100000
WHERE models_search MATCH 'honda civ*'
ORDER BY m.year_count DESC
LIMIT 10;
```

In Postgres, the load script ends with the two statements that add a trigram index for the same search (they need the `pg_trgm` extension, so they are left for you to run). The files are under the same terms as the package's data: see [DATA-LICENSE.md](DATA-LICENSE.md).

## Data sources

| Source | Coverage in this snapshot | Terms |
|---|---|---|
| [NHTSA vPIC](https://vpic.nhtsa.dot.gov/api/) | U.S. passenger cars, trucks, and MPVs; model years 1990–2027 | U.S. government public data |
| [UK DfT/DVLA vehicle licensing statistics](https://www.gov.uk/government/statistical-data-sets/vehicle-licensing-statistics-data-files) | 701 normalized makes across cars, motorcycles, goods vehicles, buses and coaches, and other vehicles; manufacture years 1990–2025 | [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/) |
| [Atul Auto product catalog](https://atulauto.co.in/products/) | Current Indian passenger and cargo auto-rickshaw range; catalog years 2024–2026 | Source attribution; factual product names only |
| [NZTA Motor Vehicle Register](https://www.nzta.govt.nz/resources/new-zealand-motor-vehicle-register-statistics/new-zealand-vehicle-fleet-open-data-sets) | 30,534 Asian-origin car, truck, bus, motorcycle, and moped model-year records from 12 countries of origin; vehicle years 1990–2026 | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| [Malaysia JPJ registration transactions](https://data.gov.my/data-catalogue/registration_transactions_car) | 6,678 passenger car, MPV, jeep, pickup, and window-van model/registration-year records; 2015–2026 | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| [Australian Green Vehicle Guide](https://www.greenvehicleguide.gov.au/) | 7,159 passenger car, SUV, ute and van model/year records for the new light vehicles (up to 3.5 t) offered in Australia, each guide entry from its release for at most three years; a model the catalog already holds is listed only on its existing rows; 1997–2026 | © Commonwealth of Australia ([terms](https://www.infrastructure.gov.au/copyright)); factual make, model and year names only |
| [EEA CO2 monitoring of new passenger cars and vans](https://www.eea.europa.eu/en/datahub/datahubitem-view/fa8b1229-3db6-495d-b18e-9c9b3267c02b) | 29,939 passenger car (M1) and van (N1) model/registration-year records from 235 makes reported by EU member states, Iceland, and Norway; 2010–2025 | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| [Netherlands RDW vehicle register](https://opendata.rdw.nl/Voertuigen/Open-Data-RDW-Gekentekende_voertuigen/m9d7-ebf2) | 73,299 passenger car, commercial vehicle, bus, and motorcycle model/first-admission-year records from 627 makes licensed in the Netherlands; 1990–2026 | [Public domain (RDW Open Data)](https://opendata.rdw.nl/) |
| [Brazil SENATRAN national vehicle register (RENAVAM)](https://dados.transportes.gov.br/dataset/registro-nacional-de-veiculos-automotores-renavam) | 5,533 car, pickup, van, SUV, minibus, and motorcycle model/manufacture-year records from 45 makes, mapped from Brazil's registered fleet; 1990–2026 | [Public domain (dados.transportes.gov.br)](https://dados.transportes.gov.br/dataset/registro-nacional-de-veiculos-automotores-renavam) |
| [Hyundai Motor Brasil line-up](https://www.hyundai.com.br/) | The Brazil-exclusive HB20 family (HB20 hatchback, HB20S sedan, HB20X crossover), 40 model-year records; Brazilian model years 2013–2027 | Source attribution; factual product names only |
| [FuelEconomy.gov](https://www.fueleconomy.gov/) (U.S. DOE/EPA) | U.S. models the fuel-economy catalog lists as distinct models but vPIC does not list under any model year: the 2026 Maserati GT2 Stradale and MCPURA Spyder, 2 model-year records | U.S. government public data |
| [Changan official sales/configuration catalog](https://www.changan.com.cn/dealer_inquiry) | Active Chinese-market families, with Saudi and Mexican regional evidence retained; separate catalog-year and explicit model-year snapshots | Source attribution; factual product names only |
| [SGMW official sales catalogs](https://www.sgmw.com.cn/mobile/wulingRedBadge) | On-sale Wuling and Baojun models in China, with Indonesian Wuling evidence retained; separate catalog-year and explicit model-year snapshots | Source attribution; factual product names only |
| [Bajaj global country catalogs](https://www.bajajauto.com/global) | Indian and accessible export-market passenger/cargo three-wheelers and four-wheel Qute; observed calendar-year catalog | Source attribution; factual product names only |
| [Reviewed dated manufacturer market catalogs](https://lynkco.com.vn/en) | Individually documented dated or explicitly retrieved catalog observations in Vietnam, India, China, the United States, the United Kingdom, Germany, South Africa, Mexico, Turkey, Russia and Indonesia; includes regional MPVs, Indian cars, motorcycles, scooters, trucks and buses, and announced Torcal | Source attribution; factual product names only |

Year means the source’s model year for NHTSA, year of manufacture for DfT/DVLA (falling back to year of first use when manufacture year is unavailable), catalog year for Atul Auto, vehicle year for NZTA, registration year for Malaysia JPJ, the years a model was current in Australia (from its Australian release) for the Green Vehicle Guide, the reporting (registration) year for the EEA register, the year of first admission (first registration anywhere, so imported used vehicles keep their original year) for the Dutch RDW register, the year of manufacture on the registration certificate (ano de fabricação) for the Brazilian SENATRAN register, the Brazilian model year (ano/modelo) for the Hyundai Motor Brasil line-up, and the U.S. model year for FuelEconomy.gov. From 2007 onward, NZTA vehicle year means the year of first registration in New Zealand or overseas. Registration sources are evidence that a make/model was present in that market and do not guarantee a factory model-year designation. Source filters let applications choose the semantics appropriate for their workflow.

UK source attribution: Contains public sector information licensed under the Open Government Licence v3.0. Source: Department for Transport and Driver and Vehicle Licensing Agency.

NZTA and Malaysia source attribution: Licensed under Creative Commons Attribution 4.0 International. Sources: New Zealand Transport Agency Waka Kotahi and Malaysia Road Transport Department/data.gov.my.

EEA source attribution: Licensed under Creative Commons Attribution 4.0 International. Source: European Environment Agency, *Monitoring of CO2 emissions from passenger cars* and *Monitoring of CO2 emissions from vans*, Regulation (EU) 2019/631. Member states report the make and commercial name inconsistently (multi-brand strings, legal entities, and trim-level names), so the importer merges brand spellings, drops engine and gearbox suffixes, keeps a make/model/year only when at least two countries report it or one country reports it more than 1,000 times, and uses the most reported spelling of each model name. The latest year is provisional data. EU vehicle categories map to the catalog as M1/M1G → Passenger Car and N1/N1G/N2 → Truck.

Hyundai Motor Brasil attribution: HB20, HB20S and HB20X are factual product names from Hyundai Motor Brasil's published line-up; launch (September 2012, January and April 2013) and discontinuation (HB20X, January 2022) dates come from Hyundai's announcements.

FuelEconomy.gov attribution: GT2 Stradale and MCPURA Spyder are factual 2026 model names from the U.S. Department of Energy and EPA fuel-economy catalog (vehicle records [50273](https://www.fueleconomy.gov/feg/noframes/50273.shtml) and [50274](https://www.fueleconomy.gov/feg/noframes/50274.shtml)), which lists them as distinct models while vPIC files neither name for any model year. The 2026 MCPura itself comes from vPIC. Contributed in [#20](https://github.com/MeterApp/vehicle-db/pull/20).

SENATRAN source attribution: Registro Nacional de Veículos Automotores (RENAVAM), Secretaria Nacional de Trânsito (SENATRAN), Ministério dos Transportes, published as public domain open data. The monthly fleet file counts the vehicles registered in each municipality by make/model and year of manufacture. RENAVAM records make and model as one abbreviated, often trim-level string (`CHEV/ONIX 10MT LT2`, `I/TOYOTA HILUX CDSRXA4FD`) and no vehicle type, so the importer adds the counts up nationally and maps the strings to model families and vehicle types with the reviewed table in `scripts/senatran-br-models.ts`, which covers about 91% of the vehicles manufactured since 1990. Unmapped strings are dropped rather than guessed, including heavy trucks, bus bodies, and trailers; the importer logs the largest unmapped families so the table can grow. A make/model/year needs at least ten registered vehicles.

RDW source attribution: Open Data RDW (Dienst Wegverkeer), public domain. The register only contains vehicles currently licensed in the Netherlands, is republished daily, and is the freshest European source in the catalog. The same brand and model-name normalization as the EEA source is applied, plus a minimum of three vehicles per make/model/year to drop typos; RDW vehicle kinds map as Personenauto → Passenger Car, Bedrijfsauto → Truck, Bus → Bus, and Motorfiets → Motorcycle.

New sources in 2.13.0:

- [FuelEconomy.gov bulk feed](https://www.fueleconomy.gov/feg/ws/): 2022–2027 model-year configurations; U.S. government public data. Historical U.S. estate bodies (Cadillac CTS Wagon, Ford Focus Station Wagon, Jaguar X-Type Sport Brake, Mazda 6 Sport Wagon, Mercedes-Benz C-Class Wagon and E-Class Wagon, Saab 9-5 Wagon/SportCombi, Subaru Legacy Wagon; 76 model years) come from exact EPA model names through the reviewed mappings in `data/evidence/fueleconomy-us-body-derivatives.json`, with observed years and EPA record IDs in `data/evidence/fueleconomy-us-body-derivatives-observed.json`. The same mappings add the convertible years before 2022 of the BMW 2 Series (228i, 230i, M235i and M240i Convertible, each also as xDrive; 2015–2021) and the Mercedes-Benz C-Class (C300 and C300 4matic, AMG C43 4matic, AMG C63 and AMG C63 S Convertible; 2017–2021), 52 model years in all, each convertible under its exact EPA name. The legacy Maserati source remains independently addressable. Configuration suffixes are preserved, with a reviewed separator-only normalization for Mercedes-Benz AMG G63.
- Reviewed manufacturer evidence: eight model-year records for Saudi Kia Pegas and U.S. BMW body derivatives / Lamborghini STO. Factual names only, with per-record URLs and market/year rationale in `data/evidence/manufacturer-reviewed.json`. GSO/SASO bulk data is not bundled; access/permission dependencies are documented in the source investigation.

## Dated manufacturer catalogs

The reviewed manufacturer sources now include focused US, Indian and Vietnamese additions. `manufacturer-reviewed` carries explicit model-year evidence; `manufacturer-reviewed-catalog` uses **catalog years**: a model was marketed during a specific year documented by a dated sales offer, sales bulletin or manufacturer catalog. These calendar years are not model years or years of manufacture. Bulk sources start in 1990; a reviewed manufacturer record may date an earlier production vehicle (from 1900) when its own source states the year, as the 1957 Chevrolet Nomad and 1963 Studebaker Avanti do. `getDataSources().yearBasis` identifies these reviewed sources; the per-row rationale remains in `data/evidence/manufacturer-reviewed.json`, and the market of each reviewed row also ships in the bundle so that `resolveVehicle(query, { market })` can match it.

For scoped resolution of a dated catalog record, pass `yearBasis: "catalog-year"` and its evidenced market. Catalog presence does not establish a generation, facelift, derivative or render; requesting visual depth remains unresolved without reviewed appearance evidence. Lynk & Co 03 and 03+ stay distinct, as do Defender OCTA, Range Rover Sport SV and Cayenne Electric from their base models. The regional additions cover only individually evidenced years; 07, generic Song and unverified editions remain pending in [the source plan](docs/mail-coverage-source-plan.md).

New coverage in 2.16.0 adds 22 year/model/type records: seven consistently labeled Saudi Changan model-year entries, four Mexican Changan catalog facts (one overlaps the Saudi CS75 Plus), six Indonesian Wuling models, and six Indian Bajaj passenger/cargo three-wheelers. Per-record official evidence and year semantics are in `data/evidence/manufacturer-reviewed.json`; the regional audit is in [regional-coverage-status.md](docs/regional-coverage-status.md). `WULING` is now a make alongside the official Malaysian `TQ WULING`; search accepts `wuling bingo` for the latter without changing its published IDs or equating Bingo with BinguoEV.

Broad catalogs in 2.17.0 replace individual Changan/Wuling/Bajaj regional edits with `pnpm run refresh:manufacturer-catalogs`. Five source snapshots separate official active sales catalogs from explicitly labeled model years: Changan (including separate CHANGAN NEVO), SGMW (separate WULING and BAOJUN), and Bajaj country catalogs. They add 73 selections while retaining all published IDs and legacy source filters. Manufacturer evidence, reviewed translation/body mappings, and manual discovery indexes are retained outside the runtime bundle; see [broad-manufacturer-catalogs.md](docs/broad-manufacturer-catalogs.md).

Indian catalogs in 2.19.0 add five sales-catalog snapshots refreshed with `pnpm run refresh:india`. Exact reviewed links/headings/selectors preserve model suffixes and published make IDs; their 2026 years mean observed calendar-year catalog presence. Broad dated portfolios refresh with `pnpm run refresh:india-history` into those same sources: Mahindra, Honda, Yamaha, MG and Ola establish individually evidenced 2020–2025 calendar years. Four Tata 2025 portfolio facts, three Ather 2024 sales facts and two individual Ciaz 2023–2024 sales facts use the existing reviewed catalog source. Historical manuals, fiscal-year periods and successor names do not create guessed year ranges or image-sharing permissions. Source mappings, original names, URLs and retrieval hashes stay outside the runtime bundle; see [the historical source review](docs/indian-historical-catalogs.md).

## Factory colors

Factory paint availability is not included. The NZTA and Malaysia records contain the observed basic color of each registered vehicle, not the manufacturer’s stock colors for a make/model/year. Treating those fields as factory availability would produce false positives from repaints, imports, and broad color categories, so the importers intentionally omit them. A future color API should require manufacturer-backed paint options with explicit market and model-year provenance.

New coverage in 2.18.0 adds 112 sourced year/model/type records and four makes (Ather, Eicher, Ashok Leyland and Ola Electric), with explicit catalog-year versus model-year evidence. Lexus LX 600 F Sport and China LX 570 Peak Edition gain separate specification and exterior identities; G60 queries link the existing BMW sedan ID. Generic families, missing years and markets, and unverified suffixes remain unresolved at visual depth. See [coverage acceptance criteria](docs/coverage-expansion-2026-10.md).

| [TVS Indian sales catalog](https://www.tvsmotor.com/Our-Products/Vehicles) | 27 reviewed product/family selections observed in 2026; motorcycles, scooters and passenger/cargo three-wheelers | Source attribution; factual product names only |
| [Hero Indian motorcycle catalog](https://www.heromotocorp.com/en-in/motorcycles.html) | 18 reviewed motorcycle selections observed in 2026 under the preserved HERO MOTOCORP LTD make ID | Source attribution; factual product names only |
| [Indian commercial manufacturer catalogs](data/evidence/manufacturer-catalogs/india-commercial.json) | 32 dated Tata, Ashok Leyland and Eicher product/family selections; goods vehicles remain distinct from buses | Source attribution; factual product names only |
| [Indian passenger-car sales catalogs](data/evidence/manufacturer-catalogs/india-passenger.json) | 55 reviewed current/historical product/family selections across Indian-market manufacturers; individually evidenced calendar years | Source attribution; factual product names only |
| [Other Indian two-wheeler sales catalogs](data/evidence/manufacturer-catalogs/india-two-wheelers.json) | 72 current/historical Bajaj, Honda, KTM, Suzuki, Royal Enfield, Yamaha, Harley-Davidson and Ola selections | Source attribution; factual product names only |


## Snapshot stats

| | |
|---|---:|
| Years | 1931–2027 |
| Sources | 24 |
| Vehicle types | 7 |
| Makes | 1,652 |
| Models | 43,974 |
| Model years | 213,782 |
| Make records (`getMakes()`) | 1,664 |
| Model records (distinct `modelId`) | 49,429 |
| Model-year records (`getModels()`) | 235,332 |
| Bundled TypeScript data | 8.51 MB |

## Refreshing and rebuilding

The committed source snapshots make the package build deterministic and offline:

```bash
pnpm run build:data
pnpm test
pnpm run typecheck
pnpm run build
```

Refresh either network source independently, then rebuild the combined catalog:

```bash
pnpm run refresh:uk-dft
pnpm run refresh:nhtsa -- --start-year 2025 --end-year 2027 --merge --cache-dir .cache/nhtsa
pnpm run refresh:nzta-asia-pacific -- --start-year 1990 --end-year 2027
# One reviewed name from every year, leaving the rest of the snapshot as it was:
pnpm run refresh:nzta-asia-pacific -- --only "MITSUBISHI|PAJERO SPORT"
pnpm run refresh:malaysia-jpj -- --start-year 2015 --end-year 2026
pnpm run refresh:au-gvg
pnpm run refresh:eea-co2 -- --start-year 2010 --end-year 2026
pnpm run refresh:rdw-nl -- --start-year 1990 --end-year 2026
pnpm run refresh:senatran-br
pnpm run refresh:fueleconomy-us -- --start-year 2022 --end-year 2027
pnpm run refresh:reviewed
pnpm run refresh:manufacturer-catalogs
pnpm run build:data
```

**A refresh only adds.** Registers drop scrapped vehicles, count thresholds move between releases, and manufacturers re-file model years in vPIC (the 2026 Maserati MC20 became the MCPura in September 2026), but an application may already store a year/make/model this package published. Every importer therefore keeps the entries its previous snapshot published and the source no longer reports, and logs how many it kept; pass `--prune` to drop them deliberately, for example to remove a source error. Model-year sources run a year ahead of the calendar, so the NHTSA and NZTA importers default to ending next year; registration sources end with the current year.

The NHTSA API rate-limits aggressively: past a few requests a second its CDN answers HTTP 403 to every request from the address for an hour or more. The importer spaces requests (`--concurrency 2`, `--interval-ms 500` by default), stops at the first sustained 403 instead of retrying into the block, and with `--cache-dir` keeps every answer it already received, so rerunning the same command later resumes where it stopped. A full NHTSA refresh can take hours; to refresh recent model years, fetch only those years and merge them into the existing snapshot with `--merge`, as above. The UK importer downloads the two official VEH0124 CSV files. The NZTA importer discovers the current official ArcGIS service and requests distinct records for supported vehicle types and Asian countries of origin. The Malaysia importer downloads annual JPJ CSVs and aggregates individual transactions into unique model/registration-year records. The EEA importer discovers the current final and provisional register tables from the EEA DiscoData catalogue and asks its public SQL endpoint for make/commercial-name counts grouped by reporting country and year, so it never downloads the individual registration records; `--min-countries` and `--min-count` tune the noise filter. The RDW importer asks the Socrata API for make/commercial-name counts per year of first admission, one request per year, so a refresh takes about ten minutes and can be run any day to pick up the latest registrations. The SENATRAN importer finds the newest monthly fleet archive (about 140 MB) on the Ministry of Transport's open data portal, resumes the download whenever the server drops the connection, and reads the archive without extracting it; `--input` rebuilds from an archive or extracted file already on disk. Importers assign deterministic numeric IDs, write normalized snapshots, and discard temporary raw downloads.

## Evidence and regression checks

```bash
pnpm run refresh:rdw-nl -- --start-year 2026 --end-year 2026 --evidence-out .cache/rdw-evidence.json
pnpm run refresh:eea-co2 -- --start-year 2024 --end-year 2024 --evidence-out .cache/eea-evidence.json
npx tsx scripts/reconcile-source.ts
pnpm run check:compatibility -- <prior-release-git-ref>
pnpm run replay
pnpm run replay -- /private/replay.json /private/report.json
```

Replay cases contain `query` (or `make`, `model`, `year`), `cohort` (`customer`, `synthetic`, `haraj-sweep`), optional `n`, resolver `options`, `expectedStatus`, and `forbiddenModelNames`. Reports record catalog, fixture and resolver hashes, commit/version, and separate cohort totals. Unreviewed matches measure resolution coverage only; they do not establish render correctness. Synthetic cohorts have zero demand weight. Never commit customer exports.

## License

- **Code** (`src/`, `scripts/`, the compiled JavaScript): [ISC](LICENSE).
- **Data** (`data/` and the catalog, identity and market data compiled into the package): each upstream record keeps its source's terms ([Data sources](#data-sources)), and this project's compilation, identity graph, aliases, market lines and evidence notes are [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). If you redistribute the data, attribute it as [DATA-LICENSE.md](DATA-LICENSE.md) says, with the attribution lines of the sources you use.

Make and model names are trademarks of their owners and are used only to identify vehicles.
