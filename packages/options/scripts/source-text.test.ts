import { describe, expect, it } from "vitest";
import { caliperGaps, missingWords, otherDiameters, pageText, printsDiameter, printsTire, wheelGaps } from "./source-text";

describe("what a source page says", () => {
  it("reads through markup, entities and typographic marks", () => {
    expect(pageText("<p>19&#8221; <b>Berlina</b>&nbsp;Black\\u2011painted 235&#x2F;40 R19</p>").trim()).toBe('19" berlina black-painted 235/40 r19');
  });

  it("finds a tire size however it is spaced", () => {
    for (const page of ["p235/40r19 92v", "235/40 zr 19", "235/40-r19", "235/40/r19", "265 / 40 / zr19 235 / 40 / zr19", "19-inch wheels with 235/40r tires", "19-inch wheels have 235/40 tires"]) expect(printsTire(page, "235/40R19")).toBe(true);
    for (const page of ["235/40r18", "235/40r18 or 19-inch", "18-inch wheels with 235/40r tires"]) expect(printsTire(page, "235/40R19")).toBe(false);
    expect(printsTire("35 x 12.50 r17lt", "35x12.50R17LT")).toBe(true);
  });

  it("finds a rim diameter but not a number that only looks like one", () => {
    for (const page of ["19-inch alloy", "19 in. alloy", '19" alloy', "19 x 8.0", "19 by 8-inch", '19 - 21" wheels', "8.0j x 19", "235/40 r19"]) expect(printsDiameter(page, 19)).toBe(true);
    for (const page of ["2019 inches of rain", "19 colors", "119-inch wheelbase", "page 19"]) expect(printsDiameter(page, 19)).toBe(false);
  });

  it("lists what a wheel claims and the page does not say", () => {
    const wheel = { design: "wheel:x", finish: "gloss black", diameter: 19, tires: { front: "235/40R19" }, trims: ["Sport", "Touring"], availability: "standard" as const, evidence: ["a"] };
    expect(wheelGaps("sport: 19-inch split 5-spoke wheels in gloss-black, 235/40r19. touring: same", wheel, "Split 5-spoke")).toEqual([]);
    expect(wheelGaps("sport: 18-inch split 5-spoke wheels in gray", wheel, "Split 5-spoke")).toEqual(["19-inch", "235/40R19", "words: gloss, black", "trim Touring"]);
  });

  it("names the rims a complete list left out", () => {
    const page = "17-inch alloy wheels; 19-inch machined wheels; 235/45r18 tires; 119-inch wheelbase; 16-inch rotors";
    expect(otherDiameters(page, [17])).toEqual([18, 19]);
    expect(otherDiameters(page, [17, 18, 19])).toEqual([]);
  });

  it("wants calipers named, not only a colour", () => {
    expect(caliperGaps("red brake calipers", { color: "red", availability: "optional", evidence: ["a"] })).toEqual([]);
    expect(caliperGaps("red paint", { color: "red", availability: "optional", evidence: ["a"] })).toEqual(["no mention of calipers"]);
    expect(missingWords("bronze", "bronze and gold")).toEqual(["gold"]);
  });
});
