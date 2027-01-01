import { expect, test } from "vitest";
import { replay } from "./replay-catalog";

test("replay skips search candidates by default and includes them when requested", () => {
  const cases = [{ query: "2024 Toyota Camry", cohort: "synthetic" as const, expectedStatus: "MATCHED" as const }];
  const [fast] = replay(cases);
  expect(fast.passed).toBe(true);
  expect(fast.status).toBe("MATCHED");
  expect("autocompleteCandidates" in fast).toBe(false);

  const [withSearch] = replay(cases, { includeSearch: true });
  expect(withSearch.passed).toBe(true);
  expect(withSearch.autocompleteCandidates?.length).toBeGreaterThan(0);
});
