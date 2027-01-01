# AGENTS.md

For agents and people who add data to `@meterapp/vehicle-db`. The full rules are in
[CONTRIBUTING.md](CONTRIBUTING.md); this page is the short version and the boundary.

## What belongs here

This package holds **public facts with public evidence**:

- what vehicles exist (year, make, model, vehicle type: `data/sources/*.json` + `data/evidence/reviewed/*.json` → compiled `data/runtime/catalog.bin` and `data/compact.json`);
- what they are called in which market (aliases and make aliases, with market and year scope);
- which catalog rows are the same shape: generations, facelifts, bodies, market scopes and twins
  (the identity graph in `data/identity/_meta.json` + `data/identity/makes/*.json`);
- which factory wheels, brake calipers and wheel fitment a maker offers on those rows, in a package of its own:
  `@meterapp/vehicle-options` in `packages/options` ([docs/vehicle-options.md](docs/vehicle-options.md)). It never enters
  the core package.

Everything else belongs to the consumer and never enters this repository:

- everything about a **picture**: instructions to an image model, reference photos, verification or
  review state of an image, repairs;
- everything about a **customer**: requests, lists, names, emails, companies.

The one exception is `docs/images/`, the pictures the README shows. They stay out of the npm package.

## Non-goals

Do not add these to the core package, even in good faith (wheels and calipers go to `packages/options`; the rest goes
nowhere):

