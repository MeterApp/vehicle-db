import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyReadmeStats } from "./update-readme-stats";

// Whether the README matches the data is checked by `pnpm run readme:sync --check` in CI when the version changes,
// so data pull requests that ship later do not all edit the same lines.
describe("update-readme-stats", () => {
  const readme = fs.readFileSync(path.join(__dirname, "..", "README.md"), "utf8");

  it("finds every figure in the README, so a rewording cannot leave one stale", () => {
    const updated = applyReadmeStats(readme, {
      years: "1801–2999", sources: 901, vehicleTypes: 902, makes: 9003, models: 9004, modelYears: 9005,
      makeRecords: 9006, modelRecords: 9007, modelYearRecords: 9008,
    });
    expect(updated).toContain(
      "The current snapshot spans **1801–2999** and includes **9,003 makes** and **9,004 models** in **9,005 model years**, from **901 data sources**.",
    );
    expect(updated).toContain("(9,006 makes from `getMakes()`)");
    for (const row of [
      "Years | 1801–2999", "Sources | 901", "Vehicle types | 902", "Makes | 9,003", "Models | 9,004", "Model years | 9,005",
      "Make records (`getMakes()`) | 9,006", "Model records (distinct `modelId`) | 9,007", "Model-year records (`getModels()`) | 9,008",
    ]) expect(updated).toContain(`| ${row} |`);
  });
});
