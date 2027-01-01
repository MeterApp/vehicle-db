/**
 * Reviewed model-line linkage and market offers: validation, compilation into src/market-data.ts, and the
 * work queue the backfill runs drain (docs/market-lines.md).
 *
 * Usage:
 *   npx tsx scripts/market-lines.ts build                       # validate and write src/market-data.ts
 *   npx tsx scripts/market-lines.ts check [make…]               # validate; with --evidence also against the UK register
 *   npx tsx scripts/market-lines.ts queue [--counts counts.json] [--limit 30]
 *   npx tsx scripts/market-lines.ts show <make> [--market GB] [--from 2000]
 *   npx tsx scripts/market-lines.ts propose <make>              # write a draft line file from the UK register
 *   npx tsx scripts/market-lines.ts adopt <make>                # link leftovers the UK descriptions file under one line
 *   npx tsx scripts/market-lines.ts measure [--market GB] [--from 2015] [--sample 50] [--seed 1]
 *
 * UK evidence (VEH0124 model descriptions beside each generic model) is read from --uk-dft-dir
 * (default .cache/uk-dft), downloaded there on first use and never committed.
 */
import crypto from "crypto";
import fs from "fs";
import path from "path";
import readline from "readline";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import { parseCsvLine } from "./catalog-types";
import { createMarketAnswerer, type MarketAnswer } from "../src/markets";
import type { MarketData } from "../src/market-data";
import type { IdentityGraph } from "../src/identity";

const ROOT = path.join(__dirname, "..");
export const LINES_DIRECTORY = path.join(ROOT, "data", "evidence", "market-lines");
export const OFFERS_PATH = path.join(ROOT, "data", "evidence", "market-offers.json");
const COMPACT_PATH = path.join(ROOT, "data", "compact.json");
const GRAPH_PATH = path.join(ROOT, "data", "identity", "catalog.json");
const OUTPUT_PATH = path.join(ROOT, "src", "market-data.ts");
export const UK_DFT_FILES = [
  "https://assets.publishing.service.gov.uk/media/69ef3c3a20a498c16734afd1/df_VEH0124_AM.csv",
  "https://assets.publishing.service.gov.uk/media/69ef3c8520a498c16734afd2/df_VEH0124_NZ.csv",
];
/** The UK register's make spellings that the catalog merges (scripts/build-db.ts MAKE_NAME_ALIASES). */
const UK_MAKE_ALIASES: Record<string, string> = { MERCEDES: "MERCEDES BENZ", "ROLLS ROYCE": "ROLLS ROYCE", "DONG FENG": "DONGFENG" };
const ROAD_TYPES = new Set([2, 3, 7]);

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

export interface LineRule {
  /** The line, named as the complete register of the reviewer's market files it (`3 SERIES`, `C CLASS`). */
  line: string;
  /** Regular expressions over the line key (upper case, words separated by one space); anchor them. */
  patterns?: string[];
  /** Exact names (compared by line key). They win over every pattern; a line's patterns win over own and unknown patterns. */
  names?: string[];
  /** Regular expressions over the line key that this line's patterns must not take. */
  exclude?: string[];
  note?: string;
}

export interface LineFile {
  /** The catalog make, as getMakes() spells it (compared by line key; spellings that differ only in punctuation are one make). */
  make: string;
  review: {
    /** Only `reviewed` files ship. A draft is work in progress. */
    state: "reviewed" | "draft";
    reviewedAt?: string;
    /** Model years in which `absent` may be answered; default every year. */
    years?: [number, number];
    note?: string;
  };
  lines: LineRule[];
  /**
   * Names reviewed as a line of their own (the register of the reviewer's market files them under their own
   * name, or not at all): exact names and anchored patterns over the line key.
   */
  own?: NameSet;
  /**
   * Names reviewed as not linkable: the register files them under another make (MINI under BMW in the EU
   * register) or they name no single line (`X REIHE`). They answer `unknown`, never `absent`.
   */
  unknown?: NameSet;
}

export interface NameSet {
  names?: string[];
  patterns?: string[];
  note?: string;
}

export interface OfferEvidence {
  url: string;
  retrievedAt: string;
  note: string;
}

export interface MarketOffer {
  id: string;
  make: string;
  /** Catalog model names (compared by line key), exactly; no line expansion. `*` is every model of the make. */
  models: string[];
  /**
   * Calendar years in which the seller offered it new there, inclusive. Compared with the catalog row's own year
   * without tolerance: a model year sold in its first calendar year is listed, one sold only the year before is not.
   */
  years: [number, number];
  markets: string[];
  seller: string;
  evidence: OfferEvidence[];
}

export interface Compact {
  sources: { source_id: string; year_to: number; markets?: string[]; row_markets?: boolean; complete_from?: number; complete_to?: number; complete_vehicle_type_ids?: number[] }[];
  makes: { make_id: number; make_name: string }[];
  modelNames: string[];
  models: [number, number, number, number, number, number][];
  reviewedMarkets: { sets: string[][]; rows?: number[]; steps?: number[] };
}

