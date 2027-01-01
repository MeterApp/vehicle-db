import { readRuntimeJson } from "./runtime-loader";

/**
 * `reviewedMakes`: [makeId, yearFrom, yearTo, reviewedAt] for makes whose model-line linkage is reviewed.
 * `lines`: [makeId, ...indexes into modelNames] for each reviewed line with more than one name.
 * `pending`: [makeId, ...indexes into modelNames] for names of a reviewed make that never answer absent: reviewed as
 *   not linkable, or added after the review.
 * `offers`: [id, makeId, yearFrom, yearTo, "comma,separated,markets", ...indexes into modelNames].
 */
export interface MarketData {
  revision: string;
  reviewedMakes: [number, number, number, string][];
  lines: number[][];
  pending: number[][];
  offers: [string, number, number, number, string, ...number[]][];
}

let _marketData: MarketData | undefined;

export function getMarketData(): MarketData {
  if (!_marketData) _marketData = readRuntimeJson<MarketData>("markets.json");
  return _marketData;
}

const marketData: MarketData = {
  get revision() {
    return getMarketData().revision;
  },
  get reviewedMakes() {
    return getMarketData().reviewedMakes;
  },
  get lines() {
    return getMarketData().lines;
  },
  get pending() {
    return getMarketData().pending;
  },
  get offers() {
    return getMarketData().offers;
  },
};

export default marketData;
