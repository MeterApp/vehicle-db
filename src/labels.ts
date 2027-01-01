import labels from "./label-data";

/** A catalog selection with the source to check, or all sources when omitted. */
export interface ModelLabelQuery {
  makeId: number;
  modelId: number;
  year: number;
  vehicleTypeId: number;
  sourceId?: string;
}

export interface ModelLabelEvidence {
  sourceId: string;
  kind: "make-only" | "body-style" | "incomplete-vehicle" | "vehicle-class" | "other-make-prefix" | "model-family";
}

/**
 * Positive evidence about a source's model label, scoped to one published row.
 * An empty result says nothing about specificity. A label in one register
 * does not prevent an independent source from describing a particular vehicle.
 */
export function getModelLabelEvidence(row: ModelLabelQuery): ModelLabelEvidence[] {
  return labels.filter(item => item.makeId === row.makeId && item.modelId === row.modelId
    && item.vehicleTypeId === row.vehicleTypeId && item.years.includes(row.year)
    && (row.sourceId === undefined || item.sourceId === row.sourceId))
    .map(({ sourceId, kind }) => ({ sourceId, kind }));
}
