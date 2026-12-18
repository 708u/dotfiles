import { describe, expect, test } from "bun:test";
import { answeredThread, combineAnswer, latestSent, replyBody, replyText, sendError, sentFromShared } from "./reply.js";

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
    for (const thread of ["", "Bad", "a b", "a\x1b", "-a", "a".repeat(25)]) expect(replyText({ thread, card: null }, "x")).toBeNull();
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

describe("sentFromShared", () => {
  const value = { board: "b1", thread: "pub", body: "作る", rev: 5, at: 100 };

  test("counts for the same board at the same revision", () => {
    expect(sentFromShared(value, "b1", 5)).toEqual({ thread: "pub", body: "作る", rev: 5, at: 100 });
  });

  test("does nothing for another board, another revision or a broken value", () => {
    expect(sentFromShared(value, "b2", 5)).toBeNull();
    expect(sentFromShared(value, "b1", 6)).toBeNull();
    expect(sentFromShared(value, null, 5)).toBeNull();
    expect(sentFromShared({ ...value, thread: "Bad id" }, "b1", 5)).toBeNull();
    expect(sentFromShared({ ...value, body: 3 }, "b1", 5)).toBeNull();
    expect(sentFromShared(null, "b1", 5)).toBeNull();
    expect(sentFromShared("x", "b1", 5)).toBeNull();
  });
});

describe("latestSent", () => {
  const own = { thread: "a", body: "x", rev: 5, at: 100 };
  const popup = { thread: "b", body: "y", rev: 5, at: 200 };

  test("takes whichever was sent last", () => {
    expect(latestSent(own, popup)).toBe(popup);
    expect(latestSent({ ...own, at: 300 }, popup).thread).toBe("a");
    expect(latestSent(own, null)).toBe(own);
    expect(latestSent(null, popup)).toBe(popup);
    expect(latestSent(null, null)).toBeNull();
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
