[← README](../README.md)

# Refreshing and rebuilding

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
