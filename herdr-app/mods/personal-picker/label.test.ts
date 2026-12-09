import { describe, expect, test } from "bun:test";
import type { PaneInfo, TabInfo } from "herdr";
import { label } from "./label.js";

const tab = (name: string, named: boolean) => ({ name, named }) as TabInfo;
const pane = (title: string, agent = true) =>
  ({ title, terminal: "t1", program: { key: "claude", name: "Claude Code", agent } }) as PaneInfo;

describe("label", () => {
  test("an unnamed tab is called by its terminal's name, then its program, then Terminal", () => {
    expect(label(tab("2", false), pane("zsh", false), "build")).toBe("build");
    expect(label(tab("2", false), pane("zsh", false), undefined)).toBe("Claude Code");
    expect(label(tab("2", false), undefined, undefined)).toBe("Terminal");
  });

  test("a named tab keeps its name when no agent runs in it", () => {
    expect(label(tab("notes", true), pane("vim notes.md", false), "build")).toBe("notes");
  });

  test("an unnamed agent tab shows its title without the status glyph", () => {
    expect(label(tab("2", false), pane("✳ Fix the picker", true), "build")).toBe("Fix the picker");
  });

  test("drops a [ ! ] or [ . ] marker after the glyph", () => {
    expect(label(tab("2", false), pane("✳ [ ! ] Needs review"), undefined)).toBe("Needs review");
    expect(label(tab("2", false), pane("[ . ] Waiting"), undefined)).toBe("Waiting");
  });

  test("a tab named after its program shows the agent's title", () => {
    expect(label(tab("Claude Code", true), pane("✳ Fix the picker"), undefined)).toBe("Fix the picker");
  });

  test("a tab someone named otherwise keeps its name over the title", () => {
    expect(label(tab("picker", true), pane("✳ Fix the picker"), undefined)).toBe("picker");
  });

  test("ignores titles that say nothing about the work", () => {
    const base = (title: string) => label(tab("2", false), pane(title), "build");
    expect(base("✳ ")).toBe("build");
    expect(base("t1")).toBe("build");
    expect(base("Claude Code")).toBe("build");
    expect(base("✳ Claude")).toBe("build");
    expect(base("me@host: ~")).toBe("build");
    expect(base("✳ ~/src/dotfiles")).toBe("build");
    expect(base("/usr/local")).toBe("build");
    expect(base("C:\\Users")).toBe("build");
  });
});
