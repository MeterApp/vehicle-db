import { decodeCatalogBinary, groupContainsYear, type DecodedCatalog } from "./catalog-binary";
import { readRuntimeBuffer } from "./runtime-loader";

/**
 * Shared read-only runtime store over the binary catalog (`catalog.bin`).
 *
 * All public entry points (`index`, `picker`, `search`, `resolve`, `markets`) share this single
 * zero-copy store and its lazy CSR indexes instead of duplicating 235K-row Maps per module.
 */
export class CatalogStore {
  readonly raw: DecodedCatalog;
  readonly makeIdxById: Map<number, number>;
  readonly makeNameById: Map<number, string>;
  readonly makeIds: Float64Array;
  readonly typeIdxById: Map<number, number>;
  readonly typeNameById: Map<number, string>;
  readonly typeIds: Uint32Array;
  readonly sourceIdxById: Map<string, number>;
  readonly sourceSetIds: readonly (readonly string[])[];
  readonly wordsPerSourceSet: number;
  /** Flat bitset: `sourceSetWords[setIdx * wordsPerSourceSet + word]`. Supports unlimited sources. */
  readonly sourceSetWords: Uint32Array;

  private _yearsSorted?: number[];
  private _yearToIdx?: Map<number, number>;
  private _yearGroupOffsets?: Uint32Array;
  private _yearGroupIds?: Uint32Array;
  private _sortedYearFlags?: Uint8Array;

  constructor(raw: DecodedCatalog) {
    this.raw = raw;
    const M = raw.makes.length;
    this.makeIdxById = new Map();
    this.makeNameById = new Map();
    this.makeIds = new Float64Array(M);
    for (let i = 0; i < M; i++) {
      const m = raw.makes[i]!;
      this.makeIdxById.set(m.make_id, i);
      this.makeNameById.set(m.make_id, m.make_name);
      this.makeIds[i] = m.make_id;
    }

    const T = raw.vehicleTypes.length;
    this.typeIdxById = new Map();
    this.typeNameById = new Map();
    this.typeIds = new Uint32Array(T);
    for (let i = 0; i < T; i++) {
      const t = raw.vehicleTypes[i]!;
      this.typeIdxById.set(t.vehicle_type_id, i);
      this.typeNameById.set(t.vehicle_type_id, t.vehicle_type_name);
      this.typeIds[i] = t.vehicle_type_id;
    }

    this.sourceIdxById = new Map(raw.sources.map((s, i) => [s.source_id, i]));
    this.sourceSetIds = raw.sourceSets.map((set) => set.map((idx) => raw.sources[idx]!.source_id));

    const words = Math.max(1, Math.ceil(raw.sources.length / 32));
    this.wordsPerSourceSet = words;
    this.sourceSetWords = new Uint32Array(raw.sourceSets.length * words);
    for (let s = 0; s < raw.sourceSets.length; s++) {
      const base = s * words;
      for (const idx of raw.sourceSets[s]!) {
        this.sourceSetWords[base + (idx >>> 5)] |= 1 << (idx & 31);
      }
    }
  }

  /** O(1) check whether source set `setIdx` includes `sourceIdx` (works for >30 sources). */
  sourceSetHas(setIdx: number, sourceIdx: number): boolean {
    return (this.sourceSetWords[setIdx * this.wordsPerSourceSet + (sourceIdx >>> 5)]! & (1 << (sourceIdx & 31))) !== 0;
  }

  /** Builds a multi-word bitmask for a list of source indices. */
  makeSourceMaskWords(sourceIndices: readonly number[]): Uint32Array {
    const mask = new Uint32Array(this.wordsPerSourceSet);
    for (const idx of sourceIndices) {
      mask[idx >>> 5] |= 1 << (idx & 31);
    }
    return mask;
  }

  /** O(words) check whether source set `setIdx` intersects `maskWords`. */
  sourceSetMatchesMask(setIdx: number, maskWords: Uint32Array): boolean {
    const base = setIdx * this.wordsPerSourceSet;
    for (let w = 0; w < this.wordsPerSourceSet; w++) {
      if ((this.sourceSetWords[base + w]! & maskWords[w]!) !== 0) return true;
    }
    return false;
  }

  /** O(1) check whether group `g` covers `year`. */
  groupHasYear(g: number, year: number): boolean {
    return groupContainsYear(this.raw, g, year);
  }

  /** Reviewed market list for group `g`, or undefined when none. */
  reviewedMarketsOfGroup(g: number): readonly string[] | undefined {
    const idx = this.raw.reviewedMarketSetIdx[g]!;
    return idx === 0 ? undefined : this.raw.reviewedMarketSets[idx - 1];
  }

