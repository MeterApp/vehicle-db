[← README](../README.md)

# Identity: which car is it?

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

**Years outside a reviewed name.** A name reviewed for one generation or market does not hide the catalog's other years. Without a `market`, a year row that no identity is linked to answers `MATCHED` at catalog depth, with no identity: `2004 Land Rover Defender 130` is the old truck's row. A row an identity is linked to still needs the market it was reviewed for (`2025 Land Rover Defender 130` needs `market: "US"`).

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

Raw configuration and homologation evidence stays in build-time sidecars under `data/evidence/`, outside the npm bundle. See [the implementation plan](catalog-update-plan.md) and [source investigation](source-investigation.md).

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
| Ford F-150 XLT | F-150 SuperCrew | 2026 (model year) | US | grille, front bumper, wheels, mirrors, lamps, trim colour | Ford's US 2026 F-150 order guide, XLT and Lariat pages |

## Factory wheels and calipers

Which wheels and brake calipers a maker offered on a car is a separate package, [`@meterapp/vehicle-options`](../packages/options/README.md), which answers by the same `makeId` and `modelId`. Install it only if you need it.
