import { describe, expect, test } from "bun:test";
import type { SpaceInfo } from "herdr";
import { assignColors, EMOJI } from "./marks.js";

const leading = (name: string) => EMOJI.exec(name)?.[0] ?? null;

describe("EMOJI", () => {
  test("takes the whole leading emoji, with its selector, modifier or joined parts", () => {
    expect(leading("\u{1F680} launch")).toBe("\u{1F680}");
    expect(leading("1\u{FE0F}\u{20E3} first")).toBe("1\u{FE0F}\u{20E3}");
    expect(leading("\u{1F1EF}\u{1F1F5} trip")).toBe("\u{1F1EF}\u{1F1F5}");
    expect(leading("\u{1F44D}\u{1F3FD} ok")).toBe("\u{1F44D}\u{1F3FD}");
    expect(leading("\u{1F468}\u{200D}\u{1F4BB} code")).toBe("\u{1F468}\u{200D}\u{1F4BB}");
    expect(leading("\u{2764}\u{FE0F} love")).toBe("\u{2764}\u{FE0F}");
  });

  test("takes a newer pictograph drawn as emoji without a selector", () => {
    expect(leading("\u{1F5A5} server")).toBe("\u{1F5A5}");
  });

  test("takes no letter, digit or text-style symbol", () => {
    expect(leading("dotfiles")).toBeNull();
    expect(leading("1 thing")).toBeNull();
    expect(leading("\u{00A9} notes")).toBeNull();
  });
});

describe("assignColors", () => {
  const space = (id: string, name = id) => ({ id, name }) as SpaceInfo;

  test("gives each new space the least used color, the first in the palette on a tie", () => {
    const colors: Record<string, string> = { x: "ansi6", y: "ansi3", z: "ansi3" };
    expect(assignColors(colors, [space("x"), space("a"), space("b"), space("c")])).toBe(true);
    expect(colors).toEqual({ x: "ansi6", y: "ansi3", z: "ansi3", a: "ansi4", b: "ansi5", c: "ansi2" });
  });

  test("does not count a custom color", () => {
    const colors: Record<string, string> = { x: "#123456" };
    assignColors(colors, [space("a")]);
    expect(colors.a).toBe("ansi6");
  });

  test("leaves spaces with a color and the home space alone", () => {
    const colors: Record<string, string> = { x: "ansi1" };
    expect(assignColors(colors, [space("x"), space("home", "~")])).toBe(false);
    expect(colors).toEqual({ x: "ansi1" });
  });
});
