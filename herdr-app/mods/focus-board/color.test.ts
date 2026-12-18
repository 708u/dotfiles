import { describe, expect, test } from "bun:test";
import { mix, withAlpha } from "./color.js";

describe("mix", () => {
  test("returns either color at the ends", () => {
    expect(String(mix("#102030", "#f0e0d0", 0))).toBe("#102030");
    expect(String(mix("#102030", "#f0e0d0", 1))).toBe("#f0e0d0");
  });

  test("mixes each channel and rounds, keeping two digits", () => {
    expect(String(mix("#282e3b", "#ff6666", 0.16))).toBe("#4a3742");
    expect(String(mix("#000000", "#101010", 0.5))).toBe("#080808");
  });

  test("uses the first six digits of an eight-digit color", () => {
    expect(String(mix("#000000ff", "#ffffff0d", 0.5))).toBe("#808080");
  });

  test("leaves the surface as it is for other forms", () => {
    expect(String(mix("#282e3b", "red", 0.5))).toBe("#282e3b");
    expect(String(mix("rgb(0,0,0)", "#ffffff", 0.5))).toBe("rgb(0,0,0)");
    expect(String(mix("#fff", "#000000", 0.5))).toBe("#fff");
  });
});

describe("withAlpha", () => {
  test("adds the alpha to a six-digit color", () => {
    expect(withAlpha("#1a2B3c", "26")).toBe("#1a2B3c26");
  });

  test("replaces the alpha of an eight-digit color", () => {
    expect(withAlpha("#ffffff0d", "14")).toBe("#ffffff14");
  });

  test("leaves other forms alone", () => {
    for (const color of ["#fff", "#ffff", "red", "rgb(0, 0, 0)", "#gggggg", ""]) expect(String(withAlpha(color, "26"))).toBe(color);
  });
});
