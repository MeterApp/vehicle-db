import data from "./data";

// Internal to searchVehicles: this module is not a package export.

export interface SearchText {
  spaced: string;
  compact: string;
  tokens: string[];
}

export interface IndexedMakeRow {
  year: number;
  vehicleTypeId: number;
  sourceMask: number;
}

export interface IndexedMake {
  makeId: number;
  makeName: string;
  forms: SearchText[];
  rows: IndexedMakeRow[];
  /** Register volume bucket, 0 (not counted by a register) to 15. */
  popularity: number;
}

export type IndexedModelRow = (typeof data.models)[number];

export interface IndexedModel {
  makeId: number;
  makeName: string;
  vehicleTypeId: number;
  vehicleTypeName: string;
  makeForms: SearchText[];
  modelForms: SearchText[];
  combinedForms: SearchText[];
  rows: IndexedModelRow[];
  /** Register volume bucket, 0 (not counted by a register) to 15: the best of the names grouped here. */
  popularity: number;
}

export interface SearchIndex {
  makes: IndexedMake[];
  models: IndexedModel[];
}

// These are search-only colloquialisms. They do not rewrite catalog identities.
export const MAKE_SEARCH_ALIASES = new Map<string, string[]>([
  ["alfa romeo", ["alfa"]],
  ["bmw", ["bimmer", "beemer"]],
  ["chevrolet", ["chevy"]],
  ["general motors", ["gm"]],
  ["harley davidson", ["harley"]],
  ["mercedes benz", ["mercedes", "benz", "merc"]],
  ["volkswagen", ["vw"]],
  // TQ WULING is the official Malaysian brand; retain its published identity.
  ["tq wuling", ["wuling"]],
  // Reviewed manufacturer brand names; numeric catalog make IDs stay stable.
  // Evidence: data/identity/catalog.json makeAliases (Hero FY2024-25 report,
  // Maruti Suzuki March 2026 sales release). These are lexical candidates only.
  ["hero", ["hero motocorp"]],
  ["maruti", ["maruti suzuki"]],
]);

interface MakeBuild {
  make: IndexedMake;
  /** Make rows by year and vehicle type (`year * typeCount + typeIndex`), in first-seen order. */
  rows: Map<number | string, IndexedMakeRow>;
  /** Models by normalized name and vehicle type (`compactId * typeCount + typeIndex`). */
  models: Map<number, ModelBuild>;
}

interface ModelBuild {
  model: IndexedModel;
  /** Distinct model name indexes, in first-seen order. */
  nameIndexes: number[];
}

interface NameForm {
  form: SearchText;
  /** Dense id of `form.compact`: names with one compact form share a model. */
  compactId: number;
}

/**
 * Builds the index searchVehicles matches against, once per process.
 *
 * The catalog has about 5.6 rows per model name, so each distinct model name is
 * normalized once and rows are grouped by numeric keys. A combined make and
 * model form is joined from the two normalized forms, which is exactly what
 * normalizing the joined text returns. The index is the same, in content and
 * order, as normalizing every row (the pre-2.90.1 build; see the test).
 */
