# @meterapp/vehicle-options

The factory wheels, brake calipers and wheel fitment of the cars in [`@meterapp/vehicle-db`](https://www.npmjs.com/package/@meterapp/vehicle-db): which wheels a maker offered on a model, in which size, finish and trim, in which year and country, each with its source.

It is a separate package, so an app that only needs makes and models never downloads it. It works offline and has no dependencies.

```bash
npm install @meterapp/vehicle-db @meterapp/vehicle-options
```

## Use it

Ask with the IDs `@meterapp/vehicle-db` gives you:

```ts
import { getMakes, getModels } from "@meterapp/vehicle-db";
import { getWheels, getCalipers, getEvidence } from "@meterapp/vehicle-options";

const year = 2027;
const { makeId } = getMakes({ year }).find((make) => make.makeName === "AUDI");
const { modelId } = getModels({ year, makeId }).find((model) => model.modelName === "SQ7");

getWheels({ year, makeId, modelId, market: "US" });
// [{ design: { id: "audi:wheel:5-double-spoke", name: "5-double-spoke", … }, finish: "bicolor",
//    look: "audi:wheel:5-double-spoke~bicolor", diameter: 22, width: 10, rearWidth: 11,
//    tires: { front: "285/40R22", rear: "305/35R22" }, availability: "standard", market: "US", … }, …]

getCalipers({ year, makeId, modelId, market: "US" }).map((caliper) => caliper.color); // ["black", "red"]
```

| Function | Answer |
| --- | --- |
| `getWheels(query)` | Factory wheels: design, finish, sizes, tires, trims |
| `getCalipers(query)` | Brake caliper colors |
| `getVehicleOptions(query)` | Both, or one `kind` |
| `getWheelFitment(query)` | Bolt pattern, center bore, thread, smallest rim that clears the brakes |
| `getOptionCoverage(query)` | Which lists are complete |
| `listVehiclesWithOptions({ market, complete })` | Every vehicle on record |
| `listDesigns({ makeId, kind })`, `getDesign(id)` | The designs themselves |
| `getEvidence(ids)` | The sources behind an answer |

`query` is `{ year, makeId, modelId, market? }`. Without a market the answer covers every market on record, and each result names its own.

## Read the answers right

- **Nothing found means nothing recorded.** It does not mean the maker offers nothing. `getOptionCoverage` says when a list holds every factory wheel (dealer accessories aside).
- **`look` is the key to store things under:** the design and its finish, the same on every car that offers it. Published design, look and offer IDs do not change.
- **`trims` are the maker's own words.** Without them, the offer holds for the whole model.
- **Leaves out:** prices, because they change, and pictures.
- **Fitment is for reference.** Check it against the car before buying or fitting a wheel.

## Something missing or wrong?

[Open an issue](https://github.com/MeterApp/vehicle-db/issues) with the car, the country and a link to the maker's page. To add it yourself, see [adding options](https://github.com/MeterApp/vehicle-db/blob/main/docs/vehicle-options.md).

## License

Code: ISC. Data: [CC BY 4.0](DATA-LICENSE.md). Make, model and wheel names belong to their owners and are used only to identify them.
