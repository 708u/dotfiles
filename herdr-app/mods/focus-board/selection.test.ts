import { describe, expect, test } from "bun:test";
import { cleanSeen, livePick, overviewKey, overviewUpdated, pickThread, shownThread } from "./selection.js";
import type { Board, Overview, Status, Thread } from "./state.js";

const thread = (id: string, status: Status): Thread => ({ id, title: id, status, outcome: null, options: [], multiple: false, confirm: [], recommended: null, cards: [] });
const overview: Overview = { text: "the whole conversation", visuals: [] };
const board = (threads: Thread[], o: Overview | null = overview): Board => ({ title: "", rev: 1, overview: o, threads });

describe("shownThread", () => {
  test("shows the topic in progress when nothing is picked", () => {
    const b = board([thread("a", "open"), thread("b", "active")]);
    expect(shownThread(b, null)).toBe(b.threads[1]);
  });

  test("shows the topic picked", () => {
    const b = board([thread("a", "active"), thread("b", "open")]);
    expect(shownThread(b, "b")).toBe(b.threads[1]);
  });

  test("falls back to the default when the pick is gone", () => {
    const b = board([thread("a", "active")]);
    expect(shownThread(b, "gone")).toBe(b.threads[0]);
  });

  test("shows nothing without topics", () => {
    expect(shownThread(board([]), null)).toBeNull();
    expect(shownThread(null, "a")).toBeNull();
  });
});

describe("livePick", () => {
  test("keeps a pick only while its topic is on the board", () => {
    expect(livePick("a", board([thread("a", "open")]))).toBe("a");
    expect(livePick("gone", board([thread("a", "open")]))).toBeNull();
    expect(livePick("a", null)).toBeNull();
    expect(livePick(null, board([thread("a", "open")]))).toBeNull();
  });
});

describe("pickThread", () => {
  test("leaves no pick for the topic the default shows", () => {
    const b = board([thread("a", "waiting"), thread("b", "open")]);
    expect(pickThread(b, b.threads[0])).toBeNull();
    expect(pickThread(board([thread("c", "active")]), thread("c", "active"))).toBeNull();
  });

  test("picks any other topic", () => {
    const b = board([thread("a", "active"), thread("b", "done")]);
    expect(pickThread(b, b.threads[1])).toBe("b");
  });
});

describe("overviewUpdated", () => {
  test("is updated on a board never seen", () => {
    expect(overviewUpdated(overview, null)).toBe(true);
  });

  test("is read once seen, until the overview changes", () => {
    const seen = overviewKey(overview);
    expect(overviewUpdated(overview, seen)).toBe(false);
    expect(overviewUpdated({ ...overview, text: "changed" }, seen)).toBe(true);
    expect(overviewUpdated({ ...overview, visuals: [{ type: "list", items: ["x"], ordered: false }] }, seen)).toBe(true);
  });

  test("is never updated without an overview", () => {
    expect(overviewUpdated(null, null)).toBe(false);
  });
});

describe("cleanSeen", () => {
  test("keeps only a key", () => {
    expect(cleanSeen("abc")).toBe("abc");
    expect(cleanSeen(undefined)).toBeNull();
    expect(cleanSeen("")).toBeNull();
    expect(cleanSeen(3)).toBeNull();
  });
});
