// Whether a page says what a record claims. Pure, so the rules are tested without the network.
import type { SourceCaliper, SourceWheel } from "./compile";

const ENTITIES: Record<string, string> = { amp: "&", quot: '"', nbsp: " ", rdquo: '"', ldquo: '"', rsquo: "'", lsquo: "'", ndash: "-", mdash: "-", times: "x", prime: "'", Prime: '"', reg: "", trade: "" };
/** A page as plain lower-case text: no markup, one kind of quote, dash and space. Script data stays: some press sites keep their text there. */
export function pageText(html: string): string {
  return html
    .replace(/\\u([0-9a-f]{4})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&([a-z]+);/gi, (whole, entity: string) => ENTITIES[entity] ?? whole)
    .replace(/[®™©]/g, "").replace(/[‐-―]/g, "-").replace(/[“”″]/g, '"').replace(/[‘’′]/g, "'").replace(/×/g, "x")
    .toLowerCase().replace(/\s+/g, " ");
}

const joined = (text: string) => text.toLowerCase().replace(/zr/g, "r").replace(/[\s()-]+/g, "").replace(/\/r/g, "r").replace(/(\d)r\/(?=\d)/g, "$1r");
/**
 * Whether the page prints this tire size, however it spaces it (`P235/45 ZR 19`, `235/45/R19`). Some releases print the
 * rim apart from the tire (`21-inch … 285/45R`, `20-inch … 265/45 tires`): both halves then count.
 */
export function printsTire(text: string, size: string): boolean {
  const page = joined(text), tire = joined(size).replace(/^(p|lt)(?=\d)/, "").replace(/(lt|c)$/, "");
  if (page.includes(tire)) return true;
  const [, stem, rim] = /^(.*)r(\d+(?:\.5)?)$/.exec(tire)!;
  return printsDiameter(text, Number(rim)) && new RegExp(`${stem.replace(".", "\\.")}r?(?![\\dr])`).test(page);
}
/** Whether the page names a rim of this diameter: `19-inch`, `19 in.`, `19"`, `19x8`, `8.0x19`, or a tire for it. */
export function printsDiameter(text: string, inches: number): boolean {
  const n = String(inches).replace(".", "\\.");
  return new RegExp(`(?<![\\d.])${n}(?:\\.0)?(?:\\s*-?\\s*(?:inch|in\\b|")|\\s*(?:x|by)\\s*\\d|\\s*(?:-|to|and|or)\\s*\\d{2}(?:-|\\s)?(?:inch|")|''| ')|x\\s*${n}(?![\\d.])|/\\d{2}\\s*z?r\\s*-?\\s*${n}(?!\\d)`).test(text);
}
const SMALL = new Set(["with", "and", "the", "in", "of", "a", "w", "inch", "wheel", "wheels", "alloy", "design", "finish", "finished", "style"]);
/** The words of a name that the page does not have. */
export function missingWords(text: string, name: string): string[] {
  const words = pageText(name).split(/[^a-z0-9]+/).filter((word) => word.length > 1 && !SMALL.has(word) && !/^\d+$/.test(word));
  return [...new Set(words)].filter((word) => !text.includes(word) && !text.includes(word.replace(/s$/, "")) && !text.includes(word.replace(/ed$/, "")));
}

/** What a wheel claims that none of its pages says. */
export function wheelGaps(text: string, wheel: SourceWheel, designName?: string): string[] {
  const gaps: string[] = [];
  for (const rim of [wheel.diameter, wheel.rearDiameter]) if (rim !== undefined && !printsDiameter(text, rim)) gaps.push(`${rim}-inch`);
  for (const tire of [wheel.tires?.front, wheel.tires?.rear]) if (tire && !printsTire(text, tire)) gaps.push(tire);
  const words = missingWords(text, `${designName ?? ""} ${wheel.finish ?? ""}`);
  if (words.length) gaps.push(`words: ${words.join(", ")}`);
  for (const trim of wheel.trims ?? []) { const lost = missingWords(text, trim); if (lost.length) gaps.push(`trim ${trim}`); }
  return gaps;
}
export function caliperGaps(text: string, caliper: SourceCaliper): string[] {
  const gaps = missingWords(text, caliper.color).map((word) => `words: ${word}`);
  if (!/caliper/.test(text)) gaps.push("no mention of calipers");
  return gaps;
}

/** Rim diameters the page names beside the word wheel, or in a tire size, that a list does not have. */
export function otherDiameters(text: string, known: readonly number[]): number[] {
  const found = new Set<number>();
  for (const [, inches] of text.matchAll(/(?<![\d.])(1[4-9]|2[0-4])(?:\s*-?\s*(?:inch|in\b|")|\s*x\s*\d(?:\.\d)?j?\b)[^.;|]{0,60}?wheel/g)) found.add(Number(inches));
  for (const [, inches] of text.matchAll(/\d{3}\/\d{2}\s*\/?\s*z?r\s*-?\s*(1[4-9]|2[0-4])(?!\d)/g)) found.add(Number(inches));
  return [...found].filter((inches) => !known.includes(inches)).sort((a, b) => a - b);
}
