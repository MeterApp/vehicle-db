<a href="https://carimage.dev/cars?ref=catalog"><img src="docs/images/hero.webp" width="100%" alt="The world's vehicles. One free database. A Kenworth truck, Royal Enfield motorcycle, Ford Transit, Chevrolet Onix, Range Rover, BMW M3 and Ford F-150 in a row."></a>

# vehicle-db

[![npm](https://img.shields.io/npm/v/@meterapp/vehicle-db)](https://www.npmjs.com/package/@meterapp/vehicle-db)
[![downloads](https://img.shields.io/npm/dm/@meterapp/vehicle-db)](https://www.npmjs.com/package/@meterapp/vehicle-db)
![license](https://img.shields.io/npm/l/@meterapp/vehicle-db)
[![playground](https://img.shields.io/badge/playground-carimage.dev-black)](https://carimage.dev/playground?ref=catalog)

Year, make and model data for cars, vans, trucks, buses and motorcycles around the world. Use it as an npm package, a SQLite or Postgres database, CSV files, or a hosted API. It is free, and the package works offline with no dependencies.

The current snapshot spans **1931–2027** and includes **1,652 makes** and **43,974 models** in **213,782 model years**, from **24 data sources**.

```bash
npm install @meterapp/vehicle-db
```

**[What you can build](#what-you-can-build)** · **[Countries](#coverage-by-country)** · **[Python, SQL, CSV, API, agents](#use-it-from-anything)** · **[Car Image API](#see-the-car-with-car-image-api)** · **[Geocode AI](#map-the-zone-with-geocode-ai)** · **[Docs](#docs)**

## Cars, vans and trucks in one catalog

From a 1995 Porsche 911 to a 2025 Kia EV6. Click a car to see its page.

<p align="center">
<a href="https://carimage.dev/cars/ford/mustang/2024?ref=catalog"><img src="docs/images/cars/2024-ford-mustang.webp" width="130" alt="2024 Ford Mustang"></a>
<a href="https://carimage.dev/cars/mercedes-benz/sprinter/2022?ref=catalog"><img src="docs/images/cars/2022-mercedes-benz-sprinter.webp" width="130" alt="2022 Mercedes-Benz Sprinter"></a>
<a href="https://carimage.dev/cars/fiat/500/2022?ref=catalog"><img src="docs/images/cars/2022-fiat-500.webp" width="130" alt="2022 Fiat 500"></a>
<a href="https://carimage.dev/cars/jeep/wrangler/2022?ref=catalog"><img src="docs/images/cars/2022-jeep-wrangler.webp" width="130" alt="2022 Jeep Wrangler"></a>
<a href="https://carimage.dev/cars/byd/seal/2024?ref=catalog"><img src="docs/images/cars/2024-byd-seal.webp" width="130" alt="2024 BYD Seal"></a>
<a href="https://carimage.dev/cars/porsche/911/1995?ref=catalog"><img src="docs/images/cars/1995-porsche-911.webp" width="130" alt="1995 Porsche 911"></a>
<a href="https://carimage.dev/cars/volkswagen/id-buzz/2024?ref=catalog"><img src="docs/images/cars/2024-volkswagen-id-buzz.webp" width="130" alt="2024 Volkswagen ID. Buzz"></a>
<a href="https://carimage.dev/cars/ford/f-150/2024?ref=catalog"><img src="docs/images/cars/2024-ford-f-150.webp" width="130" alt="2024 Ford F-150"></a>
<a href="https://carimage.dev/cars/toyota/yaris/2022?ref=catalog"><img src="docs/images/cars/2022-toyota-yaris.webp" width="130" alt="2022 Toyota Yaris"></a>
<a href="https://carimage.dev/cars/suzuki/jimny/2021?ref=catalog"><img src="docs/images/cars/2021-suzuki-jimny.webp" width="130" alt="2021 Suzuki Jimny"></a>
<a href="https://carimage.dev/cars/ford/transit/2022?ref=catalog"><img src="docs/images/cars/2022-ford-transit.webp" width="130" alt="2022 Ford Transit"></a>
<a href="https://carimage.dev/cars/bmw/m3/2021?ref=catalog"><img src="docs/images/cars/2021-bmw-m3.webp" width="130" alt="2021 BMW M3"></a>
<a href="https://carimage.dev/cars/renault/clio/2022?ref=catalog"><img src="docs/images/cars/2022-renault-clio.webp" width="130" alt="2022 Renault Clio"></a>
<a href="https://carimage.dev/cars/tesla/cybertruck/2024?ref=catalog"><img src="docs/images/cars/2024-tesla-cybertruck.webp" width="130" alt="2024 Tesla Cybertruck"></a>
<a href="https://carimage.dev/cars/mini/cooper/2022?ref=catalog"><img src="docs/images/cars/2022-mini-cooper.webp" width="130" alt="2022 MINI Cooper"></a>
<a href="https://carimage.dev/cars/toyota/corolla-cross/2022?ref=catalog"><img src="docs/images/cars/2022-toyota-corolla-cross.webp" width="130" alt="2022 Toyota Corolla Cross"></a>
<a href="https://carimage.dev/cars/kia/ev6/2025?ref=catalog"><img src="docs/images/cars/2025-kia-ev6.webp" width="130" alt="2025 Kia EV6"></a>
<a href="https://carimage.dev/cars/mazda/mx-5/2020?ref=catalog"><img src="docs/images/cars/2020-mazda-mx-5.webp" width="130" alt="2020 Mazda MX-5"></a>
<a href="https://carimage.dev/cars/rivian/r1t/2023?ref=catalog"><img src="docs/images/cars/2023-rivian-r1t.webp" width="130" alt="2023 Rivian R1T"></a>
<a href="https://carimage.dev/cars/jaecoo/j7/2025?ref=catalog"><img src="docs/images/cars/2025-jaecoo-j7.webp" width="130" alt="2025 Jaecoo J7"></a>
<a href="https://carimage.dev/cars/toyota/supra/1997?ref=catalog"><img src="docs/images/cars/1997-toyota-supra.webp" width="130" alt="1997 Toyota Supra"></a>
<a href="https://carimage.dev/cars/chevrolet/onix/2023?ref=catalog"><img src="docs/images/cars/2023-chevrolet-onix.webp" width="130" alt="2023 Chevrolet Onix"></a>
<a href="https://carimage.dev/cars/ram/1500/2022?ref=catalog"><img src="docs/images/cars/2022-ram-1500.webp" width="130" alt="2022 Ram 1500"></a>
<a href="https://carimage.dev/cars/honda/civic/2022?ref=catalog"><img src="docs/images/cars/2022-honda-civic.webp" width="130" alt="2022 Honda Civic"></a>
</p>

<p align="center"><a href="https://carimage.dev/cars?ref=catalog"><b>Browse every make and model →</b></a></p>

## What you can build

<table>
<tr>
<td width="50%" valign="top">
<a href="docs/picker.md"><img src="docs/images/picker.webp" width="100%" alt="A year, make and model picker set to Brazil, with the Hyundai HB20 selected and shown"></a>
<h3>A vehicle picker for any country</h3>
Year, make and model dropdowns, with the cars known in your user's country first. Brazil sees the HB20. Germany sees the Clio.<br><br>
<a href="docs/picker.md">Copy the complete picker →</a>
</td>
<td width="50%" valign="top">
<a href="docs/search.md"><img src="docs/images/search.webp" width="100%" alt="Three searches: 2020 toy cam finds the Toyota Camry, 2024 f150 finds the Ford F-150, 2022 honda civc finds the Honda Civic"></a>
<h3>Search that forgives typos</h3>
One box for year, make and model in any order. It handles short forms and misspellings, and puts common vehicles first.<br><br>
<a href="docs/search.md">Add autocomplete →</a>
</td>
</tr>
<tr>
<td width="50%" valign="top">
<a href="docs/markets.md"><img src="docs/images/markets.webp" width="100%" alt="A grid showing whether the Mustang, Corolla Cross, Jimny and HB20 are listed, absent or unknown in the US, GB, NL, MY, BR and AU"></a>
<h3>Market checks</h3>
Was this model on the road in this country? You get <code>listed</code>, <code>absent</code> or <code>unknown</code>, with the source behind the answer.<br><br>
<a href="docs/markets.md">Check a market →</a>
</td>
<td width="50%" valign="top">
<a href="docs/identity.md"><img src="docs/images/identity.webp" width="100%" alt="The BMW 4 Series Coupe, Gran Coupe and Convertible as three records, and the Opel Corsa and Vauxhall Corsa as one shape"></a>
<h3>Exact vehicle matching</h3>
Turn a messy listing title into one vehicle, or a clear "not sure". It tells a coupe from a convertible and never guesses.<br><br>
<a href="docs/identity.md">Match vehicles →</a>
</td>
</tr>
</table>

You can also validate forms, clean up inventory feeds, join spreadsheets on one vehicle ID, or give an AI agent a real list of cars to choose from.

## Coverage by country

<img src="docs/images/map.webp" width="100%" alt="World map of coverage. National registers or government lists: United States, United Kingdom, Netherlands, Brazil, Australia, New Zealand and Malaysia. An EU-wide register covers the European Union, Iceland and Norway. Reviewed models cover more countries, and every other country gets the worldwide list.">

Pass any country code and you get a usable list. More than 60 countries and territories have local evidence, and the rest get the full worldwide catalog.

| Where | What the data rests on | Years |
|---|---|---|
| 🇺🇸 United States | NHTSA and FuelEconomy.gov | 1990–2027 |
| 🇬🇧 United Kingdom | DfT and DVLA register | 1990–2025 |
| 🇪🇺 European Union, 🇮🇸 Iceland, 🇳🇴 Norway | EU-wide register of new cars and vans, plus the full Dutch register | 1990–2026 |
| 🇧🇷 Brazil | SENATRAN national register | 1990–2026 |
| 🇦🇺 Australia | Green Vehicle Guide | 1997–2026 |
| 🇳🇿 New Zealand | NZTA register, Asian-origin vehicles only | 1990–2026 |
| 🇲🇾 Malaysia | JPJ registrations | 2015–2026 |
| 🇯🇵 🇮🇳 🇨🇳 🇰🇷 🇲🇽 🇨🇦 🇿🇦 🇹🇷 and more | Models reviewed from maker catalogs and other sources; partial | Varies |
| 🌍 Everywhere else | The worldwide list | 1931–2027 |

Most sources start in 1990. Older vehicles are added one at a time, each with its evidence. No catalog has every car, so keep a free-text field in your form. See [every source and its license](docs/data-sources.md).

## Use it from anything

You don't need Node.js. Every [release](https://github.com/MeterApp/vehicle-db/releases/latest) has the same catalog as database and CSV files.

| You use | Get |
|---|---|
| JavaScript or TypeScript | `npm install @meterapp/vehicle-db` |
| Python, Ruby, Go, PHP, Swift, Kotlin | [SQLite file](https://github.com/MeterApp/vehicle-db/releases/latest/download/vehicle-db.sqlite.gz) |
| Postgres or Supabase | [Postgres script](https://github.com/MeterApp/vehicle-db/releases/latest/download/vehicle-db.postgres.sql.gz) |
| Excel, Sheets, pandas, DuckDB, BigQuery | [CSV files](https://github.com/MeterApp/vehicle-db/releases/latest/download/vehicle-db.csv.tar.gz) |
| Any language, nothing to host | [HTTP API](#http-no-key), no key |
| Claude, ChatGPT, Cursor and other agents | [MCP server](#ai-agents), no account |

### JavaScript and TypeScript

```js
import { searchVehicles } from "@meterapp/vehicle-db/search";
import { getPickerModels } from "@meterapp/vehicle-db/picker";
import { resolveVehicle } from "@meterapp/vehicle-db/resolve";

const [camry] = searchVehicles("2020 toy cam");
camry.modelName; // "Camry"

getPickerModels({ year: 2021, makeId: 498, country: "BR" });
// Hyundai in Brazil: Creta, HB20, HB20S, HB20X...

const match = resolveVehicle("2024 BMW 4 Series Gran Coupé", { market: "US", depth: "visual" });
match.status; // "MATCHED"
```

Node.js 18 or newer, with `import` or `require`. Types are included. The data is about 11 MB, so keep it on your server.

**Next.js:** from 2.301.0 the package reads its data from files beside its code, so keep it out of the bundle. Without this, the build passes and every lookup fails with `Missing compiled runtime asset`:

```js
// next.config.js
module.exports = {
  serverExternalPackages: ["@meterapp/vehicle-db"],
  outputFileTracingIncludes: {
    "/**/*": ["./node_modules/@meterapp/vehicle-db/dist/data/**/*"],
  },
};
```

With another bundler, mark `@meterapp/vehicle-db` as external and deploy it in `node_modules`.

### Python

```python
import gzip, shutil, sqlite3, urllib.request

url = "https://github.com/MeterApp/vehicle-db/releases/latest/download/vehicle-db.sqlite.gz"
with gzip.open(urllib.request.urlopen(url)) as src, open("vehicle-db.sqlite", "wb") as dst:
    shutil.copyfileobj(src, dst)

db = sqlite3.connect("vehicle-db.sqlite")
db.execute("""
    SELECT model_name, first_year, last_year FROM models
    WHERE make_name = 'FORD' ORDER BY year_count DESC LIMIT 10
""").fetchall()
```

### Postgres

```bash
curl -L https://github.com/MeterApp/vehicle-db/releases/latest/download/vehicle-db.postgres.sql.gz \
  | gunzip | psql "$DATABASE_URL"
```

The tables, keys and a full-text search example are in [SQL and CSV](docs/sql.md).

### HTTP, no key

The Car Image API serves this catalog as JSON:

```bash
curl "https://carimage.dev/api/v1/vehicles?q=hb20"
```

### AI agents

Let an agent look up real vehicles and preview them:

```bash
claude mcp add --transport http car-image-catalog https://carimage.dev/api/mcp/catalog
```

Other MCP clients can use the same URL.

## See the car with Car Image API

<a href="https://carimage.dev?ref=catalog"><img src="docs/images/api.webp" width="100%" alt="One Ford Bronco from nine angles and in four colors, made with the Car Image API"></a>

Every vehicle on this page was made with the **[Car Image API](https://carimage.dev?ref=catalog)**, from the team behind this database. Send a year, make and model from vehicle-db and get a transparent image, in any paint color, up to 2560 px.

```bash
curl -H "Authorization: Bearer $CAR_IMAGE_API_KEY" \
  "https://carimage.dev/api/v1/images/car?make=ford&model=bronco&year=2024&view=front-3-4&color=e8590c" \
  -o bronco.png
```

Use it for pickers, marketplaces, rental fleets, insurance quotes, and wrap or tint previews. It can also [decode a VIN](https://carimage.dev/docs/vin?ref=catalog) for free.

**[Get 30 free images](https://carimage.dev/dashboard?ref=catalog)** (no card) · [Playground](https://carimage.dev/playground?ref=catalog) · [Docs](https://carimage.dev/docs?ref=catalog) · [Pricing](https://carimage.dev/pricing?ref=catalog) · [Buy one image without an account](https://carimage.dev/docs/mpp?ref=catalog)

## Map the zone with Geocode AI

<a href="https://geocodeai.dev/?ref=catalog"><img src="docs/images/geocode.webp" width="100%" alt="A map of the nine Bay Area counties except San Jose, with three cars inside the zone and one outside"></a>

**[Geocode AI](https://geocodeai.dev/?ref=catalog)**, from the same team, gives you the boundary of any country, state, county, city or postcode. You can also describe a zone in plain words and get one polygon back. Then check which vehicles are inside it.

```bash
curl "https://geocodeai.dev/v1/boundaries/search?q=Alameda%20County"
```

Use it for delivery zones, dealer territories, fleet geofences and fare areas. It works over REST, MCP and a CLI.

**[Start free](https://geocodeai.dev/dashboard?ref=catalog)** (100 units a month, no card) · [Docs](https://geocodeai.dev/docs?ref=catalog) · [Fleet guide](https://geocodeai.dev/use-cases/logistics?ref=catalog)

## Why you can rely on it

- **Every record has a source.** Data comes from government registers and maker catalogs, never from guesses.
- **IDs stay the same.** Updates only add, so the year, make and model you stored keep working.
- **It works offline.** The package makes no network requests.
- **It covers more than cars.** Motorcycles, trucks, buses, MPVs and auto rickshaws are included.

## The numbers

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

Makes and models are counted by distinct name, ignoring case, accents and punctuation. The package holds more records (1,664 makes from `getMakes()`) because sources spell some names differently.

## Docs

| Guide | What it covers |
|---|---|
| [Picker](docs/picker.md) | A complete year, make and model form, and how good each country's list is |
| [Search](docs/search.md) | Autocomplete, ranking and typos |
| [Identity](docs/identity.md) | Exact matching, generations, facelifts, twins and appearance packages |
| [Markets](docs/markets.md) | Where a vehicle was on the road |
| [API](docs/api.md) | Every function in the main package |
| [SQL and CSV](docs/sql.md) | Tables, keys and example queries |
| [Data sources](docs/data-sources.md) | Coverage, licenses and attribution |
| [Refreshing](docs/refreshing.md) | Rebuilding the data from its sources |
| [Wheels and calipers](packages/options/README.md) | The separate `@meterapp/vehicle-options` package |

## Add a missing vehicle

Know a car that isn't here? [Open an issue](https://github.com/MeterApp/vehicle-db/issues) or send a pull request with a link that proves it. [CONTRIBUTING.md](CONTRIBUTING.md) shows how.

## License

- **Code:** [ISC](LICENSE).
- **Data:** each source keeps its own terms, and our compilation is [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). If you share the data, add the credits listed in [DATA-LICENSE.md](DATA-LICENSE.md).
- **Images:** the pictures in `docs/images/` are not covered by these licenses. Get your own from the [Car Image API](https://carimage.dev?ref=catalog).

Make and model names are trademarks of their owners and are used only to identify vehicles. Zone boundaries © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
