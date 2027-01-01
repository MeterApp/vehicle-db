import fs from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";
import { withoutReviewedNames } from "./catalog-types";
import { ageInDays, CURRENT_SOURCES, dueSources } from "./refresh-current-years";

test("a source is due once it is as old as the limit, and always without a date", () => {
  const now = new Date("2026-12-24T12:00:00Z");
  expect(ageInDays("2026-12-17", now)).toBe(7);
  expect(ageInDays(undefined, now)).toBe(Infinity);
  expect(dueSources([{ snapshot: "a", days: 7 }, { snapshot: "b", days: 6 }], 7)).toEqual(["a"]);
});

test("every current source has its snapshot and importer", () => {
  for (const source of CURRENT_SOURCES) {
    expect(fs.existsSync(path.join(__dirname, "..", "data/sources", `${source.snapshot}.json`))).toBe(true);
    expect(fs.existsSync(path.join(__dirname, source.script))).toBe(true);
  }
});

test("a reviewed register misspelling is left out for that source alone", () => {
  const catalog = { metadata: { id: "reg" }, vehicleTypes: [], makes: [{ make_id: 1, make_name: "RENAULT" }], modelNames: ["TWINGO", "YWINGO"], models: [[2026, 1, 2, 0, 2], [2026, 1, 3, 1, 2]] } as unknown as Parameters<typeof withoutReviewedNames>[0];
  const rule = { make: "Renault", model: "Ywingo", reason: "misspelling" };
  expect(withoutReviewedNames(catalog, [{ sourceId: "reg", ...rule }]).models).toEqual([[2026, 1, 2, 0, 2]]);
  expect(withoutReviewedNames(catalog, [{ sourceId: "other", ...rule }]).models).toHaveLength(2);
});
