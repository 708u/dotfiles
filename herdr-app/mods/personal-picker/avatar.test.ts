import { describe, expect, test } from "bun:test";
import { spaceAvatar } from "./avatar.js";

describe("spaceAvatar", () => {
  test("uses the first letter, uppercased, of a name without a leading emoji", () => {
    expect(spaceAvatar("dotfiles")).toBe("D");
    expect(spaceAvatar("éclair")).toBe("É");
  });

  test("falls back to ? for an empty name", () => {
    expect(spaceAvatar("")).toBe("?");
  });

  test("keeps a pictograph drawn as emoji without VS16", () => {
    expect(spaceAvatar("🖥 server")).toBe("🖥");
  });

  test("keeps the selector after a text-default pictograph", () => {
    expect(spaceAvatar("❤️ love")).toBe("❤️");
  });

  test("keeps a skin tone modifier with its base", () => {
    expect(spaceAvatar("👍🏽 ok")).toBe("👍🏽");
  });

  test("keeps every part of a ZWJ sequence", () => {
    expect(spaceAvatar("👨‍👩‍👧 family")).toBe("👨‍👩‍👧");
  });

  test("keeps both regional indicators of a flag", () => {
    expect(spaceAvatar("🇯🇵 tokyo")).toBe("🇯🇵");
  });

  test("keeps a keycap whole", () => {
    expect(spaceAvatar("1️⃣ first")).toBe("1️⃣");
  });

  test("treats a plain leading digit as a letter", () => {
    expect(spaceAvatar("9lives")).toBe("9");
  });
});
