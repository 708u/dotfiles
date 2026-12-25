import { describe, expect, test } from "bun:test";
import { answeredThread, combineAnswer, composeReply, replyBody, replyText, sendError } from "./reply.js";

describe("replyText", () => {
  test("prefixes the thread, and the card when there is one", () => {
    expect(replyText({ thread: "transport", card: null }, "label にする")).toBe("[focus-board thread=transport] label にする");
    expect(replyText({ thread: "transport", card: 4 }, "なぜ?")).toBe("[focus-board thread=transport card=4] なぜ?");
  });

  test("puts the body on one line", () => {
    expect(replyText({ thread: "a", card: null }, "  one\ntwo\r\n\n  three  ")).toBe("[focus-board thread=a] one two three");
  });

  test("sends nothing for an empty body", () => {
    expect(replyText({ thread: "a", card: null }, "")).toBeNull();
    expect(replyText({ thread: "a", card: 1 }, " \n \t")).toBeNull();
  });
});

describe("terminal safety", () => {
  test("removes control characters and turns tabs into one space", () => {
    expect(replyText({ thread: "a", card: null }, "red\x1b[31m bell\x07 c1\x9b end\tafter \x7f")).toBe("[focus-board thread=a] red[31m bell c1 end after");
  });

  test("refuses a thread id that isn't a plain name", () => {
    for (const thread of ["", "Bad", "a b", "a\x1b", "-a"]) expect(replyText({ thread, card: null }, "x")).toBeNull();
    expect(replyText({ thread: "a".repeat(200), card: null }, "x")).toContain(`thread=${"a".repeat(200)}]`);
  });

  test("names the card only when its id is a positive integer", () => {
    for (const card of [0, -1, 1.5, Number.NaN]) expect(replyText({ thread: "a", card }, "x")).toBe("[focus-board thread=a] x");
  });
});

describe("combineAnswer", () => {
  const options = ["A", "B", "C"];

  test("joins the picked options in the board's order, then the typed text", () => {
    expect(combineAnswer(options, new Set(["C", "A"]), "")).toBe("A / C");
    expect(combineAnswer(options, new Set(["B"]), "  理由も書く ")).toBe("B / 理由も書く");
    expect(combineAnswer(options, new Set(), "自由入力だけ")).toBe("自由入力だけ");
  });

  test("ignores picks no longer on the board and is null with nothing to send", () => {
    expect(combineAnswer(options, new Set(["gone"]), "")).toBeNull();
    expect(combineAnswer(options, new Set(), "  ")).toBeNull();
  });

  test("goes through replyText's cleaning when sent", () => {
    expect(replyText({ thread: "a", card: null }, combineAnswer(options, new Set(["A"]), "x\x1b\ny"))).toBe("[focus-board thread=a] A / x y");
  });
});

describe("composeReply", () => {
  const multiple = { id: "a", status: "waiting", options: ["x", "y"], multiple: true };

  test("replies to the card picked with what was typed", () => {
    expect(composeReply(multiple, 3, new Set(["x"]), "about this")).toEqual({ target: { thread: "a", card: 3 }, body: "about this" });
    expect(composeReply(multiple, 3, new Set(["x"]), " ")).toBeNull();
  });

  test("joins a multiple-choice question's picks with what was typed", () => {
    expect(composeReply(multiple, null, new Set(["y", "x"]), "and more")).toEqual({ target: { thread: "a", card: null }, body: "x / y / and more" });
    expect(composeReply(multiple, null, new Set(["y"]), "")).toEqual({ target: { thread: "a", card: null }, body: "y" });
    expect(composeReply(multiple, null, new Set(), "")).toBeNull();
  });

  test("sends what was typed otherwise", () => {
    const single = { ...multiple, multiple: false };
    expect(composeReply(single, null, new Set(["x"]), "typed")).toEqual({ target: { thread: "a", card: null }, body: "typed" });
    expect(composeReply({ ...multiple, status: "done" }, null, new Set(["x"]), "typed")).toEqual({ target: { thread: "a", card: null }, body: "typed" });
    expect(composeReply(single, null, new Set(), "  ")).toBeNull();
  });
});

describe("answeredThread", () => {
  const board = { rev: 5, threads: [{ id: "a", status: "waiting" }, { id: "b", status: "active" }] };

  test("names the waiting thread an answer was sent to at this revision", () => {
    expect(answeredThread({ thread: "a", body: "x", rev: 5 }, board)).toBe("a");
  });

  test("lets go once Claude updates the board, or when the thread isn't waiting", () => {
    expect(answeredThread({ thread: "a", body: "x", rev: 4 }, board)).toBeNull();
    expect(answeredThread({ thread: "b", body: "x", rev: 5 }, board)).toBeNull();
    expect(answeredThread({ thread: "gone", body: "x", rev: 5 }, board)).toBeNull();
    expect(answeredThread(null, board)).toBeNull();
    expect(answeredThread({ thread: "a", body: "x", rev: 5 }, null)).toBeNull();
  });
});

describe("replyBody", () => {
  test("is what follows the prefix in replyText", () => {
    const body = " A\n\tB\x1b ";
    expect(replyText({ thread: "a", card: null }, body)).toBe(`[focus-board thread=a] ${replyBody(body)}`);
    expect(replyBody(body)).toBe("A B");
  });
});

describe("sendError", () => {
  test("shows the first line of stderr", () => {
    expect(sendError("\nerror: no such terminal\nmore")).toBe("error: no such terminal");
  });

  test("falls back when stderr says nothing", () => {
    expect(sendError("")).toBe("Could not send");
    expect(sendError(undefined)).toBe("Could not send");
  });
});
