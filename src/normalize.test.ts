import { describe, expect, it } from "vitest";
import {
  canonicalUpper,
  catalogSlug,
  identityTextKey,
  marketCompactKey,
  marketLineKey,
  pickerNameKey,
  searchTextKey,
} from "./normalize";

describe("shared text normalizers", () => {
  it("normalizes canonical upper-case catalog strings", () => {
    expect(canonicalUpper("  Mercedes-Benz   C-Class  ")).toBe("MERCEDES-BENZ C-CLASS");
  });

  it("preserves + and decimal digits in pickerNameKey", () => {
    expect(pickerNameKey("03+")).toBe("03+");
    expect(pickerNameKey("1.5 Turbo")).toBe("1\u00005turbo");
    expect(pickerNameKey("Coupé")).toBe("coupe");
  });

  it("formats market compact and line keys consistently", () => {
    expect(marketCompactKey("Cee'd SW")).toBe("CEEDSW");
    expect(marketLineKey("Cee'd SW")).toBe("CEE D SW");
  });

  it("expands + to plus in identityTextKey", () => {
    expect(identityTextKey("Lynk & Co 03+")).toBe("lynk co 03 plus");
    expect(identityTextKey("4 Series Gran Coupé")).toBe("4 series gran coupe");
  });

  it("expands & and drops apostrophes in searchTextKey", () => {
    expect(searchTextKey("A&W O'Neil F-150")).toEqual({
      spaced: "a and w oneil f 150",
      compact: "aandwoneilf150",
      tokens: ["a", "and", "w", "oneil", "f", "150"],
    });
  });

  it("produces stable catalog slugs preserving 03+", () => {
    expect(catalogSlug("03+")).toBe("03-plus");
    expect(catalogSlug("Mercedes-Benz")).toBe("mercedes-benz");
  });
});
