import { describe, expect, test } from "bun:test";
import { answerHeight, answerProps, placeAnswer } from "./popup.js";

const props = (thread: Record<string, unknown> = {}, rest: Record<string, unknown> = {}) => ({
  board: '[null,"/b.json"]', rev: 5, terminal: "t1",
  thread: { id: "pub", title: "公開", outcome: "PR を作ってよいか", options: ["作る", "まだ"], confirm: ["作る"], multiple: false, ...thread },
  ...rest,
});

describe("answerProps", () => {
  test("reads the question as a waiting thread", () => {
    expect(answerProps(props())).toEqual({
      board: '[null,"/b.json"]', rev: 5, terminal: "t1",
      thread: { id: "pub", title: "公開", status: "waiting", outcome: "PR を作ってよいか", options: ["作る", "まだ"], multiple: false, confirm: ["作る"], cards: [] },
    });
  });

  test("drops options it can't send and confirms for options not offered", () => {
    const read = answerProps(props({ options: ["A", "B\x1b", ""], confirm: ["B\x1b", "A"] }));
    expect(read.thread.options).toEqual(["A"]);
    expect(read.thread.confirm).toEqual(["A"]);
  });

  test("is null without what sending needs", () => {
    expect(answerProps(null)).toBeNull();
    expect(answerProps(props({}, { terminal: "" }))).toBeNull();
    expect(answerProps(props({}, { rev: "5" }))).toBeNull();
    expect(answerProps(props({ id: "Bad id" }))).toBeNull();
    expect(answerProps(props({ outcome: "" }))).toBeNull();
    expect(answerProps(props({ options: [1] }))).toBeNull();
  });
});

describe("placeAnswer", () => {
  test("spans the panel under the pressed row", () => {
    expect(placeAnswer(368, 1, 900, 140, 130)).toEqual({ at: { x: 908, y: 140 }, width: 352 });
  });

  test("divides the width by zoom but keeps window px for the position", () => {
    expect(placeAnswer(736, 2, 1800, 280, 260)).toEqual({ at: { x: 1816, y: 280 }, width: 352 });
  });

  test("falls back to just under the pointer, then to the pointer itself", () => {
    expect(placeAnswer(368, 1, 900, null, 130)).toEqual({ at: { x: 908, y: 142 }, width: 352 });
    expect(placeAnswer(368, 1, null, 140, 130)).toEqual({ at: "pointer", width: 352 });
    expect(placeAnswer(368, 1, 900, null, null)).toEqual({ at: "pointer", width: 352 });
  });

  test("uses the default width before the panel has a size", () => {
    expect(placeAnswer(null, 1, 900, 140, 130).width).toBe(360);
    expect(placeAnswer(150, 1, 900, 140, 130).width).toBe(200);
  });
});

describe("answerHeight", () => {
  const thread = answerProps(props()).thread;

  test("grows with the question and the options, within bounds", () => {
    const short = answerHeight({ ...thread, options: [], confirm: [] });
    const long = answerHeight({ ...thread, outcome: "あ".repeat(200) });
    expect(short).toBeGreaterThanOrEqual(140);
    expect(long).toBeGreaterThan(answerHeight(thread));
    expect(answerHeight({ ...thread, outcome: "あ".repeat(5000) })).toBe(560);
  });

  test("keeps room for the confirm row and the multiple-choice hint", () => {
    const plain = answerHeight({ ...thread, confirm: [] });
    expect(answerHeight(thread)).toBeGreaterThan(plain);
    expect(answerHeight({ ...thread, confirm: [], multiple: true })).toBeGreaterThan(plain);
  });

  test("needs less height when it is wider", () => {
    const long = { ...thread, outcome: "あ".repeat(120) };
    expect(answerHeight(long, 800)).toBeLessThan(answerHeight(long, 360));
  });

  test("wraps many options onto more rows", () => {
    const many = { ...thread, confirm: [] as string[], options: Array.from({ length: 8 }, (_, i) => `選択肢 ${i} の長いラベル`) };
    expect(answerHeight(many)).toBeGreaterThan(answerHeight({ ...thread, confirm: [] }) + 60);
  });
});
