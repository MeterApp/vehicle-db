# Contributing to @meterapp/vehicle-db

This catalog powers the [Car Image API](https://carimage.dev?ref=catalog) and any
app that needs an offline make/model/year list. The image API consumes this catalog, but catalog presence, resolved visual identity, and asset availability are separate. A new record never implicitly authorizes a parent image.

## Adding a vehicle that is missing

1. **Check it is really missing.** Search the current snapshot:

   ```bash
   pnpm install --frozen-lockfile --prefer-offline
   node -e "console.log(require('./dist/search.js').searchVehicles('2024 rivian r1s'))"
   ```

   Or, for the years carried, the holes and near spellings of one model:
   `pnpm run vehicle check --make Chrysler --model "PT Cruiser Convertible"`.

   (Run `pnpm run build` first if `dist/` does not exist.) Spelling variants such
   as `f150` / `F-150` are already handled by search; do not add duplicates for
   punctuation or case.

2. **Prefer an official source.** New records must be traceable to a public
   dataset or manufacturer catalog. The bundled sources live in
   `data/sources/*.json` and are described in
   [docs/data-sources.md](docs/data-sources.md). If your vehicle is in a source we already import, refresh that source
   (`pnpm run refresh:<source>`) instead of hand-editing. A refresh only adds:
   entries the previous snapshot published and the source no longer reports
   are kept, because applications store the year/make/model they were given.
   Pass `--prune` only to remove a source error, and say so in the pull
   request. Brazilian models come from the SENATRAN register through the
   reviewed table in `scripts/senatran-br-models.ts`: to add one, add its
   RENAVAM make/model prefix there (`pnpm run refresh:senatran-br` logs the
   largest unmapped families) and refresh.

To refresh the current and next model year from every bulk source at once, run `pnpm run refresh:current`. Add a model's whole dated run of years, not one year: `pnpm run years show --make <make> --model <model> --live` lists what is missing, and CI refuses a hand-added year that leaves a hole ([AGENTS.md](AGENTS.md), "Whole model runs").

UK body derivatives (estates such as `3 SERIES TOURING`) come from the DVLA model descriptions in the UK DfT VEH0124 files through the reviewed mappings in `data/evidence/uk-dft-body-derivatives.json`; `pnpm run refresh:uk-dft` writes the observed years and vehicle counts to `data/evidence/uk-dft-body-derivatives-observed.json`. Map a body word only after checking it is the manufacturer's UK body designation for that generic model, not a trim (Ford ST, Mazda TS). A year without the word is not evidence the body was absent.

Netherlands body derivatives (`M3 COUPE`, `M3 CABRIO`) come from the RDW body (`inrichting`) of a commercial name through the reviewed mappings in `data/evidence/rdw-nl-body-derivatives.json`; `pnpm run refresh:rdw-nl --derivatives-only` adds only those rows to the snapshot and writes the observed years and vehicle counts to `data/evidence/rdw-nl-body-derivatives-observed.json`. Years are years of first admission in the Netherlands (registration years), recorded as observed. Map a body only when the model name is the manufacturer's own designation for that body of the nameplate, bound the mapping's `years` to the generations that carry that designation (RDW also records some earlier bodies as `coupe`), and leave out commercial names that are their own catalog models (`M3 GT COUPE`, `M3 CSL`). A year without enough registrations is not evidence the body was absent. `doors` narrows a mapping to cars with that many side doors (`aantal_deuren`, tailgate not counted), and `inrichting` may list every body the register files the car under: `GOLF 3-DOOR` is the Golf hatchback with two side doors. `length` (centimetres, `lengte`) does the same for a body the register files with a longer one: the Fiat Tipo hatchback and estate are both an `MPV`. `wheelbase` (`wielbasis`) tells a short body from the long one: the two-door Wrangler beside the Unlimited. `approval` reads the maker's type-approval code where the register files several bodies as one: the Golf Variant is type `1KM`, or a variant code starting `SE`. Name such a row `<nameplate> 3-DOOR` unless the maker has a name of its own for it (`C4 COUPE`, `IBIZA SC`), cite a page that names the three-door for each generation, and end the years where the body left sale, not at the last straggler. `van` maps a delivery van (`Bedrijfsauto`, `gesloten opbouw`) by the seats and size the register records, because its commercial names spell out engine and payload: two or three seats is `TRAFIC VAN`, four to seven `TRAFIC CREW VAN`, and the long wheelbase or length `TRAFIC VAN L2`. Use the maker's own name where there is one (`DOBLO CARGO`, `CADDY CARGO`, `VITO MIXTO`, `PROACE VAN LONG`) and leave electric twins out of the pattern. Dutch pickups cannot be split by cab this way: many are registered with two seats whatever the cab.

For observations about what a register calls a model, see `data/evidence/vpic-model-labels.json` and `data/evidence/uk-model-families.json`.
Review exact vPIC make and model wording against `data/sources/nhtsa.json`. The build binds each designation to the model years and types carrying that source.
For UK families, review the model code patterns in `scripts/uk-model-families.ts` against VEH0124. Count distinct model codes within one make, GenModel, year and vehicle type. A trim or paint variation alone is insufficient.
The regular UK download writes the observations, or use `pnpm run refresh:uk-dft --families-only` to regenerate just that evidence from the published files.
Run `pnpm run build:data` to regenerate the labels in `data/runtime/`. Keep consumer decisions out of this dataset.

Search popularity comes from register volume. The UK DfT, RDW, EEA, SENATRAN and Malaysia JPJ importers write the vehicles they count per make, model and vehicle type to `data/evidence/register-volume/<source>.json` on every refresh (`--volume-only` rewrites that file without touching the snapshot), and `pnpm run build:data` turns them into the 0–15 `popularity` bucket in `data/compact.json` (`scripts/register-volume.ts`). Never hand-edit a count or a bucket; a source without counts (vPIC, FuelEconomy.gov, manufacturer catalogs) contributes none, and no count from a consumer's usage belongs here.

U.S. historical estate and convertible bodies (`CTS Wagon`, `9-5 SportCombi`, `230i Convertible`) come from exact FuelEconomy.gov model names through `data/evidence/fueleconomy-us-body-derivatives.json`. `pnpm run refresh:fueleconomy-us --derivatives-only --input vehicles.csv` merges only those mappings and records observed years and EPA record IDs in `data/evidence/fueleconomy-us-body-derivatives-observed.json`. Map an EPA name only when it carries the manufacturer's estate designation for that nameplate, or the `Convertible` body designation; names that also cover another body (Subaru `Impreza Wagon`, which later labels the 5-door hatchback) stay unmapped. Convertible entries are one-to-one with `bodyStyle: "Convertible"` (`230i Convertible`, `AMG C63 S Convertible`): each exact EPA convertible name is published under that same name, so drivetrain and performance suffixes stay distinct and no convertible year falls back to the coupe or sedan.

U.S. body families (`GLE Coupe`, `C-Class Cabriolet`, `4 Series Gran Coupe`, `M4 Convertible`, `Niro EV`) are the `families` list in the same file: one catalog model per body of a nameplate, named as the maker names the body in the United States, published in every model year in which one of its reviewed exact EPA names appears and in no other. Add an EPA name to a family only when the name itself carries the body designation and the body differs from the nameplate's base body; never add a year, a door count or a generation EPA does not name (the feed has no `MX-5 RF`, no Bronco door count and no `Titan XD`). A family whose model name an earlier release already published from another source carries that `modelId`. The exact EPA names stay published beside the family, and the same `--derivatives-only` refresh merges both lists.

Changan, SGMW and Bajaj regional facts now refresh through `pnpm run refresh:manufacturer-catalogs`. Review newly discovered exact names in `data/evidence/manufacturer-catalog-mappings.json`, rather than adding their current models one at a time to the generic reviewed file. Keep the complete original names and per-market evidence; never infer model years from guide upload dates. Old reviewed source filters remain published for compatibility.

Indian TVS, Hero, commercial, passenger and other two-wheeler sales catalogs refresh through `pnpm run refresh:india`. Reviewed product links and headings live in `data/evidence/indian-catalog-mappings.json`; a missing or changed name fails the refresh rather than selecting a similar product. Use `--batch tvs|hero|commercial|passenger|two-wheelers` for a focused refresh, or `--offline --date YYYY-MM-DD --cache-dir DIR` with the original dated HTML captures. Raw HTML stays in ignored `.cache/`; public evidence retains factual names, URLs and hashes. These sources establish calendar-year catalog presence only. Owner-manual dates and archived brochures are discovery evidence, and cannot establish current sales or historical year ranges.

Broad historical Indian portfolios refresh with `pnpm run refresh:india-history`, using `data/evidence/indian-history-mappings.json`. They merge into the same India snapshots and retain published records. PDF extraction requires Python with `pypdf` installed; choose its executable with `--python PATH` or `INDIA_HISTORY_PYTHON`. Neither Python nor network access is a runtime dependency. For a reproducible refresh, retain the original PDF/HTML files in ignored `.cache/indian-history` and pass `--offline --date YYYY-MM-DD`. Review the dated portfolio page and exact names before adding mappings. Monthly sales reports use positive individual domestic sales, excluding production-only, export-only and combined-model rows. Fiscal-year periods never become assumed calendar-year ranges. See [the historical source review](docs/indian-historical-catalogs.md) for accepted sources and unresolved labels.

3. **Add a small curated source when no dataset exists.** Follow
   `data/sources/atul-auto.json`: give the source an `sourceId`, `sourceName`,
   `sourceUrl`, `license`, `region`, `retrievedAt`, and a list of
   `{ year, make, model, vehicleTypeId }` records. Factual product names only;
   no marketing text or colors. Visually meaningful trims and body derivatives need explicit identity and year/market evidence; specification badges alone do not justify a new vehicle.

   Every new `sourceId` also gets a row in [DATA-LICENSE.md](DATA-LICENSE.md) with its terms
   and the attribution line its license asks for; a test fails until it has one. Use only
   sources whose terms allow redistribution, or factual names from a manufacturer's public
   catalog.

   For a manufacturer record, `pnpm run vehicle add` writes the run of years, its evidence and the substitutions it
   must never resolve to into `data/evidence/reviewed/<make-slug>.json`:

   ```bash
   pnpm run vehicle add --make Chrysler --model "PT Cruiser Convertible" --years 2005-2008 --type 2 --market US \
     --url https://www.fueleconomy.gov/... --note "EPA model year listing" --forbid "PT Cruiser"
   ```

4. **Rebuild and test.**

   ```bash
   pnpm run build:data   # compiles data/runtime/* (catalog.bin, identity/markets/labels.json) and data/compact.json
   pnpm test
   pnpm run typecheck
   pnpm run build
   ```

   CI verifies that `pnpm run build:data` is byte-for-byte deterministic and keeps generated
   runtime artifacts out of git (`data/runtime/` and `data/compact.json` are gitignored).

   Compare the rebuilt catalog with the previous release before publishing:
   preserve existing make/model IDs, including the first result for consumers
   that select by year/make/model without a vehicle-type filter. Source overlap
   can otherwise replace an existing ID. `data/model-id-compatibility.json`
   stores reviewed `[year, makeId, normalizedModelName, vehicleTypeId, modelId]`
   pins from the published catalog; the builder checks missing tuples and ID
   collisions. Add a pin only with prior-release identity evidence.

5. **Open a pull request** against `main` with: the source you used, the
   number of makes/models added, and the license. Bump `version` in
   `package.json` (minor for new data). Merging to `main` publishes the new
   version to npm automatically through trusted publishing.
   In the same pull request run `pnpm run readme:sync` and `pnpm run changelog`, which
   write the README's figures and that version's section of `CHANGELOG.md`. A pull request
   that leaves the version alone touches neither: the `Release train` workflow, started by
   hand, opens one release pull request for everything merged since the last version. If the change answers a request on a
   consumer's board, end a commit message with `Request-Ref: <opaque id>`
   (see [AGENTS.md](AGENTS.md)); the publish workflow attaches a
   machine-readable `release.json` to the GitHub release.

## Reporting a wrong or duplicate vehicle

Open an issue with the `makeId`/`modelId`, the source it came from
(`sourceIds` on the model), and the correction with a link to evidence.

## Code changes

A pull request from a `request/*` branch is opened by the missing-vehicle
automation and merges itself when CI passes. The `Request PR scope` check
(`scripts/check-request-pr-scope.ts`) therefore holds it to a data release:
`data/`, `scripts/fixtures/`, `README.md`, `CHANGELOG.md` and the
`version` in `package.json`. Change code, workflows or dependencies on a branch with another
name, where a person reads the diff.


- Zero runtime dependencies and no network access at runtime are hard rules.
- Keep the public API (`getMakes`, `getModels`, `getAvailableYears`,
  `getDataSources`, `getVehicleTypes`, `searchVehicles`) backward compatible.
- Add tests in `src/*.test.ts` or `scripts/*.test.ts` for behavior changes.

## Downstream

- [Car Image API](https://carimage.dev?ref=catalog) — studio renders for every
  catalog vehicle (`GET /api/v1/images/car?make=…&model=…&year=…`). After a new
  `@meterapp/vehicle-db` release, the API bumps the dependency and the new
  vehicles become renderable immediately.

## Identity enrichment

Curate `data/identity/makes/<make-slug>.json` (and `data/identity/_meta.json` for cross-make rules),
then run `pnpm run build:identities`.
Generations are first-class; derivatives belong to a generation, and facelifts
use separate visual identities. Uncertain observations remain evidence instead
of being assigned a guessed generation. Aliases target identities and never
establish visual equivalence. Every relationship needs source evidence and an
appropriate market/year scope. Add negative resolution fixtures for unsafe
parent, body, generation, and performance substitutions.

Run `pnpm run check:compatibility -- <prior-release-ref>` and `pnpm run replay`
before release. Preserve the first selection without a vehicle-type filter as
well as all typed selections. Raw evidence belongs in `data/evidence/`, not
`data/sources/` or the runtime bundle. Customer replay files stay private.

### Shared dependency cache

Use pnpm 12.14.0 (the `packageManager` pin), then run `pnpm deps:install`. It installs the committed lockfile and prefers cached packages while fetching anything missing. Dependency updates remain explicit.

The pnpm global virtual store is enabled here after tests and builds passed. Equivalent dependency graphs share installed packages across projects and worktrees. It is experimental; to opt out set `virtualStoreType: project` in `pnpm-workspace.yaml` and reinstall.

Keep the shared download store warm; prune only occasionally, and retire completed worktrees through their owning tool after preserving changes.
