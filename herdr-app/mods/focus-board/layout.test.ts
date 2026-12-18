import { describe, expect, test } from "bun:test";
import { MEDIUM, WIDE, layoutFor } from "./layout.js";

describe("layoutFor", () => {
  test("stacks everything below the medium width", () => {
    expect(layoutFor(368)).toEqual({ kind: "narrow" });
    expect(layoutFor(MEDIUM - 1)).toEqual({ kind: "narrow" });
  });

  test("splits the band from the medium width, with the list's share kept within bounds", () => {
    expect(layoutFor(MEDIUM)).toEqual({ kind: "medium", list: 260, side: 299 });
    expect(layoutFor(800)).toEqual({ kind: "medium", list: 352, side: 447 });
    expect(layoutFor(WIDE - 1)).toEqual({ kind: "medium", list: 420, side: 618 });
  });

  test("splits the whole panel into two columns from the wide width", () => {
    expect(layoutFor(WIDE)).toEqual({ kind: "wide", left: 600, right: 439 });
    expect(layoutFor(1400)).toEqual({ kind: "wide", left: 784, right: 615 });
  });
});
