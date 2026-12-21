import { describe, expect, test } from "bun:test";
import { applyOps, emptyBoard, summary } from "./ops";
import { HOOK_PREAMBLE, hookBoard, hookContext, hookSession, safeKey } from "./session";

describe("hookSession", () => {
  test("answers only after a compaction or a resume", () => {
    expect(hookSession(JSON.stringify({ session_id: "abc", source: "compact" }))).toBe("abc");
    expect(hookSession(JSON.stringify({ session_id: "abc", source: "resume" }))).toBe("abc");
    for (const source of ["startup", "clear", undefined]) expect(hookSession(JSON.stringify({ session_id: "abc", source }))).toBeNull();
  });

  test("ignores input it can't use", () => {
    for (const stdin of ["", "not json", "null", "[]", JSON.stringify({ source: "compact" }), JSON.stringify({ source: "compact", session_id: 3 }), JSON.stringify({ source: "compact", session_id: "" })]) {
      expect(hookSession(stdin)).toBeNull();
    }
  });
});

describe("hookBoard", () => {
  test("reads the board the session wrote", () => {
    const { board } = applyOps(emptyBoard(), [{ op: "board", title: "主題" }, { op: "thread", id: "a", title: "A" }]);
    expect(hookBoard(JSON.stringify(board))).toEqual(board);
  });

  test("is null without a readable version 1 board", () => {
    for (const text of [null, "", "{", JSON.stringify({ version: 2, threads: [] })]) expect(hookBoard(text)).toBeNull();
  });
});

describe("hookContext", () => {
  test("puts the instructions before the board as show prints it", () => {
    const { board } = applyOps(emptyBoard(), [{ op: "board", title: "主題" }, { op: "thread", id: "a", title: "A" }, { op: "card", thread: "a", role: "fact", title: "x" }]);
    expect(hookContext(board)).toBe(`${HOOK_PREAMBLE}\n\n${summary(board, true)}`);
  });
});

describe("safeKey", () => {
  test("keeps file-name-safe characters only", () => {
    expect(safeKey("1f2e-3d4c_5.b")).toBe("1f2e-3d4c_5.b");
    expect(safeKey("../a b")).toBe("..-a-b");
  });
});
