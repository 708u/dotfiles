import { describe, expect, test } from "bun:test";
import type { TabInfo } from "herdr";
import { paneCount } from "./panes.js";

const tabs = (...panes: number[]) => panes.map(n => ({ panes: n }) as TabInfo);

describe("paneCount", () => {
  test("is null when the space has fewer than two panes", () => {
    expect(paneCount({ tabs: [] })).toBeNull();
    expect(paneCount({ tabs: tabs(1) })).toBeNull();
  });

  test("counts the panes of a single tab", () => {
    expect(paneCount({ tabs: tabs(3) })).toEqual({ total: 3, tooltip: "3 panes" });
  });

  test("adds up every tab and lists each in the tooltip", () => {
    expect(paneCount({ tabs: tabs(3, 1, 2) })).toEqual({ total: 6, tooltip: "6 panes · tabs 3 + 1 + 2" });
  });
});
