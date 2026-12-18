import { describe, expect, test } from "bun:test";
import { withAlpha } from "./color.js";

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
