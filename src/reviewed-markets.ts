/**
 * Markets the reviewed manufacturer rows were evidenced for: sorted market lists in `sets`, and flat pairs of
 * (row of `models`, index into `sets`) ordered by row. `rows` holds the row numbers themselves. The bundle stores
 * `steps` instead, where each row number is its difference from the previous pair's, a little over half the size.
 */
export interface ReviewedMarkets {
  sets: readonly (readonly string[])[];
  rows?: readonly number[];
  steps?: readonly number[];
}

/** Row numbers as differences from the previous pair's, the form the bundle stores. */
export function toReviewedSteps(rows: readonly number[]): number[] {
  return rows.map((value, i) => (i % 2 || i < 2 ? value : value - rows[i - 2]));
}

/** Every reviewed row (its index into `models`) with its markets, from either form. */
export function reviewedMarketRows({ sets, rows, steps }: ReviewedMarkets): [row: number, markets: readonly string[]][] {
  const pairs = rows ?? steps ?? [], result: [number, readonly string[]][] = [];
  let row = 0;
  for (let i = 0; i + 1 < pairs.length; i += 2) {
    row = rows ? pairs[i] : row + pairs[i];
    result.push([row, sets[pairs[i + 1]] ?? []]);
  }
  return result;
}
