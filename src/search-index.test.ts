import { afterEach, describe, expect, it, vi } from "vitest";
import data from "./data";
import {
  buildSearchIndex,
  joinSearchText,
  MAKE_SEARCH_ALIASES,
  normalizeSearchText,
  type IndexedMake,
  type IndexedMakeRow,
  type IndexedModel,
  type SearchIndex,
  type SearchText,
} from "./search-index";

function referenceUniqueForms(forms: SearchText[]): SearchText[] {
  const seen = new Set<string>();
  return forms.filter((form) => {
    const key = `${form.spaced}\u0000${form.compact}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The pre-2.90.1 build, kept as the reference the faster one must match byte for byte. */
function referenceSearchIndex(): SearchIndex {
  const vehicleTypeNameById = new Map(
    data.vehicleTypes.map((type) => [type.vehicle_type_id, type.vehicle_type_name]),
  );
  const makesById = new Map<number, IndexedMake>();
  const makeRowsById = new Map<number, Map<string, IndexedMakeRow>>();
  const makeBuckets = new Map<number, number>();
  for (let index = 0; index < data.popularity.makes.length; index += 2) {
    makeBuckets.set(data.popularity.makes[index]!, data.popularity.makes[index + 1]!);
  }
  const rowBuckets = new Map<number, number>();
  for (let index = 0; index < data.popularity.models.length; index += 2) {
    rowBuckets.set(data.popularity.models[index]!, data.popularity.models[index + 1]!);
  }
  for (const [makeIndex, make] of data.makes.entries()) {
    const baseForm = normalizeSearchText(make.make_name);
    const aliases = MAKE_SEARCH_ALIASES.get(baseForm.spaced) ?? [];
    makesById.set(make.make_id, {
      makeId: make.make_id,
      makeName: make.make_name,
      forms: referenceUniqueForms([baseForm, ...aliases.map(normalizeSearchText)]),
      rows: [],
      popularity: makeBuckets.get(makeIndex) ?? 0,
    });
    makeRowsById.set(make.make_id, new Map());
  }

  const modelsByKey = new Map<string, IndexedModel & { modelFormMap: Map<string, SearchText> }>();
  for (const [rowIndex, row] of data.models.entries()) {
    const [year, makeId, , modelNameIndex, vehicleTypeId, sourceMask] = row;
    const make = makesById.get(makeId);
    const modelName = data.modelNames[modelNameIndex];
    const vehicleTypeName = vehicleTypeNameById.get(vehicleTypeId);
    if (!make || modelName == null || vehicleTypeName == null) continue;

    const makeRows = makeRowsById.get(makeId)!;
    const makeRowKey = `${year}\u0000${vehicleTypeId}`;
    const existingMakeRow = makeRows.get(makeRowKey);
    if (existingMakeRow) existingMakeRow.sourceMask |= sourceMask;
    else makeRows.set(makeRowKey, { year, vehicleTypeId, sourceMask });

    const modelForm = normalizeSearchText(modelName);
    const key = `${makeId}\u0000${modelForm.compact}\u0000${vehicleTypeId}`;
    let model = modelsByKey.get(key);
    if (!model) {
      model = {
        makeId,
        makeName: make.makeName,
        vehicleTypeId,
        vehicleTypeName,
        makeForms: make.forms,
        modelForms: [],
        combinedForms: [],
        modelFormMap: new Map(),
        rows: [],
        popularity: 0,
      };
      modelsByKey.set(key, model);
    }
    model.modelFormMap.set(`${modelForm.spaced}\u0000${modelForm.compact}`, modelForm);
    model.rows.push(row);
    model.popularity = Math.max(model.popularity, rowBuckets.get(rowIndex) ?? 0);
  }

  for (const make of makesById.values()) {
    make.rows = [...makeRowsById.get(make.makeId)!.values()];
  }

  const models: IndexedModel[] = [...modelsByKey.values()].map(({ modelFormMap, ...model }) => {
    model.modelForms = [...modelFormMap.values()];
    model.combinedForms = referenceUniqueForms(
      model.makeForms.flatMap((makeForm) =>
        model.modelForms.map((modelForm) =>
          normalizeSearchText(`${makeForm.spaced} ${modelForm.spaced}`),
        ),
      ),
    );
    return model;
  });

  return { makes: [...makesById.values()], models };
}

/** Index of the first entry whose serialization differs, or -1. */
function firstDifference(actual: unknown[], expected: unknown[]): number {
  if (actual.length !== expected.length) return Math.min(actual.length, expected.length);
  return actual.findIndex((entry, index) => JSON.stringify(entry) !== JSON.stringify(expected[index]));
}

describe("buildSearchIndex", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("matches the per-row reference build byte for byte for the bundled catalog", { timeout: 120_000 }, () => {
    const actual = buildSearchIndex();
    const expected = referenceSearchIndex();

    expect(actual.makes).toHaveLength(expected.makes.length);
    expect(actual.models).toHaveLength(expected.models.length);
    expect(firstDifference(actual.makes, expected.makes)).toBe(-1);
    expect(firstDifference(actual.models, expected.models)).toBe(-1);
    // Rows are the catalog's own tuples, in catalog order, as before.
    expect(actual.models.every((model, index) =>
      model.rows.every((row, rowIndex) => row === expected.models[index].rows[rowIndex]),
    )).toBe(true);
  });

  it("joins two normalized forms exactly as normalizing the joined text would", () => {
    const texts = [
      "",
      "  ",
      "\u2013",
      "\u00c9toile",
      "Rolls-Royce",
      "A&W",
      "O'Neil",
      "  x  y ",
      "F-150",
      ...data.makes.filter((_, index) => index % 101 === 0).map((make) => make.make_name),
      ...(data.modelNames as readonly string[]).filter((_, index) => index % 997 === 0),
    ];
    const forms = texts.map(normalizeSearchText);
    expect(forms.some((form) => form.spaced === "")).toBe(true);
    for (const left of forms) {
      for (const right of forms) {
        expect(joinSearchText(left, right)).toEqual(normalizeSearchText(`${left.spaced} ${right.spaced}`));
      }
    }
  });

  it("normalizes each distinct model name once, not once per catalog row", () => {
    // The most the build may normalize: each make name and its aliases, and each distinct model name
    // on an indexed row. The per-row build normalized every row and every combined form (281,974 calls
    // at 2.90.0).
    const makeIds = new Set(data.makes.map((make) => make.make_id));
    const typeIds = new Set(data.vehicleTypes.map((type) => type.vehicle_type_id));
    const indexedNames = new Set<number>();
    for (const row of data.models) {
      if (makeIds.has(row[1]) && typeIds.has(row[4]) && data.modelNames[row[3]] != null) indexedNames.add(row[3]);
    }
    const makeForms = data.makes.reduce(
      (total, make) => total + 1 + (MAKE_SEARCH_ALIASES.get(normalizeSearchText(make.make_name).spaced)?.length ?? 0),
      0,
    );
    const bound = indexedNames.size + makeForms;
    expect(bound).toBeLessThan(data.models.length);

    const normalize = vi.spyOn(String.prototype, "normalize");
    buildSearchIndex();
    expect(normalize.mock.calls.length).toBeLessThanOrEqual(bound);
  });
});
