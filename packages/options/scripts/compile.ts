// Turns the per-make files people edit (data/<make>.json) into the bundle the package ships, or says what is wrong.
import { lookKey, optionSlug } from "../src/keys";
import type { Availability, AxleSizes, OptionDesign, OptionEvidence, OptionKind, OptionRecord, OptionsData, OptionVehicle, PublishedOffer } from "../src/types";
import type { YearBasis } from "../src/year-basis";

/** The part of the core catalog a record is checked against (data/compact.json). */
export interface Catalog {
  makes: { make_id: number; make_name: string }[];
  modelNames: string[];
  /** [year, makeId, modelId, name index, vehicleTypeId, sources] */
  models: number[][];
}

export interface SourceWheel {
  design?: string; finish?: string; diameter: number; rearDiameter?: number; width?: number; rearWidth?: number; offset?: number; rearOffset?: number;
  tires?: AxleSizes; availability: Availability; trims?: string[]; package?: string; evidence: string[];
}
export interface SourceCaliper { design?: string; color: string; availability: Availability; trims?: string[]; package?: string; evidence: string[] }
export interface SourceRecord {
  id: string; models: string[]; years: [number, number]; market: string; yearBasis: YearBasis; complete?: OptionKind[];
  fitment?: { boltPattern?: string; centerBore?: number; thread?: string; minDiameter?: number; evidence: string[] };
  wheels?: SourceWheel[]; calipers?: SourceCaliper[];
}
export interface SourceFile {
  make: string;
  evidence: Record<string, { url: string; retrievedAt: string; note: string }>;
  designs: Record<string, { name: string; codes?: string[] }>;
  vehicles: SourceRecord[];
}

const KEYS = {
  file: ["make", "evidence", "designs", "vehicles"],
  evidence: ["url", "retrievedAt", "note"],
  design: ["name", "codes"],
  record: ["id", "models", "years", "market", "yearBasis", "complete", "fitment", "wheels", "calipers"],
  fitment: ["boltPattern", "centerBore", "thread", "minDiameter", "evidence"],
  wheel: ["design", "finish", "diameter", "rearDiameter", "width", "rearWidth", "offset", "rearOffset", "tires", "availability", "trims", "package", "evidence"],
  caliper: ["design", "color", "availability", "trims", "package", "evidence"],
};
const YEAR_BASES = ["model-year", "manufacture-year", "registration-year", "first-admission-year", "catalog-year"];
const AVAILABILITY = ["standard", "optional", "accessory"];
const KINDS = ["wheel", "caliper"];
/** `285/35R23`, `P225/65R17`, `LT275/70R18`, or a flotation size such as `35x12.50R17LT`. */
export const TIRE = /^(?:(?:P|LT)?\d{3}\/\d{2}(?:ZR|R)|\d{2}x\d{1,2}(?:\.\d{1,2})?R)(\d{2}(?:\.5)?)(?:LT|C)?$/;
const name = (text: string) => text.trim().toUpperCase().replace(/\s+/g, " ");

const between = (value: number | undefined, low: number, high: number) => value === undefined || (typeof value === "number" && value >= low && value <= high);

/** The catalog rows a record's model names mean, as runs of years that share a model ID. */
function vehicleRuns(record: SourceRecord, makeId: number, rows: Map<string, Set<number>>, fail: (why: string) => void): OptionVehicle[] {
  const [from, to] = record.years, runs: OptionVehicle[] = [], dated = new Set<number>();
  for (const modelName of record.models) {
    const open = new Map<number, OptionVehicle>();
    let found = false;
    for (let year = from; year <= to; year++) {
      for (const modelId of rows.get(`${year}:${makeId}:${name(modelName)}`) ?? []) {
        found = true;
        dated.add(year);
        const run = open.get(modelId);
        if (run && run.yearTo === year - 1) run.yearTo = year;
        else {
          const next = { makeId, modelId, modelName, yearFrom: year, yearTo: year };
          open.set(modelId, next);
          runs.push(next);
        }
      }
    }
    if (!found) fail(`no "${modelName}" in the catalog in ${from}-${to}`);
  }
  for (let year = from; year <= to; year++) if (!dated.has(year)) fail(`none of its models is in the catalog in ${year}`);
  return runs;
}