/** Upper case, accents dropped, anything but letters and digits a single space. */
export function lineKey(name: string): string {
  return name.normalize("NFKD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
}

export function makeSlug(name: string): string {
  return lineKey(name).toLowerCase().replace(/ /g, "-");
}

export function readLineFiles(directory = LINES_DIRECTORY): { file: string; content: LineFile }[] {
  if (!fs.existsSync(directory)) return [];
  return fs
    .readdirSync(directory)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => ({ file: path.join(directory, name), content: JSON.parse(fs.readFileSync(path.join(directory, name), "utf8")) as LineFile }));
}

export function readOffers(file = OFFERS_PATH): MarketOffer[] {
  if (!fs.existsSync(file)) return [];
  return (JSON.parse(fs.readFileSync(file, "utf8")) as { offers: MarketOffer[] }).offers;
}

// ---------------------------------------------------------------------------
// Assignment and validation
// ---------------------------------------------------------------------------

export interface Assignment {
  /** Line key of each assigned catalog name → its line. */
  lineOf: Map<string, string>;
  /** Line keys reviewed as their own line. */
  own: Set<string>;
  /** Line keys reviewed as not linkable: they answer `unknown`. */
  unknown: Set<string>;
  errors: string[];
  warnings: string[];
}

/**
 * Assign the catalog names of a make (as line keys) to the lines of a line file: an exact name first, then a
 * pattern. A name two lines claim is an error, so a file cannot ship until the reviewer has decided it.
 */
export function assignLines(file: LineFile, keys: readonly string[]): Assignment {
  const errors: string[] = [];
  const warnings: string[] = [];
  const lineOf = new Map<string, string>();
  const seen = new Set<string>();
  const compiled = file.lines.map((rule) => {
    if (!rule.line?.trim()) errors.push("a line without a name");
    if (seen.has(lineKey(rule.line))) errors.push(`line ${rule.line} is declared twice`);
    seen.add(lineKey(rule.line));
    const regex = (source: string) => {
      try {
        return new RegExp(source);
      } catch (error) {
        errors.push(`line ${rule.line}: invalid pattern ${source}: ${(error as Error).message}`);
        return /(?!)/;
      }
    };
    return { rule, patterns: (rule.patterns ?? []).map(regex), exclude: (rule.exclude ?? []).map(regex), names: new Set((rule.names ?? []).map(lineKey)) };
  });
  const keySet = new Set(keys);
  const named = new Map<string, string>();
  for (const { rule, names } of compiled) {
    for (const name of names) {
      if (!keySet.has(name)) errors.push(`line ${rule.line}: name ${name} is not a catalog model of ${file.make}`);
      const other = named.get(name);
      if (other && other !== rule.line) errors.push(`${name} is named by ${other} and ${rule.line}`);
      named.set(name, rule.line);
    }
  }
  const sets = (["own", "unknown"] as const).map((kind) => {
    const names = new Set((file[kind]?.names ?? []).map(lineKey));
    const patterns = (file[kind]?.patterns ?? []).map((source) => {
      try {
        return new RegExp(source);
      } catch (error) {
        errors.push(`${kind}: invalid pattern ${source}: ${(error as Error).message}`);
        return /(?!)/;
      }
    });
    for (const name of names) {
      if (!keySet.has(name)) errors.push(`${kind}: name ${name} is not a catalog model of ${file.make}`);
      if (named.has(name)) errors.push(`${name} is named by ${named.get(name)} and listed in ${kind}`);
    }
    return { kind, names, patterns, found: new Set<string>() };
  });
  const [ownSet, unknownSet] = sets;
  for (const set of sets) for (const name of set.names) if (sets.some((other) => other !== set && other.names.has(name))) errors.push(`${name} is listed in own and unknown`);
  for (const key of keys) {
    const explicit = named.get(key);
    if (explicit) {
      lineOf.set(key, explicit);
      continue;
    }
    const listed = sets.find((set) => set.names.has(key));
    if (listed) {
      listed.found.add(key);
      continue;
    }
    // A line's pattern wins over an own or unknown pattern, which are the fallbacks.
    const matching = compiled.filter(({ patterns, exclude }) => patterns.some((p) => p.test(key)) && !exclude.some((p) => p.test(key)));
    const patterned = sets.filter((set) => set.patterns.some((p) => p.test(key)));
    if (matching.length > 1) errors.push(`${key} matches ${matching.map((m) => m.rule.line).join(" and ")}`);
    else if (matching.length === 1) lineOf.set(key, matching[0].rule.line);
    else if (patterned.length > 1) errors.push(`${key} matches own and unknown patterns`);
    else if (patterned.length === 1) patterned[0].found.add(key);
  }
  const own = ownSet.found;
  const unknown = unknownSet.found;
  for (const { rule } of compiled) {
    if (![...lineOf.values()].includes(rule.line)) warnings.push(`line ${rule.line} takes no catalog name`);
  }
  return { lineOf, own, unknown, errors, warnings };
}

export function validateLineFile(file: LineFile, makesByKey: Map<string, number[]>): string[] {
  const errors: string[] = [];
  if (!file.make || !makesByKey.has(lineKey(file.make))) errors.push(`make ${file.make} is not in the catalog`);
  if (!["reviewed", "draft"].includes(file.review?.state)) errors.push("review.state must be reviewed or draft");
  if (file.review?.state === "reviewed" && !/^\d{4}-\d{2}-\d{2}$/.test(file.review.reviewedAt ?? "")) errors.push("a reviewed file needs review.reviewedAt (YYYY-MM-DD)");
  const years = file.review?.years;
  if (years && (years.length !== 2 || !years.every(Number.isInteger) || years[0] > years[1])) errors.push("review.years must be [from, to]");
  if (!Array.isArray(file.lines)) errors.push("lines must be an array");
  return errors;
}

