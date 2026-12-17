import { describe, expect, test } from "bun:test";
import { cleanReveals, next, sync, syncAll, unread } from "./reveal.js";

describe("sync", () => {
  test("a new thread opens its first card", () => {
    expect(sync(undefined, 3)).toEqual({ revealed: 1, known: 3 });
    expect(sync(undefined, 0)).toEqual({ revealed: 0, known: 0 });
  });

  test("new cards open one at a time, only for someone caught up", () => {
    expect(sync({ revealed: 2, known: 2 }, 4)).toEqual({ revealed: 3, known: 4 });
    expect(sync({ revealed: 1, known: 2 }, 4)).toEqual({ revealed: 1, known: 4 });
    expect(sync({ revealed: 0, known: 0 }, 2)).toEqual({ revealed: 1, known: 2 });
  });

  test("fewer cards cut the state down", () => {
    expect(sync({ revealed: 3, known: 4 }, 1)).toEqual({ revealed: 1, known: 1 });
    expect(sync({ revealed: 1, known: 4 }, 2)).toEqual({ revealed: 1, known: 2 });
  });

  test("an unchanged count changes nothing", () => {
    const r = { revealed: 1, known: 3 };
    expect(sync(r, 3)).toBe(r);
  });
});

describe("next", () => {
  test("opens one more, up to the count", () => {
    expect(next({ revealed: 1, known: 3 }, 3)).toEqual({ revealed: 2, known: 3 });
    expect(next({ revealed: 3, known: 3 }, 3)).toEqual({ revealed: 3, known: 3 });
  });
});

describe("helpers", () => {
  test("unread counts cards not yet opened", () => {
    expect(unread({ revealed: 1, known: 3 }, 3)).toBe(2);
    expect(unread(undefined, 2)).toBe(2);
  });

  test("syncAll forgets threads that are gone", () => {
    const out = syncAll({ a: { revealed: 1, known: 1 }, gone: { revealed: 2, known: 2 } }, [{ id: "a", cards: [1, 2] }, { id: "b", cards: [1] }]);
    expect(out).toEqual({ a: { revealed: 2, known: 2 }, b: { revealed: 1, known: 1 } });
  });

  test("cleanReveals ignores broken stores", () => {
    expect(cleanReveals(undefined)).toEqual({});
    expect(cleanReveals([])).toEqual({});
    expect(cleanReveals({ a: { revealed: 1, known: 2 }, b: { revealed: "x" }, c: null })).toEqual({ a: { revealed: 1, known: 2 } });
  });
});