- towed trailers and caravans (travel trailers, fifth wheels); a motorhome is a vehicle and belongs here;
- a trim catalog (an option names the maker's trims as free text);
- an option or wheel catalog;
- factory colours;
- steering side as a catalog dimension;
- prompts or marketing text;
- photos;
- verification state;
- customer data.

A trim name may exist only as a `specification` identity that names a `visual` identity. A trim that
changes the body is a catalog model with its own row, added with evidence, as estates and cabs
already are.

## Evidence

Every record must be traceable to a public dataset or a manufacturer source; see
[CONTRIBUTING.md](CONTRIBUTING.md) for the rules per source. In short:

- Prefer refreshing a source that is already imported (`pnpm run refresh:<source>`) to hand-editing.
- Source snapshots live in `data/sources/` and carry `sourceId`, `sourceUrl`, `license`, `region`
  and `retrievedAt`.
- Per-record and raw evidence (URLs, notes, market and year basis, reviewed mappings) lives in
  `data/evidence/`, outside the npm bundle. Reviewed manufacturer records live per make in
  `data/evidence/reviewed/<make-slug>.json` (validated with `pnpm run refresh:reviewed` and compiled
  directly by `pnpm run build:data`).
- Every identity, alias and catalog link in `data/identity/makes/<make-slug>.json` (and `_meta.json`
  for cross-make rules) names `evidenceIds`; each evidence record has an `https` URL, a `sourceId`,
  a `retrievedAt` date and a note.
- A market-specific shape under a name other markets share is a `generation`/`visual` identity scoped by
  `markets`, `years` and `yearBasis` and linked to the rows it describes. Leave `names` empty on it and on
  its line: a name on an identity captures that name for every market.
- An `allow` in `visualCompatibility` (one shape under two names) needs the manufacturer's own material
  showing the two as one car, a visible difference limited to the emblem and lettering, a `rationale` that
  says so, a scope, and one rule per direction. Anything that differs in a panel, lamp, grille or bumper is
  a `deny` or no rule.
- An appearance package (F SPORT, M Sport, N Line) is a `specification` identity with `specification.trim`, a
  `visual` identity under it whose `exteriorDifferences` list only the parts the manufacturer's configurator, model
  page, press kit or brochure (or a dated archive of one) shows differ from the base car, and `offered-on` catalog
  links to the rows it is offered on. A performance model with its own bodywork (IS F, M3) is a catalog model.
- Say which year a source means (model year, catalog year, registration year…). Never infer a year,
  a generation or a market the source does not state.
- Factual product names only: no copied text, no images.

## Market line linkage

Which catalog names are one model line (so that `BMW 320i` is listed in GB through the UK's `3 SERIES`) is reviewed
data, one file per make in `data/evidence/market-lines/`, and reviewed offers for markets without a register are in
`data/evidence/market-offers.json`. A run reviews one make and ends in one small pull request: follow
[docs/market-lines.md](docs/market-lines.md) (`pnpm run market-lines queue | show | propose | adopt | check | measure`).

## Whole model runs, not single years

Add every year a source dates for a model in one change. `pnpm run years show --make Ford --model Bronco --live`
prints the years the catalog carries, its holes, and the years vPIC lists (`add` is what is missing). CI runs
`pnpm run years check`: a row added by hand that leaves up to three missing years beside it fails. If the model was
really not sold in such a year, list it with its source in `data/evidence/reviewed-year-gaps.json`.

`pnpm run refresh:current` reads the current and next model year from every bulk source at once (NHTSA,
FuelEconomy.gov, RDW, NZTA); `--max-age-days 7` skips the ones read this week, `--check` only prints their age. Then
`pnpm run refresh:settle <prior-release-ref>` pins every published ID the new rows would move, and must end with
`"compatible": true`. A
register's misspelling goes into `data/evidence/register-name-exclusions.json` before its first release.

## Authoring commands

`pnpm run vehicle check --make <make> --model <model>` prints the years carried, the holes and near spellings.
`pnpm run vehicle add ...` writes a reviewed run with its evidence ([CONTRIBUTING.md](CONTRIBUTING.md)).
`pnpm run vehicle query "<SQL>"` queries the built catalog as SQLite; prefer it to a throwaway script.

## Shipping a batch

1. Add the data with its evidence (per-make files under `data/evidence/reviewed/` and
   `data/identity/makes/`), then rebuild: `pnpm run build:data`.
2. Add replay cases to `scripts/fixtures/replay/<make-slug>.json` (or `forbidSubstitutions` directly
   on the entry in `data/evidence/reviewed/<make-slug>.json`): the query that must now resolve
   (`expectedStatus`) and the substitution that must not happen (`forbiddenModelNames`, for example
   the parent model, another body or another generation). Customer replay files stay private.
   An allow or deny rule gets a case in `scripts/fixtures/visual-compatibility-replay.json` (the pair, a
   context and the expected `allow`, `deny` or `unknown`); `pnpm run replay` and the tests fail when a
   bundled rule has none.
3. Run what CI runs (`.github/workflows/ci.yml`); all of it must pass:

   ```bash
   pnpm install --frozen-lockfile --prefer-offline
   pnpm run build:data
   pnpm run check:compatibility <prior-release-ref>   # for example v2.300.0
   pnpm run years check <prior-release-ref>
   pnpm run replay
   pnpm test
   pnpm run typecheck
   pnpm run build
   node scripts/check-package-api.mjs
   pnpm audit --prod
   ```

4. **A refresh only adds.** Rows a previous release published stay, because applications store the
   year, make and model they were given. `check:compatibility` fails on a removed row, a changed
   model ID, a changed make or a changed first selection. `data/model-id-compatibility.json` pins
   published `[year, makeId, normalizedModelName, vehicleTypeId, modelId]` tuples; add a pin only
   with prior-release evidence.
5. **A version bump on `main` publishes.** `.github/workflows/publish.yml` publishes to npm whenever
   the `version` in `package.json` is not on npm yet, and skips otherwise. Bump it (minor for new
   data) only in a pull request that should ship; leave it alone in every other one.
6. In the pull request that bumps the version, run `pnpm run readme:sync` and `pnpm run changelog` and commit
   `README.md` and `CHANGELOG.md`. In every other pull request leave both alone: the `Release train` workflow
   (started by hand) bumps the version and writes them once for everything merged since the last release.
7. Open the pull request with the Why / Change / Checks / Measure template
   (`.github/pull_request_template.md`).

## Request trailer

If a change answers a request on a consumer's request board, end a commit message with one line per
request:

```
Request-Ref: <opaque id>
```

- The id is opaque (letters, digits and `. _ : # -`, at most 64 characters). Never a customer name,
  an email address or a company; anything else on the line is ignored.
- Put it in a **commit message on the branch**. This repository squash-merges with the branch's
  commit messages as the squash message, so a trailer written only in the pull request description
  does not reach `main`.

## Release diff

`pnpm run release:diff` compares the catalog and the identity graph between two git refs (by default
the newest release tag below the current version, and `HEAD`) and writes `release.json`:

- `version`, `previousVersion`, `generatedAt`, `counts`;
- `catalog.added`, `catalog.removed` (expected empty), `catalog.modelIdsChanged` (expected empty);
- `identities.added` / `changed` / `removed` (id and kind);
- `catalogLinks`, `aliases`, `makeAliases`: `added` / `removed`;
- `evidence.added` (id and URL);
- `visualCompatibility`: allow/deny rules `added` / `removed` (id, the two visual identities, decision and,
  when the rule is scoped, its `markets`, `years` and `yearBasis`);
- `requestRefs`: the `Request-Ref` trailers of the commits between the two refs.

Options: `--from <ref>`, `--to <ref>`, `--out <file>`, `--worktree` (read the files on disk instead
of `--to`), `--changelog [file]` (write that version's `CHANGELOG.md` section instead). The publish
workflow attaches `release.json` to the GitHub release after the npm publish; that step may fail
without failing the release. Consumers read it to learn what a version added without diffing the
package.
