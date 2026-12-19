import { describe, expect, test } from "bun:test";
import { current, normalizeBoard, normalizeVisual, parseBoard, progress, resolved, unresolved } from "./state.js";
import { SAMPLE } from "./sample.js";
// NOTE: the CLI in the focus-board skill writes the boards this mod reads.
import { applyOps, emptyBoard, svgProblem as cliSvgProblem } from "../../../.config/claude/skills/focus-board/scripts/ops.js";
import { svgProblem } from "./svg.js";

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
  test("reads the text and normalizes each visual", () => {
    const board = normalizeBoard({ overview: { text: "今の話題", visuals: [{ type: "list", items: ["a", 3, "b"] }, { type: "chart" }] } });
    expect(board.overview).toEqual({ text: "今の話題", visuals: [{ type: "list", items: ["a", "b"], ordered: false }] });
  });

  test("reads an older board's single visual as a list of one", () => {
    expect(normalizeBoard({ overview: { text: "x", visual: { type: "change", before: "前", after: "後" } } }).overview)
      .toEqual({ text: "x", visuals: [{ type: "change", before: "前", after: "後" }] });
    expect(normalizeBoard({ overview: { text: "x", visual: null } }).overview).toEqual({ text: "x", visuals: [] });
  });

  test("is null without a text", () => {
    for (const overview of [undefined, null, "x", { text: 3 }, { text: "" }, { visuals: [{ type: "list", items: ["a"] }] }]) {
      expect(normalizeBoard({ overview }).overview).toBeNull();
    }
  });
});

describe("markdown and svg", () => {
  test("keep markdown with text", () => {
    expect(normalizeVisual({ type: "markdown", text: "## a" })).toEqual({ type: "markdown", text: "## a" });
    expect(normalizeVisual({ type: "markdown", text: "" })).toBeNull();
    expect(normalizeVisual({ type: "markdown" })).toBeNull();
  });

  test("keep only figures the rules allow", () => {
    expect(normalizeVisual({ type: "svg", source: ' <svg viewBox="0 0 10 10"></svg> ' })).toEqual({ type: "svg", source: '<svg viewBox="0 0 10 10"></svg>' });
    expect(normalizeVisual({ type: "svg", source: '<svg viewBox="0 0 10 10"><script/></svg>' })).toBeNull();
    expect(normalizeVisual({ type: "svg", source: '<svg><a href="x"/></svg>' })).toBeNull();
    expect(normalizeVisual({ type: "svg" })).toBeNull();
  });

  test("the CLI and the mod accept and refuse the same figures", () => {
    const wrap = (inner: string) => `<svg viewBox="0 0 10 10">${inner}</svg>`;
    const cases = [
      wrap(""), wrap('<use href="#a"/>'), `\n${wrap("\n")}\n`, wrap("<script/>"), wrap("<STYLE/>"), wrap("<foreignObject/>"), wrap("<image/>"),
      wrap('<use href="a.svg#b"/>'), wrap("<a href=x/>"), wrap('<a href="javascript:x"/>'), wrap('<g onload="x"/>'),
      '<svg width="1"></svg>', '<svg viewBox="0 0 0 1"></svg>', "<g/>", wrap(" ".repeat(16000)),
    ];
    for (const source of cases) expect([source, svgProblem(source) === null]).toEqual([source, cliSvgProblem(source) === null]);
  });
});

