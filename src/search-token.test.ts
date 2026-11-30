import { describe, expect, it } from "vitest";
import data from "./data";
import { normalizeSearchText } from "./search-index";
import { tokenPrefixCloseness } from "./search-token";

/** The 2.93.0 matcher, kept as the reference the faster one must equal. */
function referenceTokenPrefixCloseness(
  queryTokens: string[],
  targetTokens: string[],
): number | undefined {
  if (queryTokens.length === 0 || queryTokens.length > targetTokens.length) return undefined;

  const unused = new Set(targetTokens.map((_, index) => index));
  let closeness = 0;
  for (const queryToken of [...queryTokens].sort((left, right) => right.length - left.length)) {
    let bestIndex: number | undefined;
    let bestDifference = Number.MAX_SAFE_INTEGER;
    for (const index of unused) {
      const targetToken = targetTokens[index];
      if (!targetToken.startsWith(queryToken)) continue;
      const difference = targetToken.length - queryToken.length;
      if (difference < bestDifference) {
        bestDifference = difference;
        bestIndex = index;
      }
    }
    if (bestIndex == null) return undefined;
    unused.delete(bestIndex);
    closeness += bestDifference;
  }
  return closeness;
}

describe("tokenPrefixCloseness", () => {
  it("equals the 2.93.0 matcher for repeated, tied and unmatched tokens", () => {
    const cases: [string[], string[]][] = [
      [[], ["a"]],
      [["a"], []],
      [["a", "b"], ["ab"]],
      [["golf", "golf"], ["golf", "golf", "gti"]],
      [["golf", "golf"], ["golf", "gti"]],
      [["g", "go"], ["golf", "go", "gol"]],
      [["c", "class"], ["c", "class", "coupe"]],
      [["3", "series"], ["series", "3", "330i"]],
      [["a", "a", "a"], ["a", "ab", "a", "abc"]],
    ];
    for (const [query, target] of cases) {
      expect(tokenPrefixCloseness(query, target)).toBe(referenceTokenPrefixCloseness(query, target));
    }
  });

  it("equals the 2.93.0 matcher on every catalog model name for sampled queries", () => {
    const targets = data.modelNames.map((name) => normalizeSearchText(name).tokens);
    const queries = [
      ...data.makes.filter((_, index) => index % 40 === 0).map((make) => make.make_name),
      ...data.modelNames.filter((_, index) => index % 1500 === 0),
      ...data.modelNames
        .filter((_, index) => index % 1700 === 0)
        .map((name) => name.split(/\s+/).map((token) => token.slice(0, 2)).reverse().join(" ")),
      "c class",
      "range rover sport",
      "3 series",
      "a a",
    ].map((query) => normalizeSearchText(query).tokens);

    let matched = 0;
    for (const query of queries) {
      for (const target of targets) {
        const expected = referenceTokenPrefixCloseness(query, target);
        const actual = tokenPrefixCloseness(query, target);
        if (actual !== expected) {
          expect({ query, target, actual }).toEqual({ query, target, actual: expected });
        }
        if (expected !== undefined) matched++;
      }
    }
    // The sample must exercise matches, not only early misses.
    expect(matched).toBeGreaterThan(1000);
  });
});
