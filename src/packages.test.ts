import { describe, expect, test } from "vitest";
import { getAppearancePackages } from "./packages";
import { appearancePackageSlug, listAppearancePackages, type AppearancePackage, type IdentityGraph, type VehicleIdentity } from "./identity";
import { getAvailableYears, getModels } from "./index";
import { createVehicleResolver, resolveVehicle } from "./resolve";
import { validateIdentityGraph } from "../scripts/identity-types";
import graph from "./identity-data";

const LEXUS = 515, IS = 2184, IS_350 = 2789494252, LX = 2212, LX_600 = 2166581238;

describe("appearance packages (bundled)", () => {
  test("Lexus IS F SPORT, US model years 2021-2024, on the IS rows", () => {
    for (const year of [2021, 2022, 2023, 2024]) {
      const [pkg, ...rest] = getAppearancePackages({ makeId: LEXUS, modelId: IS, year, market: "US" });
      expect(rest).toEqual([]);
      expect(pkg).toMatchObject({
        slug: "f-sport", name: "F SPORT", specificationId: "lexus:is:third:sedan:fsport:us:2021",
        visualIdentityId: "lexus:is:third:sedan:fsport:us:2021:exterior", markets: ["US"], yearBasis: "model-year",
        years: [2021, 2022, 2023, 2024],
      });
      expect(pkg.exteriorDifferences).toEqual(["grille", "front_bumper", "rear_bumper", "side_skirts", "spoiler", "wheels", "badges", "exhaust"]);
      expect(pkg.evidenceIds.length).toBeGreaterThan(0);
    }
    expect(getAppearancePackages({ makeId: LEXUS, modelId: IS_350, year: 2022, market: "US" }).map(p => p.slug)).toEqual(["f-sport"]);
  });
  test("market semantics: a market-scoped package needs its market", () => {
    expect(getAppearancePackages({ makeId: LEXUS, modelId: IS, year: 2022 })).toEqual([]);
    expect(getAppearancePackages({ makeId: LEXUS, modelId: IS, year: 2022, market: "GB" })).toEqual([]);
    expect(getAppearancePackages({ makeId: LEXUS, modelId: IS, year: 2020, market: "US" })).toEqual([]);
    expect(getAppearancePackages({ makeId: LEXUS, modelId: IS, year: 2025, market: "US" })).toEqual([]);
  });
  test("LX 600 F SPORT: US 2022 and Vietnam 2026, grille and wheels", () => {
    for (const modelId of [LX, LX_600]) {
      const us = getAppearancePackages({ makeId: LEXUS, modelId, year: 2022, market: "US" });
      expect(us.map(p => [p.slug, p.specificationId, p.yearBasis])).toEqual([["f-sport", "lexus:lx600:fourth:suv:fsport:us:2022", "model-year"]]);
      expect(us[0].exteriorDifferences).toEqual(["grille", "wheels"]);
      const vn = getAppearancePackages({ makeId: LEXUS, modelId, year: 2026, market: "VN" });
      expect(vn.map(p => [p.slug, p.visualIdentityId, p.yearBasis])).toEqual([["f-sport", "lexus:lx600:fourth:suv:fsport:vn:2026:exterior", "catalog-year"]]);
      expect(getAppearancePackages({ makeId: LEXUS, modelId, year: 2026, market: "US" })).toEqual([]);
    }
  });
  test("Palisade XRT (US 2023-2025) and Canyon AT4 (US 2021-2026) sit on their base rows", () => {
    const PALISADE = { makeId: 498, modelId: 25847, market: "US" }, CANYON = { makeId: 472, modelId: 4093, market: "US" };
    for (const year of [2023, 2024, 2025]) {
      const [pkg, ...rest] = getAppearancePackages({ ...PALISADE, year });
      expect(rest).toEqual([]);
      expect(pkg).toMatchObject({ slug: "xrt", name: "XRT", years: [2023, 2024, 2025], markets: ["US"], yearBasis: "model-year" });
      expect(pkg.exteriorDifferences).toEqual(["grille", "front_bumper", "rear_bumper", "wheels", "badges", "trim_color"]);
    }
    // The XRT Pro of 2026 is a catalog row of its own.
    for (const year of [2022, 2026]) expect(getAppearancePackages({ ...PALISADE, year })).toEqual([]);
    for (const year of [2021, 2022, 2023, 2024, 2025, 2026]) {
      const [pkg, ...rest] = getAppearancePackages({ ...CANYON, year });
      expect(rest).toEqual([]);
      expect(pkg).toMatchObject({ slug: "at4", specificationId: `gmc:canyon:${year < 2023 ? "second" : "third"}:crew-cab:at4:us:${year < 2023 ? 2021 : 2023}` });
      expect(pkg.exteriorDifferences).toEqual(["grille", "wheels", "badges"]);
    }
    expect(getAppearancePackages({ ...CANYON, year: 2020 })).toEqual([]);
  });
  test("F-150 XLT (US 2026) sits on the SuperCrew row alone", () => {
    const SUPERCREW = { makeId: 460, modelId: 5211472909, market: "US" };
    const [pkg, ...rest] = getAppearancePackages({ ...SUPERCREW, year: 2026 });
    expect(rest).toEqual([]);
    expect(pkg).toMatchObject({ slug: "xlt", name: "XLT", years: [2026], markets: ["US"], yearBasis: "model-year" });
    expect(pkg.exteriorDifferences).toEqual(["grille", "front_bumper", "wheels", "mirrors", "lamps", "trim_color"]);
    for (const year of [2025, 2027]) expect(getAppearancePackages({ ...SUPERCREW, year })).toEqual([]);
    for (const modelId of [1801, 3568363010]) expect(getAppearancePackages({ ...SUPERCREW, modelId, year: 2026 })).toEqual([]);
  });
  test("invalid input returns no packages", () => {
    expect(getAppearancePackages({ makeId: LEXUS, modelId: IS, year: 2022.5, market: "US" })).toEqual([]);
    expect(getAppearancePackages({ makeId: NaN, modelId: IS, year: 2022, market: "US" })).toEqual([]);
  });
  test("a package is never the resolution of its base car or a performance model", () => {
    // The base rows answer exactly as before: an offered-on link neither verifies a market nor adds a visual.
    for (const [query, options] of [["2022 Lexus LX 600", { market: "US", depth: "visual" }], ["2022 Lexus LX 600", { market: "US" }], ["2022 Lexus IS", { market: "US" }], ["2022 Lexus IS 350", { market: "US", depth: "visual" }]] as const) {
      const result = resolveVehicle(query, options);
      expect(result.status).toBe("SCOPE_UNVERIFIED");
      expect(result.candidates.flatMap(c => c.visualIdentityIds)).toEqual([]);
    }
    for (const query of ["2021 Lexus IS F Sport", "2013 Lexus IS F Sport"]) {
      const result = resolveVehicle(query, { market: "US" });
      expect(result.status).not.toBe("MATCHED");
    }
  });
});

