// Internal to searchVehicles: this module is not a package export.

/** How many edits a word of this length may be away from a catalog word. */
export function allowedEdits(length: number): number {
  if (length < 4) return 0;
  return length < 6 ? 1 : 2;
}

/**
 * Sum of the edits that turn each query token into an unused target token,
 * longest query tokens first, each taking its closest; undefined when a token
 * has none within `allowedEdits`. The test keeps the 2.182.0 matcher as the
 * reference.
 *
 * The catalog repeats a few thousand distinct words across every name, so a
 * query token's distance to each word is measured once per query.
 */
export function typoTokenDistance(queryTokens: string[], targetTokens: string[]): number | undefined {
  if (queryTokens.length === 0 || queryTokens.length > targetTokens.length) return undefined;

  let used: boolean[] | undefined;
  let total = 0;
  for (const { token, limit, distances } of queryPlan(queryTokens)) {
    if (limit === 0) return undefined;
    let bestIndex = -1;
    let bestDistance = limit + 1;
    for (let index = 0; index < targetTokens.length; index++) {
      if (used?.[index]) continue;
      const target = targetTokens[index];
      if (Math.abs(token.length - target.length) > limit) continue;
      let distance = distances.get(target);
      if (distance === undefined) {
        distance = editDistance(token, target, limit);
        distances.set(target, distance);
      }
      // Strictly closer: the first of equally close tokens wins.
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = index;
      }
    }
    if (bestIndex < 0) return undefined;
    (used ??= [])[bestIndex] = true;
    total += bestDistance;
  }
  return total;
}

interface PlannedToken {
  token: string;
  limit: number;
  /** Target token -> distance, for the query being matched. */
  distances: Map<string, number>;
}

let plannedFor: string[] | undefined;
let plan: PlannedToken[] = [];

/** Query tokens, longest first (stable), memoized for the query being matched. */
function queryPlan(queryTokens: string[]): PlannedToken[] {
  if (queryTokens !== plannedFor) {
    plannedFor = queryTokens;
    plan = [...queryTokens]
      .sort((left, right) => right.length - left.length)
      .map((token) => ({ token, limit: allowedEdits(token.length), distances: new Map() }));
  }
  return plan;
}

/**
 * Damerau-Levenshtein distance (optimal string alignment), exact up to
 * `maximum`; anything further answers `maximum + 1`.
 */
export function editDistance(left: string, right: string, maximum: number): number {
  const beyond = maximum + 1;
  if (Math.abs(left.length - right.length) > maximum) return beyond;
  // One edit adds or removes at most one distinct letter on each side.
  const leftLetters = lettersOf(left);
  const rightLetters = lettersOf(right);
  if (bitCount(leftLetters & ~rightLetters) > maximum || bitCount(rightLetters & ~leftLetters) > maximum) {
    return beyond;
  }

  const width = right.length + 1;
  if (rows[0].length < width) rows = [new Uint16Array(width * 2), new Uint16Array(width * 2), new Uint16Array(width * 2)];
  let [beforePrevious, previous, current] = rows;
  for (let index = 0; index < width; index++) previous[index] = index;

  for (let leftIndex = 1; leftIndex <= left.length; leftIndex++) {
    const letter = left.charCodeAt(leftIndex - 1);
    current[0] = leftIndex;
    let closest = leftIndex;
    for (let rightIndex = 1; rightIndex < width; rightIndex++) {
      const target = right.charCodeAt(rightIndex - 1);
      let distance = Math.min(
        previous[rightIndex] + 1,
        current[rightIndex - 1] + 1,
        previous[rightIndex - 1] + (letter === target ? 0 : 1),
      );
      if (
        leftIndex > 1 &&
        rightIndex > 1 &&
        letter === right.charCodeAt(rightIndex - 2) &&
        left.charCodeAt(leftIndex - 2) === target
      ) {
        distance = Math.min(distance, beforePrevious[rightIndex - 2] + 1);
      }
      current[rightIndex] = distance;
      if (distance < closest) closest = distance;
    }
    // A swap reaches back two rows for one edit, so the row before counts too.
    if (closest > maximum && minimum(previous, width) >= maximum) return beyond;
    const recycled = beforePrevious;
    beforePrevious = previous;
    previous = current;
    current = recycled;
  }
  return Math.min(previous[right.length], beyond);
}

let rows: Uint16Array[] = [new Uint16Array(64), new Uint16Array(64), new Uint16Array(64)];

function minimum(row: Uint16Array, width: number): number {
  let least = row[0];
  for (let index = 1; index < width; index++) if (row[index] < least) least = row[index];
  return least;
}

const letters = new Map<string, number>();
const MAX_REMEMBERED_WORDS = 200_000;

/** The set of characters in a normalized word (a-z, 0-9), folded to 32 bits; two characters sharing a bit only makes the filter let more through. */
function lettersOf(text: string): number {
  let mask = letters.get(text);
  if (mask === undefined) {
    mask = 0;
    for (let index = 0; index < text.length; index++) mask |= 1 << (text.charCodeAt(index) % 36);
    if (letters.size >= MAX_REMEMBERED_WORDS) letters.clear();
    letters.set(text, mask);
  }
  return mask;
}

function bitCount(value: number): number {
  let bits = value - ((value >>> 1) & 0x55555555);
  bits = (bits & 0x33333333) + ((bits >>> 2) & 0x33333333);
  return Math.imul((bits + (bits >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}
