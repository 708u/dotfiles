import { describe, expect, test } from "bun:test";
import { BODY_MIN, HANDLE_WIDTH, SIDEBAR_MIN, SIDE_BY_SIDE, SLOT_SIDE, SLOT_STACKED, draggedWidth, layoutFor, savedWidth, sidebarWidth } from "./layout.js";

describe("layoutFor", () => {
  test("stacks everything below the side-by-side width", () => {
    expect(layoutFor(368)).toEqual({ kind: "stacked", slot: SLOT_STACKED });
    expect(layoutFor(SIDE_BY_SIDE - 1, 300)).toEqual({ kind: "stacked", slot: SLOT_STACKED });
  });

  test("gives the body what the sidebar and the grip leave", () => {
    expect(layoutFor(1000)).toEqual({ kind: "side", sidebar: 280, body: 1000 - 280 - HANDLE_WIDTH, slot: SLOT_SIDE });
    expect(layoutFor(1000, 400)).toEqual({ kind: "side", sidebar: 400, body: 1000 - 400 - HANDLE_WIDTH, slot: SLOT_SIDE });
  });
});

describe("slot", () => {
  test("is shorter side by side, where the options fit on fewer rows", () => {
    expect(SLOT_SIDE).toBe(140);
    expect(SLOT_STACKED).toBe(176);
  });
});

describe("sidebarWidth", () => {
  test("defaults to a share of the panel within 240 to 320", () => {
    expect(sidebarWidth(null, 720)).toBe(240);
    expect(sidebarWidth(null, 1000)).toBe(280);
    expect(sidebarWidth(null, 1400)).toBe(320);
  });

  test("keeps a dragged width between the minimum and what leaves the body its room", () => {
    expect(sidebarWidth(500, 1400)).toBe(500);
    expect(sidebarWidth(100, 1400)).toBe(SIDEBAR_MIN);
    expect(sidebarWidth(900, 1000)).toBe(1000 - BODY_MIN - HANDLE_WIDTH);
  });

  test("still leaves the minimum when the panel is too narrow for both", () => {
    expect(sidebarWidth(300, 560)).toBe(SIDEBAR_MIN);
  });
});

describe("draggedWidth", () => {
  test("moves by the pointer's distance in element px", () => {
    expect(draggedWidth(280, 900, 960, 1)).toBe(340);
    expect(draggedWidth(280, 1800, 1920, 2)).toBe(340);
    expect(draggedWidth(280, 900, 850, 1)).toBe(230);
  });
});

describe("savedWidth", () => {
  test("reads a positive number and nothing else", () => {
    expect(savedWidth("300")).toBe(300);
    expect(savedWidth(null)).toBeNull();
    expect(savedWidth("")).toBeNull();
    expect(savedWidth("x")).toBeNull();
    expect(savedWidth("-5")).toBeNull();
  });
});
