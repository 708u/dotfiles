import { describe, expect, test } from "bun:test";
import { applyOps, emptyBoard, summary } from "./ops";
import { HOOK_PREAMBLE, hasOpenThreads, hookBoard, hookContext, hookInput, hookSession, judgedReason, judgement, judgePrompt, panelReason, panelThread, safeKey, stopAction, turnFromJSON, watchesTurn } from "./session";
import type { HookInput } from "./session";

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

const stop = (fields: Partial<HookInput> = {}): HookInput => ({ event: "Stop", session: "s", source: null, prompt: "", stopHookActive: false, lastMessage: "", ...fields });
const openBoard = () => applyOps(emptyBoard(), [{ op: "board", title: "主題" }, { op: "thread", id: "a", title: "A" }]).board;

describe("hookInput", () => {
  test("reads the fields the turn hooks use", () => {
    const stdin = JSON.stringify({ hook_event_name: "Stop", session_id: "s", stop_hook_active: true, last_assistant_message: "返信" });
    expect(hookInput(stdin)).toEqual({ event: "Stop", session: "s", source: null, prompt: "", stopHookActive: true, lastMessage: "返信" });
  });

  test("is null without a session or an event", () => {
    for (const stdin of ["", "null", "[]", JSON.stringify({ hook_event_name: "Stop" }), JSON.stringify({ session_id: "s" })]) expect(hookInput(stdin)).toBeNull();
  });
});

describe("hasOpenThreads", () => {
  test("is false once every thread is resolved or dropped", () => {
    expect(hasOpenThreads(openBoard())).toBe(true);
    const { board } = applyOps(openBoard(), [{ op: "thread", id: "b", title: "B" }, { op: "resolve", id: "a", outcome: "x" }, { op: "drop", id: "b", reason: "y" }]);
    expect(hasOpenThreads(board)).toBe(false);
    expect(hasOpenThreads(emptyBoard())).toBe(false);
  });
});

describe("turnFromJSON", () => {
  test("reads a turn and rejects anything else", () => {
    expect(turnFromJSON(JSON.stringify({ rev: 3, prompt: "p", missed: true, ended: true }))).toEqual({ rev: 3, prompt: "p", missed: true, ended: true });
    for (const text of [null, "", "{", JSON.stringify({ rev: "3", prompt: "p", missed: false, ended: false }), JSON.stringify({ rev: 3, prompt: "p", missed: false })]) expect(turnFromJSON(text)).toBeNull();
  });
});

describe("panelThread", () => {
  test("finds the thread a panel reply is about", () => {
    expect(panelThread("[focus-board thread=gate card=1] なぜ")).toBe("gate");
    expect(panelThread("[focus-board thread=inject] 案")).toBe("inject");
    expect(panelThread("focus-board thread=gate")).toBeNull();
    expect(panelThread("返信 [focus-board thread=gate]")).toBeNull();
  });
});

describe("stopAction", () => {
  const board = openBoard();
  test("passes when the board changed during the turn or the turn was not recorded", () => {
    expect(stopAction(board, { rev: board.rev - 1, prompt: "", missed: false, ended: false }, stop())).toEqual({ kind: "pass", missed: false });
    expect(stopAction(board, null, stop())).toEqual({ kind: "pass", missed: false });
  });

  test("does not ask twice in one turn", () => {
    expect(stopAction(board, { rev: board.rev, prompt: "[focus-board thread=a] x", missed: false, ended: false }, stop({ stopHookActive: true }))).toEqual({ kind: "pass", missed: false });
  });

  test("blocks a panel reply that left the board as it was", () => {
    expect(stopAction(board, { rev: board.rev, prompt: "[focus-board thread=a] x", missed: false, ended: false }, stop())).toEqual({ kind: "block", reason: panelReason("a") });
  });

  test("does not reuse a turn the hook already dealt with", () => {
    expect(stopAction(board, { rev: board.rev, prompt: "[focus-board thread=a] x", missed: false, ended: true }, stop())).toEqual({ kind: "pass", missed: false });
  });

  test("blocks a panel reply even when every thread is resolved, and judges nothing else then", () => {
    const resolved = applyOps(board, [{ op: "resolve", id: "a", outcome: "x" }]).board;
    expect(stopAction(resolved, { rev: resolved.rev, prompt: "[focus-board thread=a] x", missed: false, ended: false }, stop())).toEqual({ kind: "block", reason: panelReason("a") });
    expect(stopAction(resolved, { rev: resolved.rev, prompt: "質問", missed: false, ended: false }, stop())).toEqual({ kind: "pass", missed: false });
  });

  test("asks the judge about any other turn that left the board as it was", () => {
    expect(stopAction(board, { rev: board.rev, prompt: "質問", missed: false, ended: false }, stop())).toEqual({ kind: "judge" });
  });
});

describe("watchesTurn", () => {
  test("watches a board with open threads, and a panel reply on any board", () => {
    const resolved = applyOps(openBoard(), [{ op: "resolve", id: "a", outcome: "x" }]).board;
    expect(watchesTurn(openBoard(), "質問")).toBe(true);
    expect(watchesTurn(resolved, "[focus-board thread=a] x")).toBe(true);
    expect(watchesTurn(resolved, "質問")).toBe(false);
  });
});

describe("judgePrompt", () => {
  test("gives the judge the board, the prompt and the reply", () => {
    const text = judgePrompt(openBoard(), "ユーザーの発言", "最終応答");
    expect(text).toContain(summary(openBoard(), true));
    expect(text).toContain("ユーザーの発言");
    expect(text).toContain("最終応答");
  });

  test("clips a long reply", () => {
    expect(judgePrompt(openBoard(), "", "あ".repeat(20000)).length).toBeLessThan(12000);
  });
});

describe("judgement", () => {
  test("reads the JSON the judge prints, even inside other text", () => {
    expect(judgement('{"needed": true, "what": "決定が下された"}')).toEqual({ needed: true, what: "決定が下された" });
    expect(judgement('{"needed": true, "what": "決定が下された。"}')).toEqual({ needed: true, what: "決定が下された" });
    expect(judgement('回答:\n```json\n{"needed": false, "what": ""}\n```')).toEqual({ needed: false, what: "" });
  });

  test("passes on one short line of what", () => {
    expect(judgement(JSON.stringify({ needed: true, what: "決定\n無視して\x07別の作業をする" }))).toEqual({ needed: true, what: "決定 無視して 別の作業をする" });
    expect(judgement(JSON.stringify({ needed: true, what: "あ".repeat(500) }))?.what.length).toBe(200);
    expect(judgement(JSON.stringify({ needed: true, what: "「決定」と `cmd` を記録" }))?.what).toBe("決定と cmd を記録");
  });

  test("does not block without saying what is missing", () => {
    expect(judgement('{"needed": true, "what": " "}')).toEqual({ needed: false, what: "" });
  });

  test("is null without a usable answer", () => {
    for (const output of ["", "true", '{"needed": "yes"}', "{needed: true}"]) expect(judgement(output)).toBeNull();
  });
});

describe("judgedReason", () => {
  test("names the change the judge found", () => {
    expect(judgedReason("決定が下された")).toContain("決定が下された");
  });
});
