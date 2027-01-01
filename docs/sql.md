[← README](../README.md)

# SQL and CSV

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

From a checkout, `pnpm run vehicle query "SELECT ..."` runs SQL on the catalog you just built (`build/catalog.sqlite`, rebuilt when the data changes; Node.js 22.5 or newer).

In Postgres, the load script ends with the two statements that add a trigram index for the same search (they need the `pg_trgm` extension, so they are left for you to run). The files are under the same terms as the package's data: see [DATA-LICENSE.md](../DATA-LICENSE.md).
