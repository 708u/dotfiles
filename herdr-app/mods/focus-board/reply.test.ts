import { describe, expect, test } from "bun:test";
import { replyText, sendError } from "./reply.js";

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

describe("sendError", () => {
  test("shows the first line of stderr", () => {
    expect(sendError("\nerror: no such terminal\nmore")).toBe("error: no such terminal");
  });

  test("falls back when stderr says nothing", () => {
    expect(sendError("")).toBe("Could not send");
    expect(sendError(undefined)).toBe("Could not send");
  });
});
