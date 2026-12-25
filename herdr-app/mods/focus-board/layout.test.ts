import { describe, expect, test } from "bun:test";
import { COMPARE_MIN, FLOW_ACROSS, HEAD_MIN, compareAcross, flowAcross, headCap, textUnits, BAND_MIN, BELOW_MIN, BODY_MIN, HANDLE_WIDTH, OVERVIEW_GAP, OVERVIEW_SHARE, bandCap, draggedHeight, SIDEBAR_MIN, SIDE_BY_SIDE, draggedWidth, layoutFor, overviewCell, overviewOpen, overviewRows, savedWidth, sidebarWidth, LIST_MIN, LIST_SHARE, TABLE_COLUMN_MIN, listCap, tableWidth } from "./layout.js";

describe("layoutFor", () => {
  test("stacks everything below the side-by-side width", () => {
    expect(layoutFor(368)).toEqual({ kind: "stacked" });
    expect(layoutFor(SIDE_BY_SIDE - 1, 300)).toEqual({ kind: "stacked" });
  });

  test("gives the body what the sidebar and the grip leave", () => {
    expect(layoutFor(1000)).toEqual({ kind: "side", sidebar: 280, body: 1000 - 280 - HANDLE_WIDTH });
    expect(layoutFor(1000, 400)).toEqual({ kind: "side", sidebar: 400, body: 1000 - 400 - HANDLE_WIDTH });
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

describe("overviewOpen", () => {
  test("is open side by side and closed when stacked, until the person chooses", () => {
    expect(overviewOpen(null, "side")).toBe(true);
    expect(overviewOpen(null, "stacked")).toBe(false);
  });

  test("follows what was saved", () => {
    expect(overviewOpen("false", "side")).toBe(false);
    expect(overviewOpen("true", "stacked")).toBe(true);
  });

  test("ignores a value that isn't a choice", () => {
    expect(overviewOpen("x", "side")).toBe(true);
    expect(overviewOpen("", "stacked")).toBe(false);
  });
});

describe("overviewCell", () => {
  test("shares the row side by side, gaps left out", () => {
    expect(overviewCell(1000, 3, "side")).toBe((1000 - 2 * OVERVIEW_GAP) / 3);
    expect(overviewCell(1000, 1, "side")).toBe(1000);
  });

  test("gives each the whole row when stacked", () => {
    expect(overviewCell(340, 3, "stacked")).toBe(340);
  });
});

describe("overviewRows", () => {
  test("starts a new row after three visuals side by side", () => {
    expect(overviewRows([], "side")).toEqual([]);
    expect(overviewRows([1, 2, 3], "side")).toEqual([[1, 2, 3]]);
    expect(overviewRows([1, 2, 3, 4, 5], "side")).toEqual([[1, 2, 3], [4, 5]]);
  });

  test("gives each a row of its own when stacked", () => {
    expect(overviewRows([1, 2], "stacked")).toEqual([[1], [2]]);
  });
});

describe("listCap", () => {
  test("is a share of the panel, but at least the minimum", () => {
    expect(listCap(1000)).toBe(1000 * LIST_SHARE);
    expect(listCap(300)).toBe(LIST_MIN);
  });
});

describe("tableWidth", () => {
  test("fills the room until the columns need more", () => {
    expect(tableWidth(314, 5)).toBe(314);
    expect(tableWidth(314, 10)).toBe(10 * TABLE_COLUMN_MIN);
  });
});

describe("bandCap", () => {
  test("defaults to a share of the panel", () => {
    expect(bandCap(null, 1000)).toBe(1000 * OVERVIEW_SHARE);
  });

  test("keeps a dragged height between the minimum and what leaves the topics their room", () => {
    expect(bandCap(300, 1000)).toBe(300);
    expect(bandCap(10, 1000)).toBe(BAND_MIN);
    expect(bandCap(900, 1000)).toBe(1000 - BELOW_MIN);
  });

  test("still leaves the minimum when the panel is too short for both", () => {
    expect(bandCap(200, 300)).toBe(BAND_MIN);
    expect(bandCap(null, 100)).toBe(BAND_MIN);
  });
});

describe("draggedHeight", () => {
  test("moves by the pointer's distance in element px", () => {
    expect(draggedHeight(200, 500, 560, 1)).toBe(260);
    expect(draggedHeight(200, 1000, 1120, 2)).toBe(260);
    expect(draggedHeight(200, 500, 450, 1)).toBe(150);
  });
});

describe("headCap", () => {
  test("takes a share of the panel, never below the minimum", () => {
    expect(headCap(1000)).toBe(350);
    expect(headCap(200)).toBe(HEAD_MIN);
  });
});

describe("textUnits", () => {
  test("counts full-width characters as 2", () => {
    expect(textUnits("abc")).toBe(3);
    expect(textUnits("書く")).toBe(4);
    expect(textUnits("PR を作る")).toBe(9);
  });
});

describe("flowAcross", () => {
  test("lies a short flow across from the usual width", () => {
    expect(flowAcross(FLOW_ACROSS, 3, ["書く", "読む"])).toBe(true);
    expect(flowAcross(FLOW_ACROSS - 1, 3, ["書く", "読む"])).toBe(false);
  });

  test("needs more width for more nodes and longer connectors", () => {
    const edges = Array(6).fill("変換して渡す処理");
    expect(flowAcross(800, 7, edges)).toBe(false);
    expect(flowAcross(1240, 7, edges)).toBe(true);
    expect(flowAcross(700, 7, Array(6).fill(""))).toBe(true);
  });
});

describe("compareAcross", () => {
  test("puts options side by side only when each keeps its width", () => {
    expect(compareAcross(2 * COMPARE_MIN, 2)).toBe(true);
    expect(compareAcross(2 * COMPARE_MIN - 1, 2)).toBe(false);
    expect(compareAcross(600, 4)).toBe(false);
    expect(compareAcross(640, 4)).toBe(true);
  });
});
