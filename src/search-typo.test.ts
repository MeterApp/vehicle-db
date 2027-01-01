import { describe, expect, it } from "vitest";
import data from "./data";
import { normalizeSearchText } from "./search-index";
import { editDistance, typoTokenDistance } from "./search-typo";

// The matcher of 2.187.0, kept as the reference.
function fuzzyTokenDistance(queryTokens: string[], targetTokens: string[]): number | undefined {
  if (queryTokens.length === 0 || queryTokens.length > targetTokens.length) return undefined;

  const unused = new Set(targetTokens.map((_, index) => index));
  let totalDistance = 0;
  for (const queryToken of [...queryTokens].sort((left, right) => right.length - left.length)) {
    const limit = allowedEdits(queryToken.length);
    if (limit === 0) return undefined;

    let bestIndex: number | undefined;
    let bestDistance = Number.MAX_SAFE_INTEGER;
    for (const index of unused) {
      const targetToken = targetTokens[index];
      if (Math.abs(queryToken.length - targetToken.length) > limit) continue;
      const distance = damerauLevenshtein(queryToken, targetToken, limit);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = index;
      }
    }
    if (bestIndex == null || bestDistance > limit) return undefined;
    unused.delete(bestIndex);
    totalDistance += bestDistance;
  }
  return totalDistance;
}

function allowedEdits(length: number): number {
  if (length < 4) return 0;
  return length < 6 ? 1 : 2;
}

function damerauLevenshtein(left: string, right: string, maximum: number): number {
  if (Math.abs(left.length - right.length) > maximum) return maximum + 1;

  let previousPrevious = new Array<number>(right.length + 1).fill(0);
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);

  for (let leftIndex = 1; leftIndex <= left.length; leftIndex++) {
    const current = new Array<number>(right.length + 1).fill(0);
    current[0] = leftIndex;

    for (let rightIndex = 1; rightIndex <= right.length; rightIndex++) {
      const substitutionCost = left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1;
      current[rightIndex] = Math.min(
        previous[rightIndex] + 1,
        current[rightIndex - 1] + 1,
        previous[rightIndex - 1] + substitutionCost,
      );

      if (
        leftIndex > 1 &&
        rightIndex > 1 &&
        left[leftIndex - 1] === right[rightIndex - 2] &&
        left[leftIndex - 2] === right[rightIndex - 1]
      ) {
        current[rightIndex] = Math.min(current[rightIndex], previousPrevious[rightIndex - 2] + 1);
      }
    }

    previousPrevious = previous;
    previous = current;
  }

  return previous[right.length];
}

let seed = 20261222;
const random = (below: number) => (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) % below;
const LETTERS = "abcdefghijklmnopqrstuvwxyz0123456789";

function mistyped(text: string): string {
  const at = random(Math.max(1, text.length));
  const letter = LETTERS[random(LETTERS.length)];
  switch (random(4)) {
    case 0: return text.slice(0, at) + text.slice(at + 1);
    case 1: return text.slice(0, at) + letter + text.slice(at);
    case 2: return text.slice(0, at) + letter + text.slice(at + 1);
    default: return text.slice(0, at) + (text[at + 1] ?? "") + (text[at] ?? "") + text.slice(at + 2);
  }
}

const names = Array.from({ length: 1_500 }, () => normalizeSearchText(data.modelNames[random(data.modelNames.length)]));

describe("editDistance", () => {
  it("answers as the 2.187.0 matcher, up to the maximum", () => {
    for (const { compact } of names) {
      let typed = compact;
      for (let edits = 0; edits < 4; edits++) {
        for (const other of [compact, names[random(names.length)].compact]) {
          for (const maximum of [1, 2]) {
            expect(editDistance(typed, other, maximum), `${typed} / ${other}`)
              .toBe(Math.min(damerauLevenshtein(typed, other, maximum), maximum + 1));
          }
        }
        typed = mistyped(typed);
      }
    }
  });

  it("counts a swap of neighbours as one edit", () => {
    expect(editDistance("cmary", "camry", 1)).toBe(1);
    expect(editDistance("ab", "ba", 1)).toBe(1);
  });
});

describe("typoTokenDistance", () => {
  it("matches each target word only once and keeps different queries independent", () => {
    const query = ["camry", "camry"];
    expect(typoTokenDistance(query, ["camry", "crown"])).toBeUndefined();
    expect(typoTokenDistance(["crown", "camry"], ["camry", "crown"])).toBe(0);
    expect(typoTokenDistance(query, ["camry", "cmary"])).toBe(1);
    expect(typoTokenDistance(query, ["camry", "crown"])).toBeUndefined();
  });

  it("answers as the 2.187.0 matcher", () => {
    for (let round = 0; round < 60; round++) {
      const query = names[random(names.length)].tokens.map((token) => (random(2) ? mistyped(token) : token)).filter(Boolean);
      for (const { tokens } of names) {
        expect(typoTokenDistance(query, tokens), `${query} / ${tokens}`).toBe(fuzzyTokenDistance(query, tokens));
      }
    }
  });
});