export function validateOffer(offer: MarketOffer, makesByKey: Map<string, number[]>, namesOfMake: (makeIds: number[]) => Set<string>): string[] {
  const errors: string[] = [];
  const at = `offer ${offer.id}`;
  if (!/^[a-z0-9-]+$/.test(offer.id ?? "")) errors.push(`${at}: id must be lower-case kebab`);
  const makeIds = makesByKey.get(lineKey(offer.make ?? ""));
  if (!makeIds) errors.push(`${at}: make ${offer.make} is not in the catalog`);
  else {
    const names = namesOfMake(makeIds);
    for (const model of offer.models ?? []) if (model !== "*" && !names.has(lineKey(model))) errors.push(`${at}: model ${model} is not a catalog model of ${offer.make}`);
  }
  if (!offer.models?.length) errors.push(`${at}: no models`);
  if (!Array.isArray(offer.years) || offer.years.length !== 2 || offer.years[0] > offer.years[1]) errors.push(`${at}: years must be [from, to]`);
  if (!offer.markets?.length || offer.markets.some((m) => !/^[A-Z]{2}$/.test(m))) errors.push(`${at}: markets must be ISO 3166-1 alpha-2 codes`);
  if (!offer.seller) errors.push(`${at}: no seller`);
  if (!offer.evidence?.length) errors.push(`${at}: no evidence`);
  for (const evidence of offer.evidence ?? []) {
    if (!/^https:\/\//.test(evidence.url)) errors.push(`${at}: evidence URL must be https`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(evidence.retrievedAt)) errors.push(`${at}: evidence needs retrievedAt`);
    if (!evidence.note) errors.push(`${at}: evidence needs a note`);
  }
  return errors;
}

// ---------------------------------------------------------------------------
// Compilation
// ---------------------------------------------------------------------------

export function catalogIndex(compact: Compact) {
  const makesByKey = new Map<string, number[]>();
  for (const make of compact.makes) {
    const key = lineKey(make.make_name);
    makesByKey.set(key, [...(makesByKey.get(key) ?? []), make.make_id]);
  }
  const namesByMake = new Map<number, Set<number>>();
  for (const row of compact.models) {
    const set = namesByMake.get(row[1]) ?? new Set<number>();
    set.add(row[3]);
    namesByMake.set(row[1], set);
  }
  const namesOfMake = (makeIds: number[]) => new Set(makeIds.flatMap((id) => [...(namesByMake.get(id) ?? [])].map((n) => lineKey(compact.modelNames[n]))));
  return { makesByKey, namesByMake, namesOfMake };
}

/**
 * Compile line files and offers into the bundled market data. With `includeDrafts`, draft files are compiled
 * as if reviewed (the review tool uses this to show what a draft would answer); a build never does.
 */
export function compileMarketData(compact: Compact, files: { file: string; content: LineFile }[], offers: MarketOffer[], includeDrafts = false): { data: MarketData; errors: string[]; warnings: string[] } {
  const { makesByKey, namesByMake, namesOfMake } = catalogIndex(compact);
  const errors: string[] = [];
  const warnings: string[] = [];
  const reviewedMakes: MarketData["reviewedMakes"] = [];
  const lines: MarketData["lines"] = [];
  const pending: MarketData["pending"] = [];
  const claimed = new Map<string, string>();
  for (const { file, content } of files) {
    const at = path.basename(file);
    const fileErrors = validateLineFile(content, makesByKey);
    if (path.basename(file, ".json") !== makeSlug(content.make ?? "")) fileErrors.push(`file name must be ${makeSlug(content.make ?? "")}.json`);
    errors.push(...fileErrors.map((e) => `${at}: ${e}`));
    if (fileErrors.length) continue;
    const makeKey = lineKey(content.make);
    if (claimed.has(makeKey)) errors.push(`${at}: make ${content.make} is also reviewed in ${claimed.get(makeKey)}`);
    claimed.set(makeKey, at);
    const makeIds = makesByKey.get(makeKey)!;
    const keys = [...namesOfMake(makeIds)];
    const assignment = assignLines(content, keys);
    errors.push(...assignment.errors.map((e) => `${at}: ${e}`));
    warnings.push(...assignment.warnings.map((w) => `${at}: ${w}`));
    if (content.review.state !== "reviewed" && !includeDrafts) continue;
    const [from, to] = content.review.years ?? [1900, 2100];
    // A name with a car, MPV or truck row in the reviewed years that the file neither links nor lists as its
    // own line was added after the review: it answers `unknown` until a run reviews it.
    const roadNames = new Set(compact.models.filter((r) => makeIds.includes(r[1]) && ROAD_TYPES.has(r[4]) && r[0] >= from && r[0] <= to).map((r) => lineKey(compact.modelNames[r[3]])));
    const unreviewed = new Set([...roadNames].filter((key) => !assignment.lineOf.has(key) && !assignment.own.has(key) && !assignment.unknown.has(key)));
    if (unreviewed.size) warnings.push(`${at}: ${unreviewed.size} names not reviewed yet (answer unknown): ${[...unreviewed].slice(0, 8).join(", ")}${unreviewed.size > 8 ? ", …" : ""}`);
    for (const makeId of makeIds) {
      reviewedMakes.push([makeId, from, to, content.review.reviewedAt ?? "draft"]);
      const pendingNames = [...(namesByMake.get(makeId) ?? [])].filter((n) => unreviewed.has(lineKey(compact.modelNames[n])) || assignment.unknown.has(lineKey(compact.modelNames[n]))).sort((a, b) => a - b);
      if (pendingNames.length) pending.push([makeId, ...pendingNames]);
      const groups = new Map<string, number[]>();
      for (const index of [...(namesByMake.get(makeId) ?? [])].sort((a, b) => a - b)) {
        const line = assignment.lineOf.get(lineKey(compact.modelNames[index]));
        if (!line) continue;
        groups.set(line, [...(groups.get(line) ?? []), index]);
      }
      for (const names of groups.values()) if (names.length > 1) lines.push([makeId, ...names]);
    }
  }
  const compiledOffers: MarketData["offers"] = [];
  const offerIds = new Set<string>();
  for (const offer of offers) {
    const offerErrors = validateOffer(offer, makesByKey, namesOfMake);
    if (offerIds.has(offer.id)) offerErrors.push(`offer ${offer.id}: duplicate id`);
    offerIds.add(offer.id);
    errors.push(...offerErrors);
    if (offerErrors.length) continue;
    const wanted = new Set(offer.models.map(lineKey));
    const every = offer.models.includes("*");
    for (const makeId of makesByKey.get(lineKey(offer.make))!) {
      const names = [...(namesByMake.get(makeId) ?? [])].filter((n) => every || wanted.has(lineKey(compact.modelNames[n]))).sort((a, b) => a - b);
      if (names.length) compiledOffers.push([offer.id, makeId, offer.years[0], offer.years[1], [...offer.markets].sort().join(","), ...names]);
    }
  }
  reviewedMakes.sort((a, b) => a[0] - b[0]);
  lines.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  pending.sort((a, b) => a[0] - b[0]);
  const body = { reviewedMakes, lines, pending, offers: compiledOffers };
  const revision = crypto.createHash("sha256").update(JSON.stringify(body)).digest("hex").slice(0, 12);
  return { data: { revision, ...body }, errors, warnings };
}

export function writeMarketData(data: MarketData, output = OUTPUT_PATH): void {
  fs.writeFileSync(
    output,
    `// Generated by scripts/market-lines.ts build from data/evidence/market-lines/ and data/evidence/market-offers.json. Do not edit.
/**
 * \`reviewedMakes\`: [makeId, yearFrom, yearTo, reviewedAt] for makes whose model-line linkage is reviewed.
 * \`lines\`: [makeId, ...indexes into modelNames] for each reviewed line with more than one name.
 * \`pending\`: [makeId, ...indexes into modelNames] for names of a reviewed make that never answer absent: reviewed as
 *   not linkable, or added after the review.
 * \`offers\`: [id, makeId, yearFrom, yearTo, "comma,separated,markets", ...indexes into modelNames].
 */
export interface MarketData {
  revision: string;
  reviewedMakes: [number, number, number, string][];
  lines: number[][];
  pending: number[][];
  offers: [string, number, number, number, string, ...number[]][];
}
const marketData: MarketData = ${JSON.stringify(data)};
export default marketData;
`,
  );
}

export function loadCompact(): Compact {
  return JSON.parse(fs.readFileSync(COMPACT_PATH, "utf8")) as Compact;
}

function loadGraph(): IdentityGraph {
  return JSON.parse(fs.readFileSync(GRAPH_PATH, "utf8")) as IdentityGraph;
}

// ---------------------------------------------------------------------------
// UK register evidence
// ---------------------------------------------------------------------------

export interface UkGeneric {
  /** Line key of the generic model without the make (`3 SERIES`). */
  generic: string;
  bodyTypes: Set<string>;
  years: Set<number>;
  /** Model description (line key) → years of manufacture. */
  descriptions: Map<string, Set<number>>;
}

async function ensureUkFiles(directory: string): Promise<string[]> {
  fs.mkdirSync(directory, { recursive: true });
  const files: string[] = [];
  for (const url of UK_DFT_FILES) {
    const file = path.join(directory, path.basename(url));
    if (!fs.existsSync(file)) {
      console.error(`Downloading ${url}`);
      const response = await fetch(url);
      if (!response.ok || !response.body) throw new Error(`HTTP ${response.status} for ${url}`);
      await pipeline(Readable.fromWeb(response.body as never), fs.createWriteStream(file));
    }
    files.push(file);
  }
  return files;
}

/** The UK register's generic models and model descriptions of one make (any UK spelling of it). */
export async function readUkMake(makeName: string, directory: string): Promise<Map<string, UkGeneric>> {
  const wanted = lineKey(makeName);
  const generics = new Map<string, UkGeneric>();
  for (const file of await ensureUkFiles(directory)) {
    const input = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
    let header = true;
    for await (const line of input) {
      if (header) {
        header = false;
        continue;
      }
      // Cheap filter before parsing: the make is the second column.
      const comma = line.indexOf(",");
      const ukMakeRaw = line.slice(comma + 1, line.indexOf(",", comma + 1)).replace(/"/g, "");
      const ukMake = lineKey(ukMakeRaw);
      if ((UK_MAKE_ALIASES[ukMake] ?? ukMake) !== wanted) continue;
      const [bodyType, , genericModel, description, firstUsed, manufactured] = parseCsvLine(line);
      const year = Number(manufactured) >= 1900 ? Number(manufactured) : Number(firstUsed);
      let generic = lineKey(genericModel);
      if (generic.startsWith(`${ukMake} `)) generic = generic.slice(ukMake.length + 1);
      if (!generic || generic === "MODEL MISSING") continue;
      const entry = generics.get(generic) ?? { generic, bodyTypes: new Set(), years: new Set(), descriptions: new Map() };
      entry.bodyTypes.add(bodyType);
      if (Number.isInteger(year)) entry.years.add(year);
      const key = lineKey(description);
      const years = entry.descriptions.get(key) ?? new Set<number>();
      if (Number.isInteger(year)) years.add(year);
      entry.descriptions.set(key, years);
      generics.set(generic, entry);
    }
  }
  return generics;
}

export interface DescriptionEvidence {
  generics: string[];
  /** The compacted words of the catalog name that matched the start of a model description. */
  prefix: string;
  example: string;
}

/**
 * The UK generic models under which the register files a catalog name: the longest run of the name's first
 * words (spaces ignored, two characters at least) that starts a model description or is the generic itself.
 */
export function describeIndex(generics: Map<string, UkGeneric>) {
  const prefixes = new Map<string, Map<string, string>>();
  const add = (prefix: string, generic: string, example: string) => {
    const map = prefixes.get(prefix) ?? new Map<string, string>();
    if (!map.has(generic)) map.set(generic, example);
    prefixes.set(prefix, map);
  };
  for (const { generic, descriptions } of generics.values()) {
    add(generic.replace(/ /g, ""), generic, generic);
    for (const description of descriptions.keys()) {
      let acc = "";
      for (const word of description.split(" ")) {
        acc += word;
        add(acc, generic, description);
      }
    }
  }
  return (name: string): DescriptionEvidence | null => {
    const words = lineKey(name).split(" ");
    for (let k = words.length; k >= 1; k--) {
      const prefix = words.slice(0, k).join("");
      if (prefix.length < 2) break;
      const found = prefixes.get(prefix);
      if (found) return { generics: [...found.keys()].sort(), prefix, example: [...found.values()][0] };
    }
    return null;
  };
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

function argument(args: string[], flag: string): string | undefined {
  const at = args.indexOf(flag);
  return at >= 0 ? args[at + 1] : undefined;
}

function buildCommand(): void {
  const { data, errors, warnings } = compileMarketData(loadCompact(), readLineFiles(), readOffers());
  for (const warning of warnings) console.warn(`warning: ${warning}`);
  if (errors.length) throw new Error(`Market data is invalid:\n  ${errors.join("\n  ")}`);
  writeMarketData(data);
  const size = fs.statSync(OUTPUT_PATH).size;
  console.log(`Market data: ${data.reviewedMakes.length} reviewed make records, ${data.lines.length} lines, ${data.offers.length} offers (${size.toLocaleString()} bytes)`);
}

function answererFor(compact: Compact, includeDrafts: boolean) {
  const { data, errors } = compileMarketData(compact, readLineFiles(), readOffers(), includeDrafts);
  if (errors.length) console.error(`errors:\n  ${errors.join("\n  ")}`);
  return createMarketAnswerer(compact, data, loadGraph());
}

function makeRows(compact: Compact, makeName: string) {
  const ids = new Set(catalogIndex(compact).makesByKey.get(lineKey(makeName)) ?? []);
  if (!ids.size) throw new Error(`No catalog make ${makeName}`);
  return compact.models.filter((r) => ids.has(r[1]));
}

const short = (sourceId: string) => sourceId.split("-")[0];

async function showCommand(args: string[]): Promise<void> {
  const make = args[0];
  const market = argument(args, "--market") ?? "GB";
  const from = Number(argument(args, "--from") ?? 2000);
  const directory = argument(args, "--uk-dft-dir") ?? path.join(ROOT, ".cache", "uk-dft");
  const compact = loadCompact();
  const rows = makeRows(compact, make);
  const files = readLineFiles().filter((f) => lineKey(f.content.make) === lineKey(make));
  const file = files[0]?.content;
  const keys = [...new Set(rows.map((r) => lineKey(compact.modelNames[r[3]])))];
  const assignment = file ? assignLines(file, keys) : { lineOf: new Map<string, string>(), own: new Set<string>(), unknown: new Set<string>(), errors: [], warnings: [] };
  for (const error of assignment.errors) console.log(`ERROR ${error}`);
  for (const warning of assignment.warnings) console.log(`warning ${warning}`);

  const uk = market === "GB" ? await readUkMake(make, directory) : new Map<string, UkGeneric>();
  const describe = describeIndex(uk);
  const genericLines = file ? assignLines(file, [...new Set([...keys, ...uk.keys()])]).lineOf : new Map<string, string>();
  console.log(`\n# ${make}: ${keys.length} catalog names, ${uk.size} UK generic models, line file: ${file ? `${file.review.state}, ${file.lines.length} lines` : "none"}`);

  if (uk.size) {
    console.log(`\n## UK generic models (years of manufacture ≥ ${from}) and the line each is in`);
    for (const generic of [...uk.values()].filter((g) => [...g.years].some((y) => y >= from)).sort((a, b) => (a.generic < b.generic ? -1 : 1))) {
      const years = [...generic.years].filter((y) => y >= from);
      const line = genericLines.get(generic.generic) ?? (assignment.own.has(generic.generic) ? "(own)" : "(no line)");
      const sample = [...generic.descriptions.keys()].slice(0, 3).join(" | ");
      console.log(`  ${generic.generic.padEnd(28)} ${Math.min(...years)}-${Math.max(...years)}  ${[...generic.bodyTypes].join("/")}  → ${line}   e.g. ${sample}`);
    }
    console.log(`\n## Names with a car, MPV or truck row from ${from} whose UK description evidence disagrees with their line`);
    let disagreements = 0;
    const roadKeys = new Set(rows.filter((r) => r[0] >= from && ROAD_TYPES.has(r[4])).map((r) => lineKey(compact.modelNames[r[3]])));
    for (const key of keys.sort()) {
      if (!roadKeys.has(key)) continue;
      const evidence = describe(key);
      if (!evidence) continue;
      const evidenceLines = [...new Set(evidence.generics.map((g) => genericLines.get(g) ?? `(${g}: no line)`))];
      const line = assignment.lineOf.get(key);
      if (evidenceLines.length === 1 && evidenceLines[0] === line) continue;
      disagreements++;
      console.log(`  ${key.padEnd(34)} line ${line ?? "(none)"}; UK files ${evidence.prefix} under ${evidence.generics.join(", ")} (e.g. ${evidence.example})`);
    }
    if (!disagreements) console.log("  none");
  }

  console.log(`\n## Names with a car, MPV or truck row from ${from} in no line and not reviewed as their own line`);
  const unassigned = new Map<string, { years: Set<number>; sources: Set<string> }>();
  for (const row of rows) {
    if (row[0] < from || !ROAD_TYPES.has(row[4])) continue;
    const key = lineKey(compact.modelNames[row[3]]);
    if (assignment.lineOf.has(key) || assignment.own.has(key) || assignment.unknown.has(key)) continue;
    const entry = unassigned.get(key) ?? { years: new Set(), sources: new Set() };
    entry.years.add(row[0]);
    compact.sources.forEach((s, i) => (row[5] & 2 ** i ? entry.sources.add(short(s.source_id)) : undefined));
    unassigned.set(key, entry);
  }
  for (const [key, entry] of [...unassigned].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const years = [...entry.years];
    const evidence = describe(key);
    console.log(`  ${key.padEnd(34)} ${Math.min(...years)}-${Math.max(...years)}  ${[...entry.sources].join(",")}${evidence ? `   UK: ${evidence.prefix} under ${evidence.generics.join(", ")}` : ""}`);
  }
  console.log(`  ${unassigned.size} names`);

  const answerer = answererFor(compact, true);
  console.log(`\n## Names that would answer absent in ${market} (car, MPV, truck rows from ${from}): read every one`);
  const absent = new Map<string, { years: Set<number>; sources: Set<string> }>();
  for (const row of rows) {
    if (row[0] < from || !ROAD_TYPES.has(row[4])) continue;
    const result = answerer.answer({ makeId: row[1], modelId: row[2], year: row[0], markets: [market] })?.[0];
    if (result?.answer !== "absent") continue;
    const name = compact.modelNames[row[3]];
    const entry = absent.get(name) ?? { years: new Set(), sources: new Set() };
    entry.years.add(row[0]);
    compact.sources.forEach((s, i) => (row[5] & 2 ** i ? entry.sources.add(short(s.source_id)) : undefined));
    absent.set(name, entry);
  }
  for (const [name, entry] of [...absent].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const years = [...entry.years];
    const evidence = describe(name);
    console.log(`  ${name.padEnd(34)} ${Math.min(...years)}-${Math.max(...years)}  ${[...entry.sources].join(",")}${evidence ? `   UK? ${evidence.prefix} under ${evidence.generics.join(", ")}` : ""}${assignment.lineOf.get(lineKey(name)) ? `  [line ${assignment.lineOf.get(lineKey(name))}]` : ""}`);
  }
  console.log(`  ${absent.size} names`);
}

async function proposeCommand(args: string[]): Promise<void> {
  const make = args[0];
  const directory = argument(args, "--uk-dft-dir") ?? path.join(ROOT, ".cache", "uk-dft");
  const compact = loadCompact();
  const rows = makeRows(compact, make);
  const catalogMake = compact.makes.find((m) => lineKey(m.make_name) === lineKey(make))!.make_name;
  const target = path.join(LINES_DIRECTORY, `${makeSlug(catalogMake)}.json`);
  if (fs.existsSync(target)) throw new Error(`${target} exists; edit it instead`);
  const uk = await readUkMake(make, directory);
  const describe = describeIndex(uk);
  const keys = [...new Set(rows.map((r) => lineKey(compact.modelNames[r[3]])))].sort();
  const byGeneric = new Map<string, string[]>();
  const ambiguous: string[] = [];
  for (const key of keys) {
    const evidence = describe(key);
    if (!evidence) continue;
    if (evidence.generics.length === 1) byGeneric.set(evidence.generics[0], [...(byGeneric.get(evidence.generics[0]) ?? []), key]);
    else ambiguous.push(`${key}: ${evidence.generics.join(", ")}`);
  }
  const lines: LineRule[] = [...byGeneric]
    .filter(([generic, names]) => names.some((n) => n !== generic))
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([generic, names]) => ({ line: generic, names }));
  const file: LineFile = { make: catalogMake, review: { state: "draft", note: `Proposed from UK model descriptions. Ambiguous: ${ambiguous.join("; ") || "none"}` }, lines };
  fs.mkdirSync(LINES_DIRECTORY, { recursive: true });
  fs.writeFileSync(target, `${JSON.stringify(file, null, 2)}\n`);
  console.log(`Wrote ${target}: ${lines.length} lines; ${ambiguous.length} ambiguous names`);
}

/**
 * Link the names a line file leaves unassigned to a line when the UK register's model descriptions file them
 * under generic models that all belong to that one line. Prints every adoption for the reviewer to read.
 */
async function adoptCommand(args: string[]): Promise<void> {
  const make = args[0];
  const directory = argument(args, "--uk-dft-dir") ?? path.join(ROOT, ".cache", "uk-dft");
  const from = Number(argument(args, "--from") ?? 2000);
  const compact = loadCompact();
  const rows = makeRows(compact, make);
  const entry = readLineFiles().find((f) => lineKey(f.content.make) === lineKey(make));
  if (!entry) throw new Error(`No line file for ${make}`);
  const keys = [...new Set(rows.map((r) => lineKey(compact.modelNames[r[3]])))];
  const assignment = assignLines(entry.content, keys);
  if (assignment.errors.length) throw new Error(assignment.errors.join("\n"));
  const uk = await readUkMake(make, directory);
  const describe = describeIndex(uk);
  // The UK generic models take the same rules, so a description filed under one names its line.
  const genericLines = assignLines(entry.content, [...new Set([...keys, ...uk.keys()])]).lineOf;
  const roadKeys = new Set(rows.filter((r) => r[0] >= from && ROAD_TYPES.has(r[4])).map((r) => lineKey(compact.modelNames[r[3]])));
  let adopted = 0;
  for (const key of [...roadKeys].sort()) {
    if (assignment.lineOf.has(key) || assignment.own.has(key) || assignment.unknown.has(key)) continue;
    const evidence = describe(key);
    if (!evidence) continue;
    const lines = [...new Set(evidence.generics.map((g) => genericLines.get(g)))];
    if (lines.length !== 1 || !lines[0]) continue;
    const rule = entry.content.lines.find((l) => l.line === lines[0])!;
    rule.names = [...(rule.names ?? []), key];
    adopted++;
    console.log(`  ${key.padEnd(34)} → ${lines[0]}  (UK files ${evidence.prefix} under ${evidence.generics.join(", ")}, e.g. ${evidence.example})`);
  }
  fs.writeFileSync(entry.file, `${JSON.stringify(entry.content, null, 2)}\n`);
  console.log(`Adopted ${adopted} names into ${path.basename(entry.file)}`);
}

function queueCommand(args: string[]): void {
  const compact = loadCompact();
  const countsFile = argument(args, "--counts");
  const limit = Number(argument(args, "--limit") ?? 30);
  const reviewed = new Set(readLineFiles().filter((f) => f.content.review.state === "reviewed").map((f) => lineKey(f.content.make)));
  const drafts = new Set(readLineFiles().filter((f) => f.content.review.state === "draft").map((f) => lineKey(f.content.make)));
  const weight = new Map<string, number>();
  const names = new Map<string, Set<number>>();
  const makeName = new Map(compact.makes.map((m) => [m.make_id, m.make_name]));
  for (const row of compact.models) {
    if (!ROAD_TYPES.has(row[4]) || row[0] < 2000) continue;
    const key = lineKey(makeName.get(row[1]) ?? "");
    weight.set(key, (weight.get(key) ?? 0) + 1);
    names.set(key, (names.get(key) ?? new Set()).add(row[3]));
  }
  let order = [...weight.keys()];
  const counts = countsFile ? (JSON.parse(fs.readFileSync(countsFile, "utf8")) as Record<string, number>) : undefined;
  const score = (key: string) => (counts ? Object.entries(counts).filter(([k]) => lineKey(k) === key).reduce((s, [, v]) => s + v, 0) : weight.get(key) ?? 0);
  order = order.filter((key) => !reviewed.has(key)).sort((a, b) => score(b) - score(a) || (a < b ? -1 : 1));
  console.log(`make\t${counts ? "requests\t" : ""}rows\tnames\tstate`);
  for (const key of order.slice(0, limit)) {
    console.log(`${key}\t${counts ? `${score(key)}\t` : ""}${weight.get(key)}\t${names.get(key)?.size ?? 0}\t${drafts.has(key) ? "draft" : "unreviewed"}`);
  }
  console.log(`${order.length} makes unreviewed; ${reviewed.size} reviewed`);
}

function checkCommand(args: string[]): void {
  const wanted = new Set(args.filter((a) => !a.startsWith("--")).map(lineKey));
  const files = readLineFiles().filter((f) => !wanted.size || wanted.has(lineKey(f.content.make)));
  const { errors, warnings } = compileMarketData(loadCompact(), files, wanted.size ? [] : readOffers(), true);
  for (const warning of warnings) console.warn(`warning: ${warning}`);
  if (errors.length) throw new Error(`Invalid:\n  ${errors.join("\n  ")}`);
  console.log(`${files.length} line files${wanted.size ? "" : " and the offers"} valid`);
}

/** A small seeded generator, so a measurement's sample can be repeated. */
function random(seed: number) {
  let state = seed >>> 0 || 1;
  return () => ((state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

function measureCommand(args: string[]): void {
  const market = argument(args, "--market") ?? "GB";
  const from = Number(argument(args, "--from") ?? 2015);
  const sample = Number(argument(args, "--sample") ?? 50);
  const next = random(Number(argument(args, "--seed") ?? 1));
  const compact = loadCompact();
  const answerer = answererFor(compact, false);
  const { data } = compileMarketData(compact, readLineFiles(), readOffers());
  const reviewed = new Set(data.reviewedMakes.map(([id]) => id));
  const makeName = new Map(compact.makes.map((m) => [m.make_id, m.make_name]));
  const marketSources = compact.sources.map((s, i) => ((s.markets ?? []).includes(market) ? 2 ** i : 0)).reduce((a, b) => a | b, 0);
  const complete = compact.sources.filter((s) => (s.markets ?? []).includes(market) && s.complete_from !== undefined);
  const byKey = new Map<string, (typeof compact.models)[number][]>();
  for (const row of compact.models) byKey.set(`${row[1]}:${row[2]}`, [...(byKey.get(`${row[1]}:${row[2]}`) ?? []), row]);
  // Today: the row's own sources, a year either way; a complete register of the market not holding it is absent.
  const today = (row: (typeof compact.models)[number]): MarketAnswer => {
    if ((byKey.get(`${row[1]}:${row[2]}`) ?? []).some((r) => Math.abs(r[0] - row[0]) <= 1 && r[5] & marketSources)) return "listed";
    return complete.some((s) => row[0] - 1 >= s.complete_from! && row[0] <= (s.complete_to ?? s.year_to) && s.complete_vehicle_type_ids!.includes(row[4])) ? "absent" : "unknown";
  };
  const seen = new Set<string>();
  const table = { reviewed: new Map<string, number>(), unreviewed: new Map<string, number>() };
  const totals = { reviewed: 0, unreviewed: 0 };
  const changed: string[] = [];
  for (const row of compact.models) {
    if (row[0] < from || !ROAD_TYPES.has(row[4])) continue;
    const key = `${row[0]}:${row[1]}:${row[2]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const group = reviewed.has(row[1]) ? "reviewed" : "unreviewed";
    totals[group]++;
    const before = today(row);
    const after = answerer.answer({ makeId: row[1], modelId: row[2], year: row[0], markets: [market] })![0];
    const transition = `${before} → ${after.answer}`;
    table[group].set(transition, (table[group].get(transition) ?? 0) + 1);
    if (before !== after.answer) changed.push(`${row[0]} ${makeName.get(row[1])} ${compact.modelNames[row[3]]}: ${transition}${after.evidence.length ? ` (${after.evidence.join(", ")}${after.via ? `, via ${after.via}` : ""})` : ""}`);
  }
  const all = totals.reviewed + totals.unreviewed;
  console.log(`# ${market} answer, car/MPV/truck rows from ${from} (one per year, make and model id): ${all.toLocaleString()} rows`);
  console.log(`Rows in reviewed makes: ${totals.reviewed.toLocaleString()} (${((100 * totals.reviewed) / all).toFixed(1)}%)\n`);
  for (const group of ["reviewed", "unreviewed"] as const) {
    console.log(`## ${group} makes (${totals[group].toLocaleString()} rows)`);
    for (const [transition, count] of [...table[group]].sort((a, b) => b[1] - a[1])) console.log(`  ${transition.padEnd(22)} ${count.toLocaleString()}`);
  }
  console.log(`\n## ${Math.min(sample, changed.length)} random changed rows of ${changed.length.toLocaleString()}`);
  const pool = [...changed];
  for (let i = 0; i < Math.min(sample, pool.length); i++) {
    const at = i + Math.floor(next() * (pool.length - i));
    [pool[i], pool[at]] = [pool[at], pool[i]];
    console.log(`  ${pool[i]}`);
  }
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  if (command === "build") buildCommand();
  else if (command === "check") checkCommand(args);
  else if (command === "queue") queueCommand(args);
  else if (command === "show") await showCommand(args);
  else if (command === "propose") await proposeCommand(args);
  else if (command === "adopt") await adoptCommand(args);
  else if (command === "measure") measureCommand(args);
  else throw new Error("Usage: market-lines.ts build | check [make…] | queue [--counts file] | show <make> | propose <make> | measure");
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
