import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getDataSources } from "./index";

/**
 * Every bundled source carries its own terms, so DATA-LICENSE.md must name each
 * one: a new source without its terms and attribution line would ship data
 * whose license nobody downstream can find.
 */
const dataLicense = readFileSync(new URL("../DATA-LICENSE.md", import.meta.url), "utf8");
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

describe("data license", () => {
  it.each(getDataSources().map((source) => source.sourceId))("names the terms of %s", (sourceId) => {
    expect(dataLicense).toContain(`\`${sourceId}\``);
  });

  it("ships with the package and in its license field", () => {
    expect(pkg.files).toContain("DATA-LICENSE.md");
    expect(pkg.license).toBe("ISC AND CC-BY-4.0");
  });
});
