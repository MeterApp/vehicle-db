# Data license

`packages/options` has its own terms: [packages/options/DATA-LICENSE.md](packages/options/DATA-LICENSE.md). This page is
about `@meterapp/vehicle-db`.

The code in this repository (`src/`, `scripts/` and the compiled JavaScript and type declarations in `dist/`, except the data they embed) is under the ISC license (see [LICENSE](LICENSE)). The vehicle data is not:
it has two layers, each with its own terms.

## What counts as data

- `data/`: source snapshots (`data/sources/`), evidence (`data/evidence/`), the identity graph
  (`data/identity/`), the compact catalog and compatibility pins;
- the same data compiled into `src/data.ts`, `src/identity-data.ts`, `src/market-data.ts` and the
  published `dist/` files, and everything the package's functions return from it (makes, models,
  years, identities, aliases, markets, source metadata).

## 1. Upstream records: the source's own terms

Each catalog row comes from one or more of the sources below; `sourceIds` on every model and
`getDataSources()` say which. A row stays under the terms of its source. Manufacturer catalogs
contribute factual product names, years and markets only, never copied text or images.

| Source (`sourceId`) | Terms | Attribution to give |
|---|---|---|
| NHTSA vPIC (`nhtsa-vpic`) | U.S. government public data (not subject to U.S. copyright) | Source: U.S. National Highway Traffic Safety Administration, Vehicle Product Information Catalog |
| FuelEconomy.gov (`fueleconomy-us`, `fueleconomy-maserati-us`) | U.S. government public data (not subject to U.S. copyright) | Source: U.S. Department of Energy and U.S. Environmental Protection Agency, FuelEconomy.gov |
| UK DfT/DVLA vehicle licensing statistics (`uk-dft-vehicle-licensing`) | [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/) | Contains public sector information licensed under the Open Government Licence v3.0. Source: Department for Transport and Driver and Vehicle Licensing Agency |
| NZTA Motor Vehicle Register (`nzta-asia-pacific-mvr`) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Source: New Zealand Transport Agency Waka Kotahi, licensed under CC BY 4.0; filtered to Asian-origin vehicles and normalized |
| Malaysia JPJ registration transactions (`malaysia-jpj-registrations`) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Source: Road Transport Department Malaysia (JPJ) via data.gov.my, licensed under CC BY 4.0; aggregated and normalized |
| EEA CO2 monitoring of new cars and vans (`eea-co2-monitoring`) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Source: European Environment Agency, Monitoring of CO2 emissions from passenger cars and vans (Regulation (EU) 2019/631), licensed under CC BY 4.0; filtered and normalized |
| Australian Green Vehicle Guide (`au-gvg`) | © Commonwealth of Australia, under its [copyright terms](https://www.infrastructure.gov.au/copyright); factual make, model and year names only | Source: Australian Government, Green Vehicle Guide |
| Netherlands RDW vehicle register (`rdw-nl-vehicle-register`) | [Public domain (RDW Open Data)](https://opendata.rdw.nl/) | Source: Open Data RDW (Dienst Wegverkeer) |
| Brazil SENATRAN RENAVAM (`senatran-br-renavam`) | [Public domain (dados.transportes.gov.br)](https://dados.transportes.gov.br/dataset/registro-nacional-de-veiculos-automotores-renavam) | Source: SENATRAN, Ministério dos Transportes, Registro Nacional de Veículos Automotores |
| Manufacturer catalogs (`atul-auto-catalog`, `bajaj-manufacturer-catalog`, `changan-manufacturer-catalog`, `changan-manufacturer-model-years`, `sgmw-manufacturer-catalog`, `sgmw-manufacturer-model-years`, `hyundai-brazil-catalog`, `india-commercial-sales-catalog`, `india-hero-sales-catalog`, `india-passenger-sales-catalog`, `india-tvs-sales-catalog`, `india-two-wheelers-sales-catalog`, `manufacturer-reviewed`, `manufacturer-reviewed-catalog`) | Factual product names, years and markets taken from the manufacturers' public catalogs; each manufacturer keeps its rights in its own material and trademarks | Source: the manufacturer named by the row's make; per-record URLs are in `data/evidence/`. The Canadian Acura 1.6EL, 1.7EL and CSX years in `manufacturer-reviewed` come from Natural Resources Canada: contains information licensed under the [Open Government Licence - Canada](https://open.canada.ca/en/open-government-licence-canada) |

Make and model names are trademarks of their owners. Their use here identifies the vehicles and
implies no endorsement.

## 2. This project's compilation: CC BY 4.0

The selection, normalization and arrangement of the records, and the material this project writes
itself (the identity graph, aliases and make aliases, market lines and offers, visual compatibility
rules, reviewed mappings, evidence notes, model IDs and compatibility pins), are licensed under
[Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/)
by MeterApp and contributors.

CC BY 4.0 grants no rights in the upstream records beyond what their own terms give (section 1);
where those terms are more permissive (public domain, U.S. government data), they apply to those
records.

## How to attribute

If you redistribute the data or a substantial part of it (for example in your own dataset, export or
API), include:

> Vehicle data from @meterapp/vehicle-db (https://github.com/MeterApp/vehicle-db), © MeterApp and
> contributors, CC BY 4.0, which includes data from the sources listed in its DATA-LICENSE.md, each
> under its own terms.

and keep the attribution lines from section 1 for the sources you use; a link to this file meets
that where your medium allows a link. Indicate if you changed the data.

Using the package inside an application (a vehicle picker, autocomplete or validation, where users
see individual makes and models rather than the dataset) does not redistribute the dataset, and
MeterApp asks for no on-screen notice for it; keep this file and LICENSE with the package, as npm
does.
