import { describe, expect, test } from "bun:test";
import { filterTerms, matchesTerms } from "./filter.js";

describe("filterTerms", () => {
  test("splits on any whitespace and lowercases", () => {
    expect(filterTerms("  Dotfiles\tHERDR  ")).toEqual(["dotfiles", "herdr"]);
  });

  test("returns no terms for an empty filter", () => {
    expect(filterTerms("   ")).toEqual([]);
  });
});

describe("matchesTerms", () => {
  const names = ["dotfiles", "Picker tests", "claude"];

  test("matches when every term appears in some name", () => {
    expect(matchesTerms(["dot", "picker"], names)).toBe(true);
  });

  test("does not match when one term is missing", () => {
    expect(matchesTerms(["dot", "codex"], names)).toBe(false);
  });

  test("matches everything without terms", () => {
    expect(matchesTerms([], names)).toBe(true);
  });
});
