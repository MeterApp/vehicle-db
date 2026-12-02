// Internal to searchVehicles: this module is not a package export.

/**
 * Sum of how much longer each matched target token is than the query token
 * that is its prefix, matching the longest query tokens first and each target
 * token at most once; undefined when a query token has no unused target token
 * it prefixes. The test keeps the 2.93.0 matcher as the reference.
 */
export function tokenPrefixCloseness(queryTokens: string[], targetTokens: string[]): number | undefined {
  if (queryTokens.length === 0 || queryTokens.length > targetTokens.length) return undefined;

  // Same visiting order as the former Set of unused indexes (ascending; the
  // first best index wins), without allocating for the common early miss.
  let used: boolean[] | undefined;
  let closeness = 0;
  for (const queryToken of longestTokensFirst(queryTokens)) {
    let bestIndex = -1;
    let bestDifference = Number.MAX_SAFE_INTEGER;
    for (let index = 0; index < targetTokens.length; index++) {
      if (used?.[index]) continue;
      const targetToken = targetTokens[index];
      if (!targetToken.startsWith(queryToken)) continue;
      const difference = targetToken.length - queryToken.length;
      if (difference < bestDifference) {
        bestDifference = difference;
        bestIndex = index;
      }
    }
    if (bestIndex < 0) return undefined;
    (used ??= [])[bestIndex] = true;
    closeness += bestDifference;
  }
  return closeness;
}

let lastQueryTokens: string[] | undefined;
let lastLongestFirst: string[] = [];

/** Query tokens, longest first (stable), memoized for the query being matched. */
function longestTokensFirst(queryTokens: string[]): string[] {
  if (queryTokens !== lastQueryTokens) {
    lastQueryTokens = queryTokens;
    lastLongestFirst = [...queryTokens].sort((left, right) => right.length - left.length);
  }
  return lastLongestFirst;
}
