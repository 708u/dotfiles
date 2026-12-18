import { describe, expect, test } from "bun:test";
import { livePending, pressOption } from "./choice.js";

const thread = { id: "pub", options: ["push して PR を作る", "まだ作らない", "削除する"], confirm: ["push して PR を作る", "削除する"], multiple: false };

describe("pressOption", () => {
  test("sends an ordinary option at once and drops a pick", () => {
    expect(pressOption(null, thread, "まだ作らない", 1)).toEqual({ pending: null, send: "まだ作らない" });
    expect(pressOption({ thread: "pub", option: "削除する", rev: 1 }, thread, "まだ作らない", 1)).toEqual({ pending: null, send: "まだ作らない" });
  });

  test("picks an option to confirm instead of sending it", () => {
    expect(pressOption(null, thread, "push して PR を作る", 3)).toEqual({ pending: { thread: "pub", option: "push して PR を作る", rev: 3 }, send: null });
  });

  test("lets go when the picked option is pressed again, and moves to another one", () => {
    const picked = { thread: "pub", option: "push して PR を作る", rev: 3 };
    expect(pressOption(picked, thread, "push して PR を作る", 3)).toEqual({ pending: null, send: null });
    expect(pressOption(picked, thread, "削除する", 3)).toEqual({ pending: { thread: "pub", option: "削除する", rev: 3 }, send: null });
  });

  test("leaves multiple-choice questions and unknown options alone", () => {
    expect(pressOption(null, { ...thread, multiple: true }, "push して PR を作る", 1)).toEqual({ pending: null, send: null });
    expect(pressOption(null, thread, "gone", 1)).toEqual({ pending: null, send: null });
  });
});

describe("livePending", () => {
  const picked = { thread: "pub", option: "削除する", rev: 3 };
  const board = (changes: Record<string, unknown> = {}, rev = 3) => ({ rev, threads: [{ ...thread, status: "waiting", ...changes }] });

  test("keeps a pick while the board stays as it was", () => {
    expect(livePending(picked, board())).toBe(picked);
  });

  test("lets go when the board changes or the option is gone", () => {
    expect(livePending(picked, board({}, 4))).toBeNull();
    expect(livePending(picked, board({ status: "active" }))).toBeNull();
    expect(livePending(picked, board({ confirm: [] }))).toBeNull();
    expect(livePending(picked, board({ multiple: true }))).toBeNull();
    expect(livePending(picked, null)).toBeNull();
    expect(livePending(null, board())).toBeNull();
  });
});
