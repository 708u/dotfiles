import { describe, expect, test } from "bun:test";
import { current, normalizeBoard, parseBoard, progress, resolved, unresolved } from "./state.js";
import { SAMPLE } from "./sample.js";
// NOTE: the CLI in the focus-board skill writes the boards this mod reads.
import { applyOps, emptyBoard } from "../../../.config/claude/skills/focus-board/scripts/ops.js";

const thread = (id: string, status: string, extra: Record<string, unknown> = {}) => ({ id, title: id.toUpperCase(), status, cards: [] as unknown[], ...extra });

describe("normalizeBoard", () => {
  test("defaults unknown statuses and roles, drops bad visuals and untitled items", () => {
    const board = normalizeBoard({
      version: 1, title: "t", rev: 5,
      threads: [
        thread("a", "thinking", { cards: [
          { id: 1, role: "rumor", title: "x", visual: { type: "chart" } },
          { id: 2, title: "" },
          { id: 3, role: "risk", title: "y", visual: { type: "flow", nodes: ["A", "B", "C"], edges: ["one"], highlight: 9 } },
        ] }),
        { id: "b" },
        thread("a", "done"),
      ],
    });
    expect(board.threads).toHaveLength(1);
    const [a] = board.threads;
    expect(a.status).toBe("open");
    expect(a.cards.map(c => [c.role, c.visual])).toEqual([
      ["fact", null],
      ["risk", { type: "flow", nodes: ["A", "B", "C"], edges: ["one", ""], highlight: null }],
    ]);
  });

  test("keeps one active thread", () => {
    const board = normalizeBoard({ threads: [thread("a", "active"), thread("b", "active")] });
    expect(board.threads.map(t => t.status)).toEqual(["active", "open"]);
  });

  test("rejects what isn't a version 1 board", () => {
    expect(parseBoard("{")).toBeNull();
    expect(parseBoard("[]")).toBeNull();
    expect(parseBoard(JSON.stringify({ version: 2, threads: [] }))).toBeNull();
    expect(parseBoard(JSON.stringify({ version: 1 }))).toEqual({ title: "", rev: 0, overview: null, threads: [] });
  });
});

describe("overview", () => {
  test("reads the text and normalizes the visual", () => {
    const board = normalizeBoard({ overview: { text: "今の話題", visual: { type: "list", items: ["a", 3, "b"] } } });
    expect(board.overview).toEqual({ text: "今の話題", visual: { type: "list", items: ["a", "b"], ordered: false } });
    expect(normalizeBoard({ overview: { text: "x", visual: { type: "chart" } } }).overview).toEqual({ text: "x", visual: null });
  });

  test("is null without a text", () => {
    for (const overview of [undefined, null, "x", { text: 3 }, { text: "" }, { visual: { type: "list", items: ["a"] } }]) {
      expect(normalizeBoard({ overview }).overview).toBeNull();
    }
  });
});

describe("terminal safety", () => {
  test("drops threads whose id isn't a plain name", () => {
    const board = normalizeBoard({ threads: [thread("ok-1", "open"), thread("Bad", "open"), thread("a b", "open"), thread("x\x1b", "open")] });
    expect(board.threads.map(t => t.id)).toEqual(["ok-1"]);
  });

  test("drops options with control characters", () => {
    const board = normalizeBoard({ threads: [thread("w", "waiting", { options: ["A", "B\x1b[2J", "C\n", "D\x9b"] })] });
    expect(board.threads[0].options).toEqual(["A"]);
  });
});

describe("options", () => {
  test("keeps string options only on a waiting thread", () => {
    const board = normalizeBoard({ threads: [
      thread("w", "waiting", { options: ["A", 3, "", "B"] }),
      thread("o", "open", { options: ["A", "B"] }),
      thread("x", "waiting", { options: "A" }),
      thread("old", "waiting"),
    ] });
    expect(board.threads.map(t => t.options)).toEqual([["A", "B"], [], [], []]);
  });
});

describe("ordering", () => {
  const board = normalizeBoard({ threads: [thread("d1", "done"), thread("o1", "open"), thread("w1", "waiting"), thread("x", "dropped"), thread("a", "active"), thread("o2", "open"), thread("d2", "done")] });

  test("unresolved threads are active, waiting, then open, each in order", () => {
    expect(unresolved(board).map(t => t.id)).toEqual(["a", "w1", "o1", "o2"]);
    expect(resolved(board).map(t => t.id)).toEqual(["d1", "x", "d2"]);
  });

  test("current follows active, then waiting, open and the last done", () => {
    expect(current(board).id).toBe("a");
    const only = (statuses: string[]) => current(normalizeBoard({ threads: statuses.map((s, i) => thread(`t${i}`, s)) }))?.id;
    expect(only(["open", "waiting"])).toBe("t1");
    expect(only(["done", "open"])).toBe("t1");
    expect(only(["done", "dropped", "done"])).toBe("t2");
    expect(only([])).toBeUndefined();
  });

  test("progress leaves dropped threads out", () => {
    expect(progress(board)).toEqual({ done: 2, total: 6 });
  });
});

describe("boards the CLI writes", () => {
  test("survive normalization unchanged", () => {
    const { board, errors } = applyOps(emptyBoard(), [
      { op: "board", title: "会話の主題" },
      { op: "overview", text: "届け方を話している", visual: { type: "change", before: "前", after: "後" } },
      { op: "thread", id: "transport", title: "データをどう届けるか" },
      { op: "thread", id: "ask", title: "置き場所" },
      { op: "focus", id: "transport" },
      { op: "card", thread: "transport", role: "fact", title: "HTML は使えない", visual: { type: "flow", nodes: ["A", "B"], edges: ["書く"] } },
      { op: "card", thread: "transport", role: "decision", title: "label で知らせる", note: "補足", visual: { type: "code", lang: "sh", text: "hc label t1 a=b" } },
      { op: "wait", id: "ask", ask: "panel でよいか", options: ["よい", "別の場所"] },
    ]);
    expect(errors).toEqual([]);
    const read = normalizeBoard(JSON.parse(JSON.stringify(board)));
    expect(read.title).toBe("会話の主題");
    expect(read.overview).toEqual({ text: "届け方を話している", visual: { type: "change", before: "前", after: "後" } });
    expect(read.threads.map(t => [t.id, t.status, t.outcome, t.options, t.cards.length])).toEqual([["transport", "active", null, [], 2], ["ask", "waiting", "panel でよいか", ["よい", "別の場所"], 0]]);
    expect(read.threads[0].cards[0].visual).toEqual({ type: "flow", nodes: ["A", "B"], edges: ["書く"], highlight: null });
    expect(read.threads[0].cards[1]).toEqual({ id: 2, role: "decision", title: "label で知らせる", note: "補足", visual: { type: "code", lang: "sh", text: "hc label t1 a=b" } });
  });

  test("the sample has every visual and every status", () => {
    const board = normalizeBoard(JSON.parse(JSON.stringify(SAMPLE)));
    expect(board).toEqual(SAMPLE);
    expect(new Set(board.threads.flatMap(t => t.cards.map(c => c.visual?.type).filter(Boolean)))).toEqual(new Set(["flow", "compare", "change", "list", "terms", "code"]));
    expect(new Set(board.threads.map(t => t.status))).toEqual(new Set(["open", "active", "waiting", "done", "dropped"]));
  });
});