describe("appearance package rules", () => {
  const evidence = [{ id: "ev", sourceId: "fixture", url: "https://example.com/fixture", retrievedAt: "2026-11-13", note: "Synthetic test fixture" }];
  const catalog = { makes: [{ make_id: 1, make_name: "Example" }], modelNames: ["Car"], sources: [{ source_id: "fixture" }], models: [[2024, 1, 10, 0, 2, 1], [2025, 1, 10, 0, 2, 1]] };
  const common = { makeId: 1, vehicleTypeId: 2, evidenceIds: ["ev"] };
  const scope = { years: [2024, 2025], yearBasis: "model-year" as const };
  function fixture(edit: (g: IdentityGraph) => void = () => {}): IdentityGraph {
    const g: IdentityGraph = { schemaVersion: 1, revision: "fixture", evidence, aliases: [], homologation: [], visualCompatibility: [], identities: [
      { ...common, id: "line", kind: "line", name: "Car", names: ["Car"] },
      { ...common, id: "gen", kind: "generation", parentId: "line", name: "Gen", names: [], ...scope },
      { ...common, id: "body", kind: "derivative", parentId: "gen", name: "Sedan", names: [] },
      { ...common, id: "sport", kind: "specification", parentId: "body", name: "Car Sport Line", names: [], ...scope, markets: ["US"], specification: { trim: "Sport Line", rawText: "Sport Line" } },
      { ...common, id: "sport:exterior", kind: "visual", parentId: "sport", name: "Car Sport Line", names: [], ...scope, markets: ["US"], exteriorDifferences: ["front_bumper", "wheels"] },
    ] as VehicleIdentity[], catalogLinks: [
      { ...common, identityId: "sport", year: 2024, modelId: 10, relation: "offered-on" },
      { ...common, identityId: "sport", year: 2025, modelId: 10, relation: "offered-on" },
    ] };
    edit(g);
    return g;
  }
  const valid = (g: IdentityGraph) => () => validateIdentityGraph(g, catalog);
  const node = (g: IdentityGraph, id: string) => g.identities.find(n => n.id === id)!;

  test("slugs are lower-case kebab of the trim name", () => {
    expect(appearancePackageSlug("F SPORT")).toBe("f-sport");
    expect(appearancePackageSlug("M Sport")).toBe("m-sport");
    expect(appearancePackageSlug("N Line")).toBe("n-line");
    expect(appearancePackageSlug("AMG Line")).toBe("amg-line");
    expect(appearancePackageSlug("S line")).toBe("s-line");
    expect(appearancePackageSlug("R-Design")).toBe("r-design");
    expect(appearancePackageSlug(" GT-Line+ ")).toBe("gt-line-plus");
    expect(appearancePackageSlug("Édition Noire")).toBe("edition-noire");
  });
  test("a valid package lists and does not resolve its base row", () => {
    const g = fixture();
    expect(valid(g)).not.toThrow();
    expect(listAppearancePackages(g, { makeId: 1, modelId: 10, year: 2024, market: "US" }).map(p => p.slug)).toEqual(["sport-line"]);
    expect(listAppearancePackages(g, { makeId: 1, modelId: 10, year: 2024 })).toEqual([]);
    const resolve = createVehicleResolver(catalog, g);
    expect(resolve("2024 Example Car", { market: "US", depth: "visual" }).candidates.flatMap(c => c.visualIdentityIds)).not.toContain("sport:exterior");
  });
  test("an unscoped package answers with or without a market", () => {
    const g = fixture(g => { for (const id of ["sport", "sport:exterior"]) delete node(g, id).markets; });
    expect(valid(g)).not.toThrow();
    expect(listAppearancePackages(g, { makeId: 1, modelId: 10, year: 2025 }).map(p => p.slug)).toEqual(["sport-line"]);
    expect(listAppearancePackages(g, { makeId: 1, modelId: 10, year: 2025, market: "DE" }).map(p => p.slug)).toEqual(["sport-line"]);
  });
  test("rejects a package exterior without differences, with unknown or repeated parts", () => {
    expect(valid(fixture(g => { node(g, "sport:exterior").exteriorDifferences = []; }))).toThrow(/exterior differences/);
    expect(valid(fixture(g => { node(g, "sport:exterior").exteriorDifferences = ["roof" as never]; }))).toThrow(/exterior differences/);
    expect(valid(fixture(g => { node(g, "sport:exterior").exteriorDifferences = ["wheels", "wheels"]; }))).toThrow(/exterior differences/);
  });
  test("rejects differences outside a package (no trim, not visual, not under a specification)", () => {
    expect(valid(fixture(g => { node(g, "sport").specification = { rawText: "Sport Line" }; }))).toThrow(/trim/);
    expect(valid(fixture(g => { node(g, "body").exteriorDifferences = ["wheels"]; }))).toThrow(/exterior differences/);
  });
  test("rejects a package outside its generation's or specification's scope", () => {
    expect(valid(fixture(g => { node(g, "sport").years = [2023, 2024]; node(g, "sport:exterior").years = [2024]; g.catalogLinks = g.catalogLinks.filter(l => l.year === 2024); }))).toThrow(/scope/);
    expect(valid(fixture(g => { node(g, "sport:exterior").markets = ["US", "GB"]; }))).toThrow(/scope/);
  });
  test("rejects a package without evidence, years or offered-on links", () => {
    expect(valid(fixture(g => { node(g, "sport").evidenceIds = []; }))).toThrow(/evidence/);
    expect(valid(fixture(g => { delete node(g, "sport").years; delete node(g, "sport").yearBasis; delete node(g, "sport:exterior").years; delete node(g, "sport:exterior").yearBasis; }))).toThrow(/years/);
    expect(valid(fixture(g => { g.catalogLinks = []; }))).toThrow(/offered-on/);
    expect(valid(fixture(g => { g.catalogLinks.push({ ...common, identityId: "body", year: 2024, modelId: 10, relation: "offered-on" }); }))).toThrow(/offered-on link without a package/);
  });
  test("a slug is unique per catalog vehicle and year unless the markets are disjoint", () => {
    const twin = (markets?: string[]) => (g: IdentityGraph) => {
      g.identities.push(
        { ...common, id: "sport2", kind: "specification", parentId: "body", name: "Car SPORT LINE", names: [], ...scope, ...(markets ? { markets } : {}), specification: { trim: "SPORT LINE", rawText: "SPORT LINE" } },
        { ...common, id: "sport2:exterior", kind: "visual", parentId: "sport2", name: "Car SPORT LINE", names: [], ...scope, ...(markets ? { markets } : {}), exteriorDifferences: ["grille"] },
      );
      g.catalogLinks.push({ ...common, identityId: "sport2", year: 2024, modelId: 10, relation: "offered-on" });
    };
    expect(valid(fixture(twin(["US"])))).toThrow(/duplicate package slug/);
    expect(valid(fixture(twin()))).toThrow(/duplicate package slug/);
    expect(valid(fixture(twin(["GB"])))).not.toThrow();
  });
  test("the bundled graph passes the package rules and every package has evidence", () => {
    const packages = graph.identities.filter(n => n.exteriorDifferences);
    expect(packages.length).toBeGreaterThanOrEqual(3);
    for (const v of packages) expect(v.evidenceIds.length).toBeGreaterThan(0);
  });
});

