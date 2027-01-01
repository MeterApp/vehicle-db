import { expect, test } from "vitest";
import type { SourceCatalog } from "./catalog-types";
import { dropRetypedRows, pinsFor } from "./settle-refresh";

const source = (models: number[][]) => ({ metadata: { id: "reg" }, vehicleTypes: [], makes: [{ make_id: 9, make_name: "MERCEDES BENZ" }], modelNames: ["GLC", "NEW"], models }) as unknown as SourceCatalog;
const published = { makes: [{ make_id: 1, make_name: "MERCEDES-BENZ" }], modelNames: ["glc"], sources: [], models: [[2026, 1, 5, 0, 7, 1]] };

test("a register row for a published name under another type is left out, a new car is kept", () => {
  const { catalog, dropped } = dropRetypedRows(source([]), source([[2026, 9, 50, 0, 2], [2026, 9, 50, 0, 7], [2026, 9, 51, 1, 2]]), published);
  expect(dropped).toBe(1);
  expect(catalog.models).toEqual([[2026, 9, 50, 0, 7], [2026, 9, 51, 1, 2]]);
});

test("a row the source already published stays under its type", () => {
  const rows = [[2026, 9, 50, 0, 2]];
  expect(dropRetypedRows(source(rows), source(rows), published).dropped).toBe(0);
});

test("a moved model is pinned to the ID it was published under", () => {
  expect(pinsFor(published, ["2026:1:GLC:7"])).toEqual([[2026, 1, "GLC", 7, 5]]);
  expect(pinsFor(published, [])).toEqual([]);
});
