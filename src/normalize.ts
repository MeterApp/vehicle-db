/**
 * Single source of truth for every text-normalization mode across `@meterapp/vehicle-db`.
 *
 * Each mode exists for a specific downstream contract; centralizing them here keeps behavior
 * consistent and prevents subtle divergence on accents, punctuation, `+`, `.`, and `&`.
 */

export interface NormalizedSearchText {
  spaced: string;
  compact: string;
  tokens: string[];
}

/** Upper-case, trimmed, single-spaced catalog key (`scripts/catalog-types.ts`). */
export function canonicalUpper(value: string): string {
  return value.trim().toLocaleUpperCase("en-US").replace(/\s+/g, " ");
}

/**
 * Picker deduplication key: case, accents, spaces and punctuation ignored; `+` and decimal
 * points between digits carry meaning (`03+`, `1.5`).
 */
export function pickerNameKey(name: string): string {
  const key = name
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/(\d)\.(?=\d)/g, "$1\u0000")
    .replace(/[^\p{L}\p{N}+\u0000]+/gu, "");
  return key || name;
}

/** Compact upper-case ASCII alphanumeric key used for market row comparisons (`src/markets.ts`). */
export function marketCompactKey(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "");
}

/** Upper-case, accents dropped, non-alphanumerics collapsed to a single space (`scripts/market-lines.ts`). */
export function marketLineKey(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
}

/** Lower-case identity phrase key preserving `+` as ` plus ` and Unicode letters (`src/identity.ts`). */
export function identityTextKey(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\+/g, " plus ")
    .replace(/[^a-z0-9\p{L}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/** Lower-case ASCII search tokenization with `&` expanded to ` and ` and apostrophes dropped (`src/search-index.ts`). */
export function searchTextKey(value: string): NormalizedSearchText {
  const spaced = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("en-US")
    .replace(/&/g, " and ")
    .replace(/[\u2019']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");

  return {
    spaced,
    compact: spaced.replace(/\s/g, ""),
    tokens: spaced.length === 0 ? [] : spaced.split(" "),
  };
}

/** Kebab-case catalog slug used for README snapshot counting and URL slugs (`03+` → `03-plus`). */
export function catalogSlug(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b03\s*\+(?=$|[\s,])/g, "03-plus")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
