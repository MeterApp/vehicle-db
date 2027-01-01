[← README](../README.md)

# Year, make and model picker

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

`getPickerSources("IN")` returns the same as data: the source ids behind a country's lists. To type instead of choosing from lists, use [`searchVehicles`](search.md#driver-search-and-autocomplete).