/** The pre-2.73 implementation, kept as the reference the indexed one must match byte for byte. */
function referencePackages(g: IdentityGraph, query: { makeId: number; modelId: number; year: number; market?: string }) {
  const { makeId, modelId, year, market } = query;
  if (![makeId, modelId, year].every(Number.isInteger)) return [];
  const nodes = new Map(g.identities.map(n => [n.id, n]));
  const visualOf = (id: string) => g.identities.find(n => n.kind === "visual" && n.parentId === id && n.exteriorDifferences?.length);
  const inMarkets = (scope: { markets?: string[] }) => !scope.markets || (market !== undefined && scope.markets.includes(market));
  const result = new Map<string, unknown>();
  for (const link of g.catalogLinks) {
    if (link.relation !== "offered-on" || link.makeId !== makeId || link.modelId !== modelId || link.year !== year || result.has(link.identityId)) continue;
    const spec = nodes.get(link.identityId);
    const visual = spec && visualOf(spec.id);
    if (!spec?.specification?.trim || !visual || !spec.years || !spec.yearBasis) continue;
    if (!spec.years.includes(year) || (visual.years && !visual.years.includes(year)) || !inMarkets(spec) || !inMarkets(visual)) continue;
    const markets = visual.markets ?? spec.markets;
    result.set(spec.id, {
      slug: appearancePackageSlug(spec.specification.trim), name: spec.specification.trim,
      specificationId: spec.id, visualIdentityId: visual.id, exteriorDifferences: [...visual.exteriorDifferences!],
      years: [...spec.years], ...(markets ? { markets: [...markets] } : {}), yearBasis: spec.yearBasis,
      evidenceIds: [...new Set([...spec.evidenceIds, ...visual.evidenceIds])],
    });
  }
  return ([...result.values()] as { slug: string; specificationId: string }[])
    .sort((a, b) => a.slug.localeCompare(b.slug) || a.specificationId.localeCompare(b.specificationId));
}
/** The union, by specification id and in the documented order, of the market-less call and one call per market. */
function unionOverMarkets(g: IdentityGraph, row: { makeId: number; modelId: number; year: number }, markets: readonly string[]) {
  const union = new Map<string, AppearancePackage>();
  for (const market of [undefined, ...markets]) for (const p of listAppearancePackages(g, { ...row, market })) if (!union.has(p.specificationId)) union.set(p.specificationId, p);
  return [...union.values()].sort((a, b) => a.slug.localeCompare(b.slug) || a.specificationId.localeCompare(b.specificationId));
}

