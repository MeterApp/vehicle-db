import { toReviewedSteps } from "./reviewed-markets";

const MAGIC_0 = 0x56; // 'V'
const MAGIC_1 = 0x44; // 'D'
const MAGIC_2 = 0x42; // 'B'
const MAGIC_3 = 0x31; // '1'
const FORMAT_VERSION = 1;
const HEADER_BYTES = 32;

const IS_LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

export interface CompiledSource {
  source_id: string;
  source_name: string;
  source_url: string;
  license: string;
  license_url?: string;
  region: string;
  description: string;
  retrieved_at: string;
  year_basis?: "model-year" | "catalog-year";
  vehicle_type_ids: number[];
  year_from: number;
  year_to: number;
  make_count: number;
  model_count: number;
  markets: string[];
  row_markets?: boolean;
  complete_from?: number;
  complete_to?: number;
  complete_vehicle_type_ids?: number[];
}

export interface CompiledVehicleType {
  vehicle_type_id: number;
  vehicle_type_name: string;
}

export interface CompiledMake {
  make_id: number;
  make_name: string;
}

export interface CompactData {
  sources: CompiledSource[];
  vehicleTypes: CompiledVehicleType[];
  makes: CompiledMake[];
  modelNames: string[];
  models: [number, number, number, number, number, number][];
  reviewedMarkets: { sets: string[][]; steps: number[] };
  popularity: { models: number[]; makes: number[] };
}

export interface CatalogBinaryRowInput {
  year: number;
  makeId: number;
  modelId: number;
  modelNameIndex: number;
  vehicleTypeId: number;
  /** Sorted 0-based indices into `sources`. Unlimited source count (no 30-bit ceiling). */
  sourceIndices: readonly number[];
  /** Sorted ISO 3166-1 alpha-2 markets if this row has per-row reviewed market evidence. */
  reviewedMarkets?: readonly string[];
  /** Register volume bucket (0..15). */
  popularity?: number;
}

export interface CatalogBinaryInput {
  sources: CompiledSource[];
  vehicleTypes: CompiledVehicleType[];
  makes: CompiledMake[];
  modelNames: string[];
  rows: readonly CatalogBinaryRowInput[];
  /** Make popularity buckets aligned with `makes` (0..15). */
  makePopularity: readonly number[];
}

export interface CatalogBinaryMeta {
  sources: CompiledSource[];
  vehicleTypes: CompiledVehicleType[];
  makes: CompiledMake[];
  sourceSets: number[][];
  reviewedMarketSets: string[][];
  makePopularity: number[];
}

export interface DecodedCatalog {
  sources: CompiledSource[];
  vehicleTypes: CompiledVehicleType[];
  makes: CompiledMake[];
  modelNames: string[];
  sourceSets: number[][];
  reviewedMarketSets: string[][];
  makePopularity: Uint8Array;
  groupCount: number;
  rangeCount: number;
  rowCount: number;
  modelIds: Float64Array;
  makeIdx: Uint32Array;
  nameIdx: Uint32Array;
  rangeOffset: Uint32Array;
  makeOffsets: Uint32Array;
  sourceSetIdx: Uint16Array;
  reviewedMarketSetIdx: Uint16Array;
  rangeStart: Uint16Array;
  typeIdx: Uint8Array;
  groupPopularity: Uint8Array;
  rangeLen: Uint8Array;
}