export function buildSearchIndex(): SearchIndex {
  const vehicleTypes = new Map<number, { name: string; index: number }>();
  data.vehicleTypes.forEach((type, index) => {
    vehicleTypes.set(type.vehicle_type_id, { name: type.vehicle_type_name, index });
  });
  const typeCount = data.vehicleTypes.length;

  const makePopularity = new Map<number, number>();
  for (let index = 0; index < data.popularity.makes.length; index += 2) {
    makePopularity.set(data.popularity.makes[index]!, data.popularity.makes[index + 1]!);
  }

  const makes = new Map<number, MakeBuild>();
  for (const [makeIndex, make] of data.makes.entries()) {
    const baseForm = normalizeSearchText(make.make_name);
    const aliases = MAKE_SEARCH_ALIASES.get(baseForm.spaced) ?? [];
    makes.set(make.make_id, {
      make: {
        makeId: make.make_id,
        makeName: make.make_name,
        forms: uniqueForms([baseForm, ...aliases.map(normalizeSearchText)]),
        rows: [],
        popularity: makePopularity.get(makeIndex) ?? 0,
      },
      rows: new Map(),
      models: new Map(),
    });
  }

  const nameForms: (NameForm | undefined)[] = new Array(data.modelNames.length);
  const compactIds = new Map<string, number>();
  const models: ModelBuild[] = [];

  // Popularity pairs are ordered by row, so one cursor walks them beside the rows.
  const modelPopularity = data.popularity.models;
  let popularityCursor = 0;

  for (let rowIndex = 0; rowIndex < data.models.length; rowIndex++) {
    const row = data.models[rowIndex]!;
    let bucket = 0;
    if (modelPopularity[popularityCursor] === rowIndex) {
      bucket = modelPopularity[popularityCursor + 1]!;
      popularityCursor += 2;
    }
    // Indexed reads: destructuring each row took about a third of this loop.
    const year = row[0];
    const makeId = row[1];
    const modelNameIndex = row[3];
    const vehicleTypeId = row[4];
    const sourceMask = row[5];
    const make = makes.get(makeId);
    const modelName = data.modelNames[modelNameIndex];
    const vehicleType = vehicleTypes.get(vehicleTypeId);
    if (!make || modelName == null || vehicleType == null || vehicleType.name == null) continue;

    // Catalog years are integers; any other year keeps the per-row build's text key.
    const numericMakeRowKey = year * typeCount + vehicleType.index;
    const makeRowKey = Number.isSafeInteger(year) && Number.isSafeInteger(numericMakeRowKey)
      ? numericMakeRowKey
      : `${year}\u0000${vehicleTypeId}`;
    const makeRow = make.rows.get(makeRowKey);
    if (makeRow) makeRow.sourceMask |= sourceMask;
    else make.rows.set(makeRowKey, { year, vehicleTypeId, sourceMask });

    let name = nameForms[modelNameIndex];
    if (name === undefined) {
      const form = normalizeSearchText(modelName);
      let compactId = compactIds.get(form.compact);
      if (compactId === undefined) {
        compactId = compactIds.size;
        compactIds.set(form.compact, compactId);
      }
      name = { form, compactId };
      nameForms[modelNameIndex] = name;
    }

    const modelKey = name.compactId * typeCount + vehicleType.index;
    let model = make.models.get(modelKey);
    if (!model) {
      model = {
        model: {
          makeId,
          makeName: make.make.makeName,
          vehicleTypeId,
          vehicleTypeName: vehicleType.name,
          makeForms: make.make.forms,
          modelForms: [],
          combinedForms: [],
          rows: [],
          popularity: 0,
        },
        nameIndexes: [],
      };
      make.models.set(modelKey, model);
      models.push(model);
    }

    const { nameIndexes } = model;
    if (
      nameIndexes[nameIndexes.length - 1] !== modelNameIndex &&
      !nameIndexes.includes(modelNameIndex)
    ) {
      nameIndexes.push(modelNameIndex);
    }
    model.model.rows.push(row);
    if (bucket > model.model.popularity) model.model.popularity = bucket;
  }

  for (const make of makes.values()) {
    make.make.rows = [...make.rows.values()];
  }

  return {
    makes: [...makes.values()].map(({ make }) => make),
    models: models.map(({ model, nameIndexes }) => {
      model.modelForms = uniqueForms(nameIndexes.map((index) => nameForms[index]!.form));
      model.combinedForms = uniqueForms(
        model.makeForms.flatMap((makeForm) =>
          model.modelForms.map((modelForm) => joinSearchText(makeForm, modelForm)),
        ),
      );
      return model;
    }),
  };
}

export function normalizeSearchText(value: string): SearchText {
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

/**
 * normalizeSearchText(`${left.spaced} ${right.spaced}`) for two normalized forms:
 * their text is already lowercase ASCII letters and digits in single-spaced
 * tokens, so normalizing the joined text only drops the space next to an empty side.
 */
export function joinSearchText(left: SearchText, right: SearchText): SearchText {
  return {
    spaced:
      left.spaced.length > 0 && right.spaced.length > 0
        ? `${left.spaced} ${right.spaced}`
        : left.spaced + right.spaced,
    compact: left.compact + right.compact,
    tokens: left.tokens.concat(right.tokens),
  };
}

function uniqueForms(forms: SearchText[]): SearchText[] {
  if (forms.length < 2) return forms;
  const seen = new Set<string>();
  return forms.filter((form) => {
    const key = `${form.spaced}\u0000${form.compact}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
