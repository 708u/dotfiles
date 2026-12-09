import { describe, expect, test } from "bun:test";
import { formatShortcut } from "./shortcut.js";

describe("formatShortcut", () => {
  test("joins symbols and the key without spaces on macOS", () => {
    expect(formatShortcut("cmd-k", true)).toBe("⌘K");
  });

  test("names the modifiers and separates them with spaces elsewhere", () => {
    expect(formatShortcut("cmd-k", false)).toBe("Super K");
    expect(formatShortcut("ctrl-shift-t", false)).toBe("Ctrl ⇧ T");
  });

  test("orders modifiers as GPUI does, whatever order they are written in", () => {
    expect(formatShortcut("cmd-shift-alt-ctrl-p", true)).toBe("⌃⌥⇧⌘P");
  });

  test("reads secondary as the platform key on macOS and as control elsewhere", () => {
    expect(formatShortcut("secondary-s", true)).toBe("⌘S");
    expect(formatShortcut("secondary-s", false)).toBe("Ctrl S");
  });

  test("reads modifiers in any case, and an uppercase letter key as shifted", () => {
    expect(formatShortcut("CMD-k", true)).toBe("⌘K");
    expect(formatShortcut("cmd-K", true)).toBe("⇧⌘K");
  });

  test("names special keys and capitalizes the others", () => {
    expect(formatShortcut("escape", true)).toBe("Esc");
    expect(formatShortcut("cmd-pageup", false)).toBe("Super Page Up");
    expect(formatShortcut("f12", true)).toBe("F12");
  });

  test("keeps a minus key at the end of a stroke", () => {
    expect(formatShortcut("cmd--", true)).toBe("⌘-");
  });

  test("drops the typed character written after ->", () => {
    expect(formatShortcut("alt-o->ø", true)).toBe("⌥O");
  });

  test("shows a modifier-only stroke as the first held key in GPUI's order", () => {
    expect(formatShortcut("shift", true)).toBe("⇧");
    expect(formatShortcut("cmd-shift", true)).toBe("⌘⇧");
    expect(formatShortcut("alt-ctrl", false)).toBe("Alt Ctrl");
  });

  test("formats each stroke of a sequence, split on any whitespace", () => {
    expect(formatShortcut("ctrl-k\tctrl-s", true)).toBe("⌃K, ⌃S");
  });

  test("leaves a stroke it cannot read as written", () => {
    expect(formatShortcut("ctrl-hyper-k", true)).toBe("ctrl-hyper-k");
  });

  test("returns nothing without keys", () => {
    expect(formatShortcut(undefined, true)).toBe("");
    expect(formatShortcut("  ", true)).toBe("");
  });
});