function align8(n: number): number {
  return (n + 7) & ~7;
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Encodes a compiled catalog into the compact, 8-byte-aligned `"VDB1"` binary format.
 *
 * Rows sharing `(make, modelId, modelName, vehicleType, sourceSet, reviewedMarketSet)` are grouped
 * into contiguous year ranges sorted by `(makeIdx, nameIdx, vehicleTypeId, modelId, ...)`, giving
 * O(1) make slices via `makeOffsets`, zero V8 per-row heap allocation on load, and unlimited sources.
 */
export function encodeCatalogBinary(input: CatalogBinaryInput): Buffer {
  const makeIdxById = new Map(input.makes.map((m, i) => [m.make_id, i]));
  const typeIdxById = new Map(input.vehicleTypes.map((t, i) => [t.vehicle_type_id, i]));

  for (const name of input.modelNames) {
    if (name.includes("\0")) throw new Error(`Model name cannot contain NUL byte: ${JSON.stringify(name)}`);
  }

  const sourceSets: number[][] = [];
  const sourceSetIndex = new Map<string, number>();
  const reviewedMarketSets: string[][] = [];
  const reviewedMarketSetIndex = new Map<string, number>();

  interface GroupAccum {
    makeIdx: number;
    makeId: number;
    modelId: number;
    nameIdx: number;
    typeIdx: number;
    typeId: number;
    sourceSetIdx: number;
    reviewedMarketSetIdx: number;
    popularity: number;
    years: number[];
  }

  const groupMap = new Map<string, GroupAccum>();
  for (const row of input.rows) {
    const mkIdx = makeIdxById.get(row.makeId);
    const tpIdx = typeIdxById.get(row.vehicleTypeId);
    if (mkIdx === undefined) throw new Error(`Unknown makeId ${row.makeId}`);
    if (tpIdx === undefined) throw new Error(`Unknown vehicleTypeId ${row.vehicleTypeId}`);
    if (!Number.isInteger(row.year) || row.year < 0 || row.year > 65535) {
      throw new Error(`Year out of Uint16 bounds: ${row.year}`);
    }

    const sortedSources = [...row.sourceIndices].sort((a, b) => a - b);
    const ssKey = sortedSources.join(",");
    let ssIdx = sourceSetIndex.get(ssKey);
    if (ssIdx === undefined) {
      ssIdx = sourceSets.length;
      if (ssIdx > 0xffff) throw new Error("Exceeded maximum 65,535 distinct source combinations");
      sourceSets.push(sortedSources);
      sourceSetIndex.set(ssKey, ssIdx);
    }

    let rmIdx = 0;
    if (row.reviewedMarkets && row.reviewedMarkets.length > 0) {
      const sortedMarkets = [...row.reviewedMarkets].sort(compareStrings);
      const rmKey = sortedMarkets.join(",");
      let found = reviewedMarketSetIndex.get(rmKey);
      if (found === undefined) {
        found = reviewedMarketSets.length + 1; // 1-based; 0 means no reviewed markets
        if (found > 0xffff) throw new Error("Exceeded maximum 65,534 distinct reviewed market sets");
        reviewedMarketSets.push(sortedMarkets);
        reviewedMarketSetIndex.set(rmKey, found);
      }
      rmIdx = found;
    }

    const gKey = `${mkIdx}\0${row.modelId}\0${row.modelNameIndex}\0${tpIdx}\0${ssIdx}\0${rmIdx}`;
    let group = groupMap.get(gKey);
    if (!group) {
      group = {
        makeIdx: mkIdx,
        makeId: row.makeId,
        modelId: row.modelId,
        nameIdx: row.modelNameIndex,
        typeIdx: tpIdx,
        typeId: row.vehicleTypeId,
        sourceSetIdx: ssIdx,
        reviewedMarketSetIdx: rmIdx,
        popularity: row.popularity ?? 0,
        years: [],
      };
      groupMap.set(gKey, group);
    } else if ((row.popularity ?? 0) > group.popularity) {
      group.popularity = row.popularity ?? 0;
    }
    group.years.push(row.year);
  }

  // Sort groups so every make is contiguous and models within a make are already in answer order.
  const groups = [...groupMap.values()].sort(
    (a, b) =>
      a.makeIdx - b.makeIdx ||
      a.nameIdx - b.nameIdx ||
      a.typeId - b.typeId ||
      a.modelId - b.modelId ||
      a.sourceSetIdx - b.sourceSetIdx ||
      a.reviewedMarketSetIdx - b.reviewedMarketSetIdx,
  );

  const G = groups.length;
  const M = input.makes.length;

  const rangeStarts: number[] = [];
  const rangeLens: number[] = [];
  const rangeOffset = new Uint32Array(G + 1);
  let rowCount = 0;

  for (let g = 0; g < G; g++) {
    rangeOffset[g] = rangeStarts.length;
    const years = groups[g]!.years;
    years.sort((a, b) => a - b);
    let i = 0;
    while (i < years.length) {
      const start = years[i]!;
      let len = 1;
      while (i + len < years.length && years[i + len] === start + len && len < 255) {
        len++;
      }
      rangeStarts.push(start);
      rangeLens.push(len);
      rowCount += len;
      i += len;
    }
  }
  rangeOffset[G] = rangeStarts.length;
  const R = rangeStarts.length;

  // Build makeOffsets CSR table (length M + 1)
  const makeOffsets = new Uint32Array(M + 1);
  let cursor = 0;
  for (let m = 0; m < M; m++) {
    makeOffsets[m] = cursor;
    while (cursor < G && groups[cursor]!.makeIdx === m) cursor++;
  }
  makeOffsets[M] = cursor;

  const meta: CatalogBinaryMeta = {
    sources: input.sources,
    vehicleTypes: input.vehicleTypes,
    makes: input.makes,
    sourceSets,
    reviewedMarketSets,
    makePopularity: input.makes.map((_, i) => input.makePopularity[i] ?? 0),
  };
  const metaBuf = Buffer.from(JSON.stringify(meta), "utf8");
  const namesBuf = Buffer.from(input.modelNames.join("\0"), "utf8");

  // Compute exact 8-byte-aligned total size
  let size = HEADER_BYTES;
  const metaOff = size; size += align8(metaBuf.length);
  const namesOff = size; size += align8(namesBuf.length);
  const modelIdsOff = size; size += align8(G * 8);
  const makeIdxOff = size; size += align8(G * 4);
  const nameIdxOff = size; size += align8(G * 4);
  const rangeOffsetOff = size; size += align8((G + 1) * 4);
  const makeOffsetsOff = size; size += align8((M + 1) * 4);
  const sourceSetIdxOff = size; size += align8(G * 2);
  const reviewedMarketSetIdxOff = size; size += align8(G * 2);
  const rangeStartOff = size; size += align8(R * 2);
  const typeIdxOff = size; size += align8(G);
  const groupPopularityOff = size; size += align8(G);
  const rangeLenOff = size; size += align8(R);

  const out = Buffer.alloc(size); // zero-initialized padding
  out[0] = MAGIC_0;
  out[1] = MAGIC_1;
  out[2] = MAGIC_2;
  out[3] = MAGIC_3;
  out.writeUInt32LE(FORMAT_VERSION, 4);
  out.writeUInt32LE(G, 8);
  out.writeUInt32LE(R, 12);
  out.writeUInt32LE(rowCount, 16);
  out.writeUInt32LE(metaBuf.length, 20);
  out.writeUInt32LE(namesBuf.length, 24);
  out.writeUInt32LE(0, 28);

  metaBuf.copy(out, metaOff);
  namesBuf.copy(out, namesOff);

  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
  for (let g = 0; g < G; g++) {
    const grp = groups[g]!;
    dv.setFloat64(modelIdsOff + g * 8, grp.modelId, true);
    dv.setUint32(makeIdxOff + g * 4, grp.makeIdx, true);
    dv.setUint32(nameIdxOff + g * 4, grp.nameIdx, true);
    dv.setUint16(sourceSetIdxOff + g * 2, grp.sourceSetIdx, true);
    dv.setUint16(reviewedMarketSetIdxOff + g * 2, grp.reviewedMarketSetIdx, true);
    out[typeIdxOff + g] = grp.typeIdx;
    out[groupPopularityOff + g] = grp.popularity;
  }
  for (let g = 0; g <= G; g++) dv.setUint32(rangeOffsetOff + g * 4, rangeOffset[g]!, true);
  for (let m = 0; m <= M; m++) dv.setUint32(makeOffsetsOff + m * 4, makeOffsets[m]!, true);
  for (let r = 0; r < R; r++) {
    dv.setUint16(rangeStartOff + r * 2, rangeStarts[r]!, true);
    out[rangeLenOff + r] = rangeLens[r]!;
  }

  return out;
}

/**
 * Decodes a `"VDB1"` binary catalog buffer with zero-copy TypedArray views on little-endian hosts.
 */
export function decodeCatalogBinary(raw: Buffer | Uint8Array): DecodedCatalog {
  if (raw.byteLength < HEADER_BYTES) throw new Error("Catalog binary is truncated");
  if (raw[0] !== MAGIC_0 || raw[1] !== MAGIC_1 || raw[2] !== MAGIC_2 || raw[3] !== MAGIC_3) {
    throw new Error("Invalid catalog binary magic header");
  }

  // Ensure 8-byte alignment for zero-copy Float64Array / Uint32Array views
  let ab: ArrayBuffer;
  let base: number;
  if (IS_LITTLE_ENDIAN && raw.byteOffset % 8 === 0) {
    ab = raw.buffer as ArrayBuffer;
    base = raw.byteOffset;
  } else {
    const copy = new Uint8Array(raw.byteLength);
    copy.set(raw);
    ab = copy.buffer;
    base = 0;
  }

  const dv = new DataView(ab, base, raw.byteLength);
  const version = dv.getUint32(4, true);
  if (version !== FORMAT_VERSION) throw new Error(`Unsupported catalog binary version ${version}`);

  const G = dv.getUint32(8, true);
  const R = dv.getUint32(12, true);
  const rowCount = dv.getUint32(16, true);
  const metaByteLen = dv.getUint32(20, true);
  const namesByteLen = dv.getUint32(24, true);

  let off = HEADER_BYTES;
  const meta = JSON.parse(Buffer.from(ab, base + off, metaByteLen).toString("utf8")) as CatalogBinaryMeta;
  off += align8(metaByteLen);

  const modelNames =
    namesByteLen === 0 ? [] : Buffer.from(ab, base + off, namesByteLen).toString("utf8").split("\0");
  off += align8(namesByteLen);

  const M = meta.makes.length;
  const readF64 = (len: number): Float64Array => {
    if (IS_LITTLE_ENDIAN) {
      const view = new Float64Array(ab, base + off, len);
      off += align8(len * 8);
      return view;
    }
    const arr = new Float64Array(len);
    for (let i = 0; i < len; i++) arr[i] = dv.getFloat64(off + i * 8, true);
    off += align8(len * 8);
    return arr;
  };
  const readU32 = (len: number): Uint32Array => {
    if (IS_LITTLE_ENDIAN) {
      const view = new Uint32Array(ab, base + off, len);
      off += align8(len * 4);
      return view;
    }
    const arr = new Uint32Array(len);
    for (let i = 0; i < len; i++) arr[i] = dv.getUint32(off + i * 4, true);
    off += align8(len * 4);
    return arr;
  };
  const readU16 = (len: number): Uint16Array => {
    if (IS_LITTLE_ENDIAN) {
      const view = new Uint16Array(ab, base + off, len);
      off += align8(len * 2);
      return view;
    }
    const arr = new Uint16Array(len);
    for (let i = 0; i < len; i++) arr[i] = dv.getUint16(off + i * 2, true);
    off += align8(len * 2);
    return arr;
  };
  const readU8 = (len: number): Uint8Array => {
    const view = new Uint8Array(ab, base + off, len);
    off += align8(len);
    return view;
  };

  const modelIds = readF64(G);
  const makeIdx = readU32(G);
  const nameIdx = readU32(G);
  const rangeOffset = readU32(G + 1);
  const makeOffsets = readU32(M + 1);
  const sourceSetIdx = readU16(G);
  const reviewedMarketSetIdx = readU16(G);
  const rangeStart = readU16(R);
  const typeIdx = readU8(G);
  const groupPopularity = readU8(G);
  const rangeLen = readU8(R);

  return {
    sources: meta.sources,
    vehicleTypes: meta.vehicleTypes,
    makes: meta.makes,
    modelNames,
    sourceSets: meta.sourceSets,
    reviewedMarketSets: meta.reviewedMarketSets,
    makePopularity: Uint8Array.from(meta.makePopularity),
    groupCount: G,
    rangeCount: R,
    rowCount,
    modelIds,
    makeIdx,
    nameIdx,
    rangeOffset,
    makeOffsets,
    sourceSetIdx,
    reviewedMarketSetIdx,
    rangeStart,
    typeIdx,
    groupPopularity,
    rangeLen,
  };
}

/** Checks whether group `g` covers `year`. Most groups have 1–2 ranges. */
export function groupContainsYear(catalog: DecodedCatalog, g: number, year: number): boolean {
  const from = catalog.rangeOffset[g]!;
  const to = catalog.rangeOffset[g + 1]!;
  for (let r = from; r < to; r++) {
    const start = catalog.rangeStart[r]!;
    if (year < start) return false;
    if (year < start + catalog.rangeLen[r]!) return true;
  }
  return false;
}

/**
 * Lazily expands a decoded binary catalog back into the legacy `CompactData` tuple-array shape
 * for internal compatibility tests and scripts that read `data.models` directly.
 */
export function expandToCompactData(decoded: DecodedCatalog): CompactData {
  const sourceMasks = decoded.sourceSets.map((set) =>
    set.reduce((mask, index) => (index < 31 ? mask + 2 ** index : mask), 0),
  );
  const makeIds = decoded.makes.map((m) => m.make_id);
  const typeIds = decoded.vehicleTypes.map((t) => t.vehicle_type_id);

  interface ExpandedRow {
    year: number;
    makeId: number;
    modelId: number;
    nameIdx: number;
    typeId: number;
    sourceMask: number;
    rmSetIdx: number;
    popularity: number;
  }

  const expanded: ExpandedRow[] = new Array(decoded.rowCount);
  let out = 0;
  for (let g = 0; g < decoded.groupCount; g++) {
    const makeId = makeIds[decoded.makeIdx[g]!]!;
    const modelId = decoded.modelIds[g]!;
    const nameIdx = decoded.nameIdx[g]!;
    const typeId = typeIds[decoded.typeIdx[g]!]!;
    const sourceMask = sourceMasks[decoded.sourceSetIdx[g]!]!;
    const rmSetIdx = decoded.reviewedMarketSetIdx[g]!;
    const pop = decoded.groupPopularity[g]!;
    const rFrom = decoded.rangeOffset[g]!;
    const rTo = decoded.rangeOffset[g + 1]!;
    for (let r = rFrom; r < rTo; r++) {
      const start = decoded.rangeStart[r]!;
      const len = decoded.rangeLen[r]!;
      for (let k = 0; k < len; k++) {
        expanded[out++] = { year: start + k, makeId, modelId, nameIdx, typeId, sourceMask, rmSetIdx, popularity: pop };
      }
    }
  }

  expanded.sort(
    (a, b) =>
      a.year - b.year ||
      a.makeId - b.makeId ||
      a.nameIdx - b.nameIdx ||
      a.typeId - b.typeId,
  );

  const models: CompactData["models"] = new Array(expanded.length);
  const marketRows: number[] = [];
  const modelPopularity: number[] = [];
  const seenPopularity = new Set<string>();
  const normNames = decoded.modelNames.map((n) => n.trim().toLocaleUpperCase("en-US").replace(/\s+/g, " "));

  for (let i = 0; i < expanded.length; i++) {
    const row = expanded[i]!;
    models[i] = [row.year, row.makeId, row.modelId, row.nameIdx, row.typeId, row.sourceMask];
    if (row.rmSetIdx > 0) marketRows.push(i, row.rmSetIdx - 1);
    if (row.popularity > 0) {
      const pKey = `${row.makeId}\0${normNames[row.nameIdx]!}\0${row.typeId}`;
      if (!seenPopularity.has(pKey)) {
        seenPopularity.add(pKey);
        modelPopularity.push(i, row.popularity);
      }
    }
  }

  const makePopularity: number[] = [];
  for (let i = 0; i < decoded.makePopularity.length; i++) {
    const bucket = decoded.makePopularity[i]!;
    if (bucket > 0) makePopularity.push(i, bucket);
  }

  return {
    sources: decoded.sources,
    vehicleTypes: decoded.vehicleTypes,
    makes: decoded.makes,
    modelNames: decoded.modelNames,
    models,
    reviewedMarkets: { sets: decoded.reviewedMarketSets, steps: toReviewedSteps(marketRows) },
    popularity: { models: modelPopularity, makes: makePopularity },
  };
}
