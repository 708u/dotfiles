import { describe, expect, test } from "bun:test";
import { inkOn, mix } from "./color.js";

describe("inkOn", () => {
  test("picks black on light backgrounds and white on dark ones", () => {
    expect(inkOn("#ffffff")).toBe("#000000");
    expect(inkOn("#ffff00")).toBe("#000000");
    expect(inkOn("#000000")).toBe("#ffffff");
    expect(inkOn("#0000ff")).toBe("#ffffff");
  });

  // Black and white contrast equally at a relative luminance of about 0.179, a gray near #767676.
  test("switches to white just below the gray where both contrast equally", () => {
    expect(inkOn("#7a7a7a")).toBe("#000000");
    expect(inkOn("#707070")).toBe("#ffffff");
  });
});

describe("mix", () => {
  test("returns either color at the ends", () => {
    expect(mix("#102030", "#f0e0d0", 0)).toBe("#102030");
    expect(mix("#102030", "#f0e0d0", 1)).toBe("#f0e0d0");
  });

  test("mixes each channel on its own and rounds", () => {
    expect(mix("#ff0000", "#0000ff", 0.25)).toBe("#bf0040");
    expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080");
  });

  test("keeps two digits per channel", () => {
    expect(mix("#000000", "#101010", 0.5)).toBe("#080808");
  });
});
