import data from "./data";
import { lookKey } from "./keys";
import type {
  CaliperOffer, OptionCoverage, OptionDesign, OptionEvidence, OptionKind, OptionQuery, OptionRecord, OptionVehicle, PublishedOffer,
  VehicleOption, WheelFitment, WheelOffer,
} from "./types";

export { lookKey, optionSlug } from "./keys";
export type {
  Availability, AxleSizes, CaliperOffer, OptionCoverage, OptionDesign, OptionEvidence, OptionKind, OptionQuery, OptionScope,
  OptionVehicle, VehicleOption, WheelFitment, WheelOffer, YearBasis,
} from "./types";

const designs = new Map(data.designs.map((design) => [design.id, design]));
const evidence = new Map(data.evidence.map((item) => [item.id, item]));

/** Records by `makeId:modelId`, built on the first question. */
let index: Map<string, OptionRecord[]> | undefined;
function recordsFor({ year, makeId, modelId, market }: OptionQuery): OptionRecord[] {
  if (!index) {
    index = new Map();
    for (const record of data.records) {
      for (const key of new Set(record.vehicles.map((v) => `${v.makeId}:${v.modelId}`))) {
        const held = index.get(key);
        if (held) held.push(record);
        else index.set(key, [record]);
      }
    }
  }
  const wanted = market?.toUpperCase();
  return (index.get(`${makeId}:${modelId}`) ?? []).filter((record) =>
    (!wanted || record.market === wanted) &&
    record.vehicles.some((v) => v.makeId === makeId && v.modelId === modelId && v.yearFrom <= year && year <= v.yearTo));
}

function published(record: OptionRecord, { designId, ...offer }: PublishedOffer): VehicleOption {
  const { market, yearBasis } = record;
  const design = designId ? designs.get(designId) : undefined;
  const finish = offer.kind === "wheel" ? offer.finish : offer.color;
  return { ...offer, market, yearBasis, ...(design && { design, look: lookKey(design.id, finish) }) } as VehicleOption;
}

/**
 * Every wheel and caliper the sources show for a catalog vehicle in a year. An empty answer means nothing has been
 * recorded, not that the maker offers nothing; `getOptionCoverage` says which lists are complete.
 */
export function getVehicleOptions(query: OptionQuery & { kind?: OptionKind }): VehicleOption[] {
  return recordsFor(query).flatMap((record) =>
    record.offers.filter((offer) => !query.kind || offer.kind === query.kind).map((offer) => published(record, offer)));
}

/** The factory wheels recorded for a catalog vehicle in a year. */
export function getWheels(query: OptionQuery): WheelOffer[] {
  return getVehicleOptions({ ...query, kind: "wheel" }) as WheelOffer[];
}

/** The factory brake caliper colours recorded for a catalog vehicle in a year. */
export function getCalipers(query: OptionQuery): CaliperOffer[] {
  return getVehicleOptions({ ...query, kind: "caliper" }) as CaliperOffer[];
}

/** What a wheel needs to bolt on, one answer per market with a source. */
export function getWheelFitment(query: OptionQuery): WheelFitment[] {
  return recordsFor(query).flatMap(({ fitment, market, yearBasis }) => (fitment ? [{ ...fitment, market, yearBasis }] : []));
}

/** Which lists hold everything the maker offered, one answer per market on record. */
export function getOptionCoverage(query: OptionQuery): OptionCoverage[] {
  return recordsFor(query).map(({ complete, market, yearBasis }) => ({ complete: [...complete], market, yearBasis }));
}

/** Every catalog vehicle with a record, for backfills. */
export function listVehiclesWithOptions(filter: { market?: string; complete?: OptionKind } = {}): (OptionVehicle & { market: string })[] {
  const wanted = filter.market?.toUpperCase();
  return data.records
    .filter((record) => (!wanted || record.market === wanted) && (!filter.complete || record.complete.includes(filter.complete)))
    .flatMap(({ vehicles, market }) => vehicles.map((vehicle) => ({ ...vehicle, market })));
}

export function listDesigns(filter: { makeId?: number; kind?: OptionKind } = {}): OptionDesign[] {
  return data.designs.filter((d) => (filter.makeId === undefined || d.makeId === filter.makeId) && (!filter.kind || d.kind === filter.kind));
}

export function getDesign(id: string): OptionDesign | undefined {
  return designs.get(id);
}

/** The sources behind an offer or a fitment. */
export function getEvidence(ids: readonly string[]): OptionEvidence[] {
  return ids.flatMap((id) => evidence.get(id) ?? []);
}
