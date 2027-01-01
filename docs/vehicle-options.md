# Adding vehicle options

`packages/options` is published as `@meterapp/vehicle-options`: factory wheels, brake calipers and wheel fitment, linked to
catalog rows. It has its own version and release, so option data never makes the core package larger.

## What belongs here

Facts about parts a maker offers on a car: the design's name, its finish and sizes, the tires, the trims and package it
comes with, and what a wheel needs to bolt on. Never pictures, drawings, prompts or review states of an image, prices,
customer data, or tires and wheels of other brands. Those fit by size, not by vehicle.

## Files

One file per make, `packages/options/data/<make>.json`:

- `evidence`: the sources, each with an `https` `url`, the date it was read and a note of what it states, in our words.
- `designs`: one entry per wheel, `wheel:<slug>`, under the maker's name for it. When the maker gives no name, describe the
  spokes, or use the maker's own line ("18-inch machined with dark accents") and start the slug with the model.
- `vehicles`: one record per car, run of years and market, with its `wheels`, `calipers` and `fitment`.

`models` are catalog names; the build turns them into IDs and refuses a name the catalog does not have in those years. List
every catalog row of the car the source speaks for (`CAMRY`, `CAMRY LE/SE`), and never one it does not.

## Rules

1. **Open the source.** Prefer the maker's press kit, specification sheet, order guide or brochure. A publication that
   prints the maker's list is accepted when the maker's page cannot be read; the note says so.
2. **Say only what it says.** A size without a design is recorded without one. Never infer a finish, a trim or a year.
3. **`complete` is a claim.** Set it only when the source lists the whole range for that year and market, with a design for
   every wheel and at least one standard. It covers what comes from the factory, not dealer accessories.
4. **Carry a record over years only when each year has a source**, or one source names the run.
5. **Never import** from a database whose terms forbid it (wheel-size.com and its mirrors). An open fitment dataset is a
   lead to check, not evidence.
6. **Published IDs stay.** To withdraw a mistake, list its key with the reason in `packages/options/retired.json`.

## Check and release

`build:data --only <make>` checks one make's file and writes nothing. `check:sources` opens every cited page again and
lists what it does not print; each `x` line is a wrong fact or a missing citation, and each `!` line is a size a complete
list may have left out. Run it before the pull request.

```bash
pnpm --filter @meterapp/vehicle-options run build:data
pnpm --filter @meterapp/vehicle-options run check:sources <make>
pnpm --filter @meterapp/vehicle-options run check:compatibility origin/main
pnpm --filter @meterapp/vehicle-options run coverage
pnpm exec vitest run packages/options
pnpm --filter @meterapp/vehicle-options run typecheck
pnpm --filter @meterapp/vehicle-options run build
pnpm --filter @meterapp/vehicle-options run check:package
```

A version bump in `packages/options/package.json` on `main` publishes (`.github/workflows/publish-options.yml`), as tag
`options-v<version>`. Bump the minor version for new data. The core package's version does not move.