  /** Lazily builds the compact CSR index mapping each year to its covering group IDs (~940 KB). */
  private ensureYearIndex(): void {
    if (this._yearGroupIds) return;
    const { groupCount, rangeOffset, rangeStart, rangeLen } = this.raw;

    let minYear = 0xffff;
    let maxYear = 0;
    for (let r = 0; r < this.raw.rangeCount; r++) {
      const s = rangeStart[r]!;
      const e = s + rangeLen[r]! - 1;
      if (s < minYear) minYear = s;
      if (e > maxYear) maxYear = e;
    }
    if (this.raw.rangeCount === 0) {
      this._yearsSorted = [];
      this._yearToIdx = new Map();
      this._yearGroupOffsets = new Uint32Array(1);
      this._yearGroupIds = new Uint32Array(0);
      this._sortedYearFlags = new Uint8Array(0);
      return;
    }

    const span = maxYear - minYear + 1;
    const counts = new Uint32Array(span);
    for (let g = 0; g < groupCount; g++) {
      const rFrom = rangeOffset[g]!;
      const rTo = rangeOffset[g + 1]!;
      for (let r = rFrom; r < rTo; r++) {
        const s = rangeStart[r]! - minYear;
        const e = s + rangeLen[r]!;
        for (let y = s; y < e; y++) counts[y]!++;
      }
    }

    const yearsSorted: number[] = [];
    const yearToIdx = new Map<number, number>();
    const denseMap = new Int32Array(span).fill(-1);
    for (let y = 0; y < span; y++) {
      if (counts[y]! > 0) {
        denseMap[y] = yearsSorted.length;
        yearToIdx.set(minYear + y, yearsSorted.length);
        yearsSorted.push(minYear + y);
      }
    }

    const Y = yearsSorted.length;
    const offsets = new Uint32Array(Y + 1);
    let total = 0;
    for (let i = 0; i < Y; i++) {
      offsets[i] = total;
      total += counts[yearsSorted[i]! - minYear]!;
    }
    offsets[Y] = total;

    const cursors = offsets.slice(0, Y);
    const groupIds = new Uint32Array(total);
    for (let g = 0; g < groupCount; g++) {
      const rFrom = rangeOffset[g]!;
      const rTo = rangeOffset[g + 1]!;
      for (let r = rFrom; r < rTo; r++) {
        const s = rangeStart[r]! - minYear;
        const e = s + rangeLen[r]!;
        for (let y = s; y < e; y++) {
          const yi = denseMap[y]!;
          groupIds[cursors[yi]!++] = g;
        }
      }
    }

    this._yearsSorted = yearsSorted;
    this._yearToIdx = yearToIdx;
    this._yearGroupOffsets = offsets;
    this._yearGroupIds = groupIds;
    this._sortedYearFlags = new Uint8Array(Y);
  }

  get yearsSorted(): readonly number[] {
    this.ensureYearIndex();
    return this._yearsSorted!;
  }

  /** Subarray view of group IDs present in `year` (zero-copy). */
  getYearGroups(year: number): Uint32Array {
    this.ensureYearIndex();
    const yi = this._yearToIdx!.get(year);
    if (yi === undefined) return EMPTY_U32;
    return this._yearGroupIds!.subarray(this._yearGroupOffsets![yi]!, this._yearGroupOffsets![yi + 1]!);
  }

  /**
   * Subarray view of group IDs present in `year`, sorted in `getModels()` answer order
   * (`modelName`, then `vehicleTypeId`, breaking ties by `makeId` to match legacy `CompactData`).
   */
  getYearGroupsSorted(year: number): Uint32Array {
    this.ensureYearIndex();
    const yi = this._yearToIdx!.get(year);
    if (yi === undefined) return EMPTY_U32;
    const slice = this._yearGroupIds!.subarray(this._yearGroupOffsets![yi]!, this._yearGroupOffsets![yi + 1]!);
    if (this._sortedYearFlags![yi] === 0) {
      const { nameIdx, typeIdx, makeIdx } = this.raw;
      const { typeIds, makeIds } = this;
      slice.sort(
        (a, b) =>
          nameIdx[a]! - nameIdx[b]! ||
          typeIds[typeIdx[a]!]! - typeIds[typeIdx[b]!]! ||
          makeIds[makeIdx[a]!]! - makeIds[makeIdx[b]!]!,
      );
      this._sortedYearFlags![yi] = 1;
    }
    return slice;
  }
}

const EMPTY_U32 = new Uint32Array(0);

let _store: CatalogStore | undefined;

export function getCatalogStore(): CatalogStore {
  if (!_store) {
    _store = new CatalogStore(decodeCatalogBinary(readRuntimeBuffer("catalog.bin")));
  }
  return _store;
}
