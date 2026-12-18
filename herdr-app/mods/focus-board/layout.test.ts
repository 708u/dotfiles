import { describe, expect, test } from "bun:test";
import { SIDE_BY_SIDE, layoutFor } from "./layout.js";

describe("layoutFor", () => {
  test("stacks everything below the side-by-side width", () => {
    expect(layoutFor(368)).toEqual({ kind: "stacked" });
    expect(layoutFor(SIDE_BY_SIDE - 1)).toEqual({ kind: "stacked" });
  });

  test("puts the list in a sidebar whose share is kept within bounds", () => {
    expect(layoutFor(SIDE_BY_SIDE)).toEqual({ kind: "side", sidebar: 240, body: 479 });
    expect(layoutFor(1000)).toEqual({ kind: "side", sidebar: 280, body: 719 });
    expect(layoutFor(1400)).toEqual({ kind: "side", sidebar: 320, body: 1079 });
  });
});
