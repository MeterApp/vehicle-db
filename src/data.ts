import { expandToCompactData, type CompactData } from "./catalog-binary";
import { getCatalogStore } from "./store";

export type { CompactData } from "./catalog-binary";

let _expanded: CompactData | undefined;

function expanded(): CompactData {
  if (!_expanded) _expanded = expandToCompactData(getCatalogStore().raw);
  return _expanded;
}

/**
 * Compatibility facade over the binary catalog store (`catalog.bin`).
 *
 * Production entry points (`index`, `picker`, `markets`, ...) read `CatalogStore` directly without
 * ever materializing the 235K-row `models` array; internal tests and export scripts that access
 * `data.models`, `data.reviewedMarkets`, or `data.popularity` trigger a lazy one-time expansion.
 */
const data: CompactData = {
  get sources() {
    return getCatalogStore().raw.sources;
  },
  get vehicleTypes() {
    return getCatalogStore().raw.vehicleTypes;
  },
  get makes() {
    return getCatalogStore().raw.makes;
  },
  get modelNames() {
    return getCatalogStore().raw.modelNames;
  },
  get models() {
    return expanded().models;
  },
  get reviewedMarkets() {
    return expanded().reviewedMarkets;
  },
  get popularity() {
    return expanded().popularity;
  },
};

export default data;
