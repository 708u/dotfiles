import { describe, expect, test } from "bun:test";
import { PROJECT_COLORS, assignColors } from "./colors.js";

const sp = (...ids: string[]) => ids.map((id) => ({ id, name: id }));

describe("assignColors", () => {
  test("gives new spaces the colors fewest spaces use, in palette order on a tie", () => {
    const { colors, changed } = assignColors(sp("a", "b", "c"), { a: "ansi3" });
    expect(colors).toEqual({ a: "ansi3", b: PROJECT_COLORS[0], c: PROJECT_COLORS[2] });
    expect(changed).toBe(true);
  });

  test("reuses colors once every one is taken", () => {
    const ids = PROJECT_COLORS.map((_, i) => `s${i}`);
    const { colors } = assignColors(sp(...ids, "extra"), {});
    expect(ids.map((id) => colors[id])).toEqual(PROJECT_COLORS);
    expect(colors.extra).toBe(PROJECT_COLORS[0]);
  });

  test("keeps stored colors, including a picked #rrggbb, so adding a space moves nothing", () => {
    const stored = { a: "#123456", b: "ansi6" };
    const { colors } = assignColors(sp("new", "a", "b"), stored);
    expect(colors.a).toBe("#123456");
    expect(colors.b).toBe("ansi6");
    expect(colors.new).toBe("ansi3");
  });

  test("gives the home space (~) no color", () => {
    const { colors, changed } = assignColors([{ id: "h", name: "~" }], {});
    expect(colors).toEqual({});
    expect(changed).toBe(false);
  });

  test("drops colors of spaces that are gone", () => {
    const { colors, changed } = assignColors(sp("a"), { a: "ansi6", gone: "ansi3" });
    expect(colors).toEqual({ a: "ansi6" });
    expect(changed).toBe(true);
  });

  test("reports no change when every space already has its color", () => {
    expect(assignColors(sp("a"), { a: "ansi6" }).changed).toBe(false);
  });

  test("does not modify the stored record", () => {
    const stored = { a: "ansi6" };
    assignColors(sp("a", "b"), stored);
    expect(stored).toEqual({ a: "ansi6" });
  });
});
