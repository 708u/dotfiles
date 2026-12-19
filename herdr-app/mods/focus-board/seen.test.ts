import { describe, expect, test } from "bun:test";
import { cleanSeenCounts, keepSeen, scrollTarget, unseen } from "./seen.js";

describe("unseen", () => {
  test("counts the cards added since the topic was last shown", () => {
    expect(unseen(2, 5)).toBe(3);
    expect(unseen(5, 5)).toBe(0);
  });

  test("counts every card of a topic never shown", () => {
    expect(unseen(undefined, 3)).toBe(3);
  });

  test("is never negative when cards were removed", () => {
    expect(unseen(4, 2)).toBe(0);
  });
});

describe("keepSeen", () => {
  test("forgets topics that are gone", () => {
    expect(keepSeen({ a: 1, gone: 2 }, [{ id: "a" }, { id: "b" }])).toEqual({ a: 1 });
  });
});

describe("cleanSeenCounts", () => {
  test("keeps only counts", () => {
    expect(cleanSeenCounts({ a: 2, b: -1, c: 1.5, d: "3", e: 0 })).toEqual({ a: 2, e: 0 });
  });

  test("reads a store in another shape as nothing seen", () => {
    expect(cleanSeenCounts(undefined)).toEqual({});
    expect(cleanSeenCounts([])).toEqual({});
    expect(cleanSeenCounts({ a: { revealed: 1, known: 2 } })).toEqual({});
  });
});

describe("scrollTarget", () => {
  test("starts a topic just switched to at its first card", () => {
    expect(scrollTarget(null, "a", 3)).toBe(0);
    expect(scrollTarget({ thread: "b", count: 5 }, "a", 3)).toBe(0);
  });

  test("goes to the first card added while the topic is shown", () => {
    expect(scrollTarget({ thread: "a", count: 3 }, "a", 5)).toBe(3);
  });

  test("stays put otherwise", () => {
    expect(scrollTarget({ thread: "a", count: 3 }, "a", 3)).toBeNull();
    expect(scrollTarget({ thread: "a", count: 3 }, "a", 2)).toBeNull();
    expect(scrollTarget(null, "a", 0)).toBeNull();
  });
});
