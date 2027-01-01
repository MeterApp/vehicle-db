/** Lower-case words joined by hyphens: the form design and finish keys use. */
export function optionSlug(text: string): string {
  return text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).join("-");
}

/** The key of a design in one finish or colour, the same on every car that offers it. */
export function lookKey(designId: string, finish?: string): string {
  return finish ? `${designId}~${optionSlug(finish)}` : designId;
}