describe("table", () => {
  test("keeps rows with one cell per column", () => {
    expect(normalizeVisual({ type: "table", columns: ["a", "b"], rows: [["1", "2"], ["1"], "x", ["3", 4]] }))
      .toEqual({ type: "table", columns: ["a", "b"], rows: [["1", "2"], ["3", ""]] });
  });

  test("is null without columns or without a row that fits", () => {
    expect(normalizeVisual({ type: "table", columns: ["a", "b"], rows: [["1"]] })).toBeNull();
    expect(normalizeVisual({ type: "table", columns: [], rows: [] })).toBeNull();
    expect(normalizeVisual({ type: "table", columns: "a", rows: [["1"]] })).toBeNull();
    expect(normalizeVisual({ type: "table", columns: ["a"], rows: "x" })).toBeNull();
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

describe("multiple", () => {
  test("is true only on a waiting thread with options", () => {
    const board = normalizeBoard({ threads: [
      thread("w", "waiting", { options: ["A", "B"], multiple: true }),
      thread("n", "waiting", { options: [], multiple: true }),
      thread("o", "open", { options: ["A"], multiple: true }),
      thread("s", "waiting", { options: ["A"], multiple: "yes" }),
      thread("old", "waiting", { options: ["A"] }),
    ] });
    expect(board.threads.map(t => t.multiple)).toEqual([true, false, false, false, false]);
  });
});

describe("confirm", () => {
  test("keeps labels of offered options on a waiting thread only", () => {
    const board = normalizeBoard({ threads: [
      thread("w", "waiting", { options: ["A", "B"], confirm: ["A", "gone", 3] }),
      thread("o", "open", { options: ["A"], confirm: ["A"] }),
      thread("old", "waiting", { options: ["A"] }),
    ] });
    expect(board.threads.map(t => t.confirm)).toEqual([["A"], [], []]);
  });
});

describe("recommended", () => {
  test("keeps the label of an offered option on a waiting thread only", () => {
    const board = normalizeBoard({ threads: [
      thread("w", "waiting", { options: ["A", "B"], recommended: "B" }),
      thread("gone", "waiting", { options: ["A"], recommended: "C" }),
      thread("bad", "waiting", { options: ["A"], recommended: 1 }),
      thread("o", "open", { options: ["A"], recommended: "A" }),
      thread("old", "waiting", { options: ["A"] }),
    ] });
    expect(board.threads.map(t => t.recommended)).toEqual(["B", null, null, null, null]);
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
      { op: "overview", text: "届け方を話している", visuals: [{ type: "change", before: "前", after: "後" }, { type: "table", columns: ["a", "b"], rows: [["1", ""]] }] },
      { op: "thread", id: "transport", title: "データをどう届けるか" },
      { op: "thread", id: "ask", title: "置き場所" },
      { op: "focus", id: "transport" },
      { op: "card", thread: "transport", role: "fact", title: "HTML は使えない", visual: { type: "flow", nodes: ["A", "B"], edges: ["書く"] } },
      { op: "card", thread: "transport", role: "decision", title: "label で知らせる", note: "補足", visual: { type: "code", lang: "sh", text: "hc label t1 a=b" } },
      { op: "wait", id: "ask", ask: "panel でよいか", options: [{ label: "よい", recommended: true }, "別の場所"] },
    ]);
    expect(errors).toEqual([]);
    const read = normalizeBoard(JSON.parse(JSON.stringify(board)));
    expect(read.title).toBe("会話の主題");
    expect(read.overview).toEqual({ text: "届け方を話している", visuals: [{ type: "change", before: "前", after: "後" }, { type: "table", columns: ["a", "b"], rows: [["1", ""]] }] });
    expect(read.threads.map(t => [t.id, t.status, t.outcome, t.options, t.recommended, t.cards.length])).toEqual([["transport", "active", null, [], null, 2], ["ask", "waiting", "panel でよいか", ["よい", "別の場所"], "よい", 0]]);
    expect(read.threads[0].cards[0].visual).toEqual({ type: "flow", nodes: ["A", "B"], edges: ["書く"], highlight: null });
    expect(read.threads[0].cards[1]).toEqual({ id: 2, role: "decision", title: "label で知らせる", note: "補足", visual: { type: "code", lang: "sh", text: "hc label t1 a=b" } });
  });

  test("the sample has every visual and every status", () => {
    const board = normalizeBoard(JSON.parse(JSON.stringify(SAMPLE)));
    expect(board).toEqual(SAMPLE);
    expect(new Set(board.threads.flatMap(t => t.cards.map(c => c.visual?.type).filter(Boolean)))).toEqual(new Set(["flow", "compare", "change", "list", "terms", "code", "table", "markdown"]));
    expect(new Set(board.threads.map(t => t.status))).toEqual(new Set(["open", "active", "waiting", "done", "dropped"]));
  });
});