/** Compiles every make's file. Throws one error that lists every problem found. */
export function compile(files: { file: string; source: SourceFile }[], catalog: Catalog): OptionsData {
  const problems: string[] = [], out: OptionsData = { designs: [], evidence: [], records: [] };
  const makes = new Map(catalog.makes.map((make) => [name(make.make_name), make]));
  const rows = new Map<string, Set<number>>();
  for (const [year, makeId, modelId, label] of catalog.models) {
    const key = `${year}:${makeId}:${name(catalog.modelNames[label])}`;
    rows.set(key, (rows.get(key) ?? new Set()).add(modelId));
  }
  const taken = new Map<string, string>(), offerIds = new Set<string>(), recordIds = new Set<string>();

  for (const { file, source } of files) {
    const say = (where: string) => (why: string) => void problems.push(`${file}: ${where}: ${why}`);
    const known = (where: string, value: object, keys: string[]) => { for (const key of Object.keys(value)) if (!keys.includes(key)) say(where)(`unknown field "${key}"`); };
    known("file", source, KEYS.file);
    const make = makes.get(name(source.make ?? ""));
    if (!make) { say("file")(`no make "${source.make}" in the catalog`); continue; }
    const slug = optionSlug(source.make);
    if (file !== `${slug}.json`) say("file")(`must be named ${slug}.json`);

    const evidenceId = (id: string) => `${slug}:${id}`, usedEvidence = new Set<string>(), usedDesigns = new Set<string>();
    for (const [id, item] of Object.entries(source.evidence)) {
      const fail = say(`evidence ${id}`);
      known(`evidence ${id}`, item, KEYS.evidence);
      if (!/^https:\/\//.test(item.url ?? "")) fail("needs an https url");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(item.retrievedAt ?? "")) fail("needs a retrievedAt date");
      if (!item.note || item.note.length > 300) fail("needs a note of at most 300 characters");
      out.evidence.push({ id: evidenceId(id), url: item.url, retrievedAt: item.retrievedAt, note: item.note } satisfies OptionEvidence);
    }
    const designs = new Map<string, OptionDesign>();
    for (const [id, item] of Object.entries(source.designs)) {
      known(`design ${id}`, item, KEYS.design);
      const [kind, rest, ...more] = id.split(":");
      if (!KINDS.includes(kind) || !rest || more.length || rest !== optionSlug(rest)) { say(`design ${id}`)("its id must be wheel:<slug> or caliper:<slug>"); continue; }
      if (!item.name) say(`design ${id}`)("needs a name");
      const design: OptionDesign = { id: `${slug}:${id}`, kind: kind as OptionKind, makeId: make.make_id, makeName: make.make_name, name: item.name, ...(item.codes?.length && { codes: item.codes }) };
      designs.set(id, design);
      out.designs.push(design);
    }

    for (const record of source.vehicles) {
      const fail = say(record.id ?? "a vehicle without an id");
      known(record.id, record, KEYS.record);
      if (!new RegExp(`^${slug}:[a-z0-9-]+(?::[a-z0-9-]+)*$`).test(record.id ?? "")) fail(`its id must start with ${slug}: and use lower-case words`);
      if (recordIds.has(record.id)) fail("this id is used twice");
      recordIds.add(record.id);
      if (!/^[A-Z]{2}$/.test(record.market ?? "")) fail("needs one ISO 3166-1 alpha-2 market");
      if (!YEAR_BASES.includes(record.yearBasis)) fail("needs a yearBasis");
      if (!(record.years?.length === 2 && record.years[0] <= record.years[1])) { fail("needs years [from, to]"); continue; }
      if (!record.models?.length) { fail("needs at least one model"); continue; }

      const cite = (ids: string[] | undefined, what: string) => {
        if (!ids?.length) fail(`${what} names no evidence`);
        return (ids ?? []).map((id) => { if (!source.evidence[id]) fail(`${what} names evidence "${id}", which is not in the file`); usedEvidence.add(id); return evidenceId(id); });
      };
      const terms = (offer: SourceWheel | SourceCaliper, what: string) => {
        if (!AVAILABILITY.includes(offer.availability)) fail(`${what}: availability must be ${AVAILABILITY.join(", ")}`);
        if (offer.trims && !offer.trims.length) fail(`${what}: leave trims out instead of an empty list`);
        return { availability: offer.availability, ...(offer.trims?.length && { trims: offer.trims }), ...(offer.package && { package: offer.package }), evidenceIds: cite(offer.evidence, what) };
      };
      const designOf = (id: string | undefined, kind: OptionKind, what: string) => {
        if (id === undefined) return undefined;
        const design = designs.get(id);
        if (!design || design.kind !== kind) { fail(`${what} names design "${id}", which is not a ${kind} in the file`); return undefined; }
        usedDesigns.add(id);
        return design.id;
      };

      const offers: PublishedOffer[] = [];
      const add = (offer: PublishedOffer, what: string) => {
        if (offerIds.has(offer.id)) fail(`${what} is listed twice; merge its trims`);
        offerIds.add(offer.id);
        offers.push(offer);
      };
      for (const wheel of record.wheels ?? []) {
        const what = `the ${wheel.diameter}-inch ${wheel.design ?? "wheel"}`;
        known(`${record.id}: ${what}`, wheel, KEYS.wheel);
        const { design, evidence: _evidence, availability: _availability, trims: _trims, package: bundle, tires, ...sizes } = wheel;
        if (!between(wheel.diameter, 8, 26) || !between(wheel.rearDiameter, 8, 26)) fail(`${what}: diameter is in inches`);
        if (!between(wheel.width, 3, 16) || !between(wheel.rearWidth, 3, 16)) fail(`${what}: width is in inches`);
        if (!between(wheel.offset, -80, 150) || !between(wheel.rearOffset, -80, 150)) fail(`${what}: offset is in millimetres`);
        // A tire's own size names its rim, so a wrong pair of numbers shows here.
        for (const [axle, size, rim] of [["front", tires?.front, wheel.diameter], ["rear", tires?.rear, wheel.rearDiameter ?? wheel.diameter]] as const) {
          if (size === undefined) continue;
          const read = TIRE.exec(size);
          if (!read) fail(`${what}: write the ${axle} tire like 285/35R23, not "${size}"`);
          else if (Number(read[1]) !== rim) fail(`${what}: its ${axle} tire ${size} is for a ${read[1]}-inch rim`);
        }
        if (wheel.rearDiameter !== undefined && tires && !tires.rear) fail(`${what}: a different rear rim needs its own tire`);
        const designId = designOf(design, "wheel", what);
        const look = designId ? lookKey(designId, wheel.finish).slice(slug.length + 1) : "wheel:unnamed";
        add({ kind: "wheel", id: [record.id, look, `${wheel.diameter}${wheel.rearDiameter ? `-${wheel.rearDiameter}` : ""}`, wheel.availability, ...(bundle ? [optionSlug(bundle)] : [])].join("/"),
          ...(designId && { designId }), ...sizes, ...(tires && { tires }), ...terms(wheel, what) }, what);
      }
      for (const caliper of record.calipers ?? []) {
        const what = `the ${caliper.color} caliper`;
        known(`${record.id}: ${what}`, caliper, KEYS.caliper);
        if (!caliper.color || caliper.color !== caliper.color.toLowerCase()) fail(`${what}: color is lower case`);
        const designId = designOf(caliper.design, "caliper", what);
        add({ kind: "caliper", id: [record.id, designId ? lookKey(designId, caliper.color).slice(slug.length + 1) : `caliper:${optionSlug(caliper.color ?? "")}`, caliper.availability, ...(caliper.package ? [optionSlug(caliper.package)] : [])].join("/"),
          ...(designId && { designId }), color: caliper.color, ...terms(caliper, what) }, what);
      }

      const { evidence: fitmentEvidence, ...fitment } = record.fitment ?? { evidence: [] };
      if (record.fitment) {
        known(`${record.id}: fitment`, record.fitment, KEYS.fitment);
        if (fitment.boltPattern && !/^\d{1,2}x\d{2,3}(\.\d{1,2})?$/.test(fitment.boltPattern)) fail(`write the bolt pattern like 5x112, not "${fitment.boltPattern}"`);
        if (fitment.thread && !/^M\d{2}x\d(\.\d{1,2})?$/.test(fitment.thread)) fail(`write the thread like M14x1.5, not "${fitment.thread}"`);
        if (!between(fitment.centerBore, 40, 230)) fail("the centre bore is in millimetres");
        if (!Object.keys(fitment).length) fail("its fitment says nothing");
      }
      if (!offers.length && !record.fitment) fail("records nothing");

      const complete = record.complete ?? [];
      for (const kind of complete) {
        const own = offers.filter((offer) => offer.kind === kind);
        if (!KINDS.includes(kind)) fail(`complete lists "${kind}", which is not a kind`);
        else if (!own.some((offer) => offer.availability === "standard")) fail(`a complete ${kind} list has at least one standard ${kind}`);
        else if (kind === "wheel" && own.some((offer) => !offer.designId)) fail("a complete wheel list names every wheel's design");
      }

      const vehicles = vehicleRuns(record, make.make_id, rows, fail);
      for (const { modelId, yearFrom, yearTo, modelName } of vehicles) for (let year = yearFrom; year <= yearTo; year++) {
        const key = `${make.make_id}:${modelId}:${year}:${record.market}`, other = taken.get(key);
        if (other) fail(`${modelName} ${year} in ${record.market} is already in ${other}`);
        taken.set(key, record.id);
      }
      out.records.push({ id: record.id, vehicles, market: record.market, yearBasis: record.yearBasis, complete,
        ...(record.fitment && { fitment: { ...fitment, evidenceIds: cite(fitmentEvidence, "its fitment") } }), offers });
    }
    for (const id of Object.keys(source.evidence)) if (!usedEvidence.has(id)) say(`evidence ${id}`)("nothing cites it");
    for (const id of designs.keys()) if (!usedDesigns.has(id)) say(`design ${id}`)("no vehicle offers it");
  }
  if (problems.length) throw new Error(`${problems.length} problem${problems.length === 1 ? "" : "s"} in the option data:\n  ${problems.join("\n  ")}`);
  return out;
}