describe("appearance packages in any market", () => {
  const scopes: { markets?: string[] }[] = [...graph.identities, ...graph.aliases, ...(graph.makeAliases ?? []), ...graph.visualCompatibility];
  const graphMarkets = [...new Set([...scopes.flatMap(s => s.markets ?? []), ...graph.homologation.map(h => h.market)])].sort();
  const offeredRows = [...new Map(graph.catalogLinks.filter(l => l.relation === "offered-on")
    .map(l => [`${l.makeId}|${l.modelId}|${l.year}`, { makeId: l.makeId, modelId: l.modelId, year: l.year }])).values()];
  const linked = new Set(offeredRows.map(r => `${r.makeId}|${r.modelId}|${r.year}`));
  const unlinkedRows = getAvailableYears().filter((_, i) => i % 3 === 0).flatMap(year => getModels({ year }).filter((_, i) => i % 97 === 0)
    .map(m => ({ makeId: m.makeId, modelId: m.modelId, year })))
    .concat([{ makeId: LEXUS, modelId: IS, year: 2020 }, { makeId: LEXUS, modelId: IS, year: 2025 }, { makeId: LEXUS, modelId: LX, year: 2024 }])
    .filter(r => !linked.has(`${r.makeId}|${r.modelId}|${r.year}`));

  test("the bundled graph has offered-on rows, markets and a sample of rows without links", () => {
    expect(offeredRows.length).toBeGreaterThan(0);
    expect(graphMarkets.length).toBeGreaterThan(5);
    expect(unlinkedRows.length).toBeGreaterThan(50);
  });
  test("anyMarket equals the union over no market and every market in the graph, for every offered-on row", () => {
    for (const row of offeredRows) {
      const any = getAppearancePackages({ ...row, anyMarket: true });
      expect(any).toEqual(unionOverMarkets(graph, row, graphMarkets));
      expect(any.length).toBeGreaterThan(0);
    }
  });
  test("anyMarket is empty, like every market call, for rows without an offered-on link", () => {
    for (const row of unlinkedRows) {
      expect(getAppearancePackages({ ...row, anyMarket: true })).toEqual([]);
      expect(unionOverMarkets(graph, row, graphMarkets)).toEqual([]);
    }
  });
  test("anyMarket wins over market", () => {
    expect(getAppearancePackages({ makeId: LEXUS, modelId: LX, year: 2026, market: "US", anyMarket: true }).map(p => p.visualIdentityId))
      .toEqual(["lexus:lx600:fourth:suv:fsport:vn:2026:exterior"]);
    expect(getAppearancePackages({ makeId: LEXUS, modelId: IS, year: 2022, anyMarket: false })).toEqual([]);
  });
  test("the indexed lookup matches the reference implementation byte for byte", () => {
    for (const row of [...offeredRows, ...unlinkedRows.slice(0, 40)]) {
      for (const market of [undefined, ...graphMarkets]) {
        expect(JSON.stringify(getAppearancePackages({ ...row, market }))).toBe(JSON.stringify(referencePackages(graph, { ...row, market })));
      }
    }
  });

  // Synthetic: one row, packages whose specification and exterior markets differ.
  const evidence = [{ id: "ev", sourceId: "fixture", url: "https://example.com/fixture", retrievedAt: "2026-11-21", note: "Synthetic test fixture" }];
  const common = { makeId: 1, vehicleTypeId: 2, evidenceIds: ["ev"] };
  const scope = { years: [2024], yearBasis: "model-year" as const };
  function pkg(id: string, trim: string, specMarkets?: string[], visualMarkets?: string[]): VehicleIdentity[] {
    return [
      { ...common, id, kind: "specification", parentId: "body", name: trim, names: [], ...scope, ...(specMarkets ? { markets: specMarkets } : {}), specification: { trim, rawText: trim } },
      { ...common, id: `${id}:exterior`, kind: "visual", parentId: id, name: trim, names: [], ...scope, ...(visualMarkets ? { markets: visualMarkets } : {}), exteriorDifferences: ["wheels"] },
    ] as VehicleIdentity[];
  }
  const synthetic: IdentityGraph = { schemaVersion: 1, revision: "fixture", evidence, aliases: [], homologation: [], visualCompatibility: [], identities: [
    { ...common, id: "body", kind: "derivative", name: "Sedan", names: [] } as VehicleIdentity,
    ...pkg("disjoint", "Disjoint", ["US"], ["GB"]),
    ...pkg("overlap", "Overlap", ["US", "CA"], ["CA", "MX"]),
    ...pkg("spec-only", "Spec Only", ["DE"], undefined),
    ...pkg("visual-only", "Visual Only", undefined, ["JP"]),
    ...pkg("unscoped", "Unscoped"),
    ...pkg("empty", "Empty", [], undefined),
  ], catalogLinks: ["disjoint", "overlap", "spec-only", "visual-only", "unscoped", "empty"]
    .map(identityId => ({ ...common, identityId, year: 2024, modelId: 10, relation: "offered-on" as const })) };
  const row = { makeId: 1, modelId: 10, year: 2024 };

  test("disjoint specification and exterior markets are never offered, overlapping ones are", () => {
    expect(listAppearancePackages(synthetic, { ...row, anyMarket: true }).map(p => p.specificationId))
      .toEqual(["overlap", "spec-only", "unscoped", "visual-only"]);
    for (const market of ["US", "GB", "CA", "MX", "DE", "JP"]) {
      expect(listAppearancePackages(synthetic, { ...row, market }).map(p => p.specificationId)).not.toContain("disjoint");
    }
    expect(listAppearancePackages(synthetic, { ...row, anyMarket: true })).toEqual(unionOverMarkets(synthetic, row, ["US", "GB", "CA", "MX", "DE", "JP"]));
    expect(listAppearancePackages(synthetic, { ...row, market: "CA" }).map(p => p.specificationId)).toEqual(["overlap", "unscoped"]);
  });
  test("a graph replaced or extended after a query is re-indexed", () => {
    const g: IdentityGraph = { ...synthetic, identities: [...synthetic.identities], catalogLinks: [...synthetic.catalogLinks] };
    expect(listAppearancePackages(g, { ...row, year: 2025, anyMarket: true })).toEqual([]);
    g.identities.push(...pkg("late", "Late"));
    g.catalogLinks.push({ ...common, identityId: "late", year: 2024, modelId: 10, relation: "offered-on" });
    expect(listAppearancePackages(g, { ...row }).map(p => p.specificationId)).toEqual(["late", "unscoped"]);
  });

  test("offers the Camaro IROC-Z on the 1985-1990 US Camaro, and lists the aero panels only while the base car had none", () => {
    const camaro = (year: number) => getModels({ year, makeId: 467 }).find(m => m.modelName.toUpperCase() === "CAMARO" && m.vehicleTypeId === 2)!.modelId;
    for (let year = 1985; year <= 1990; year++) {
      const [pkg, ...rest] = getAppearancePackages({ makeId: 467, modelId: camaro(year), year, market: "US" });
      expect(rest).toEqual([]);
      expect(pkg.slug).toBe("iroc-z");
      expect(pkg.exteriorDifferences.includes("side_skirts")).toBe(year < 1988);
    }
    for (const year of [1984, 1991]) expect(getAppearancePackages({ makeId: 467, modelId: camaro(year), year, market: "US" })).toEqual([]);
  });

  test("offers the RAV4 GR SPORT on the 2026 RAV4 in Canada and the US, never as a row of its own", () => {
    const rav4 = (year: number) => getModels({ year, makeId: 448 }).find(m => m.modelName === "RAV4" && m.vehicleTypeId === 7)!.modelId;
    for (const market of ["CA", "US"]) {
      const [pkg, ...rest] = getAppearancePackages({ makeId: 448, modelId: rav4(2026), year: 2026, market });
      expect(rest).toEqual([]);
      expect(pkg.slug).toBe("gr-sport");
      expect(pkg.exteriorDifferences).toEqual(["grille", "front_bumper", "wheels", "spoiler"]);
    }
    expect(getAppearancePackages({ makeId: 448, modelId: rav4(2025), year: 2025, market: "US" })).toEqual([]);
    expect(getAppearancePackages({ makeId: 448, modelId: rav4(2026), year: 2026, market: "AU" })).toEqual([]);
    expect(getModels({ year: 2026, makeId: 448 }).filter(m => /RAV4.*GR.?SPORT/i.test(m.modelName))).toEqual([]);
  });
});
