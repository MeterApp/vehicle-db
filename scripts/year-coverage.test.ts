import { expect, test } from "vitest";
import { holes, newHoles } from "./year-coverage";

const snapshot = (rows: [year: number, model: number, sources: number][]) => ({
  makes: [{ make_id: 1, make_name: "ALFA" }], modelNames: ["Car", "Van"],
  sources: [{ source_id: "manufacturer-reviewed" }, { source_id: "nhtsa-vpic" }],
  models: rows.map(([year, model, sources]) => [year, 1, 10 + model, model, 2, sources]),
});

test("a short hole is missing years; a long one is a nameplate that came back", () => {
  expect(holes([2020, 2021, 2023, 2027])).toEqual([[2022], [2024, 2025, 2026]]);
  expect(holes([1996, 2021])).toEqual([]);
});

test("a year added by hand may not leave a hole beside it", () => {
  const before = snapshot([[2025, 0, 2]]);
  const after = snapshot([[2025, 0, 2], [2027, 0, 1]]);
  expect(newHoles(before, after)).toEqual([{ make: "ALFA", model: "Car", missing: [2026] }]);
  expect(newHoles(before, after, [{ make: "Alfa", model: "car", years: [2026], reason: "not sold", url: "https://example.com" }])).toEqual([]);
});

test("holes of a bulk source, and holes that were already published, are not the change's", () => {
  expect(newHoles(snapshot([[2025, 0, 2]]), snapshot([[2025, 0, 2], [2027, 0, 2]]))).toEqual([]);
  const published = snapshot([[2020, 1, 1], [2022, 1, 1]]);
  expect(newHoles(published, published)).toEqual([]);
  expect(newHoles(published, snapshot([[2020, 1, 1], [2022, 1, 1], [2023, 1, 1]]))).toEqual([]);
});
