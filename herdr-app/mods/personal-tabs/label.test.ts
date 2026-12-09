import { describe, expect, test } from "bun:test";
import type { PaneInfo, TabInfo } from "herdr";
import { clean, label } from "./label.js";

const tab = (name: string, named: boolean) => ({ name, named }) as TabInfo;
const claude = (title: string) =>
  ({ terminal: "t1", title, program: { key: "claude", name: "Claude Code", agent: true } }) as unknown as PaneInfo;
const shell = (title: string) =>
  ({ terminal: "t2", title, program: { key: "shell", name: "zsh", agent: false } }) as unknown as PaneInfo;

describe("clean", () => {
  test("drops a leading status glyph", () => {
    expect(clean("✳ Fix tests")).toBe("Fix tests");
    expect(clean("⠋ Fix tests")).toBe("Fix tests");
  });

  test("keeps a leading bracket or quote", () => {
    expect(clean("[WIP] Fix tests")).toBe("[WIP] Fix tests");
    expect(clean("“Fix” tests")).toBe("“Fix” tests");
  });

  test("drops a bracketed marker after the glyph", () => {
    expect(clean("✳ [ ! ] Review")).toBe("Review");
    expect(clean("[ . ] Review")).toBe("Review");
  });

  test("reads a missing title as empty", () => {
    expect(clean(null)).toBe("");
  });
});

describe("label", () => {
  test("falls back to Terminal without a pane or program", () => {
    expect(label(tab("2", false), undefined)).toBe("Terminal");
  });

  test("keeps a name the person gave when there is no agent", () => {
    expect(label(tab("build", true), shell("make"))).toBe("build");
  });

  test("names an unnamed tab after its program when there is no agent", () => {
    expect(label(tab("2", false), shell("make"))).toBe("zsh");
  });

  test("follows the agent's title on an unnamed tab", () => {
    expect(label(tab("2", false), claude("✳ Fix tests"))).toBe("Fix tests");
  });

  test("follows the agent's title on a tab named after its program", () => {
    expect(label(tab("Claude Code", true), claude("✳ Fix tests"))).toBe("Fix tests");
  });

  test("keeps a name the person gave over the agent's title", () => {
    expect(label(tab("review", true), claude("✳ Fix tests"))).toBe("review");
  });

  test("ignores titles that tell nothing about the work", () => {
    for (const title of ["", "✳ ", "t1", "Claude Code", "✳ Claude", "~/src/dotfiles", "✳ /tmp", "C:\\Users", "me@host"]) {
      expect(label(tab("2", false), claude(title))).toBe("Claude Code");
    }
  });
});
