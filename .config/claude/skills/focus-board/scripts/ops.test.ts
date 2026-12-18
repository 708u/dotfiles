import { describe, expect, test } from "bun:test";
import { applyOps, emptyBoard, fromJSON, nextRev, summary, width } from "./ops";
import type { Board } from "./ops";

const run = (ops: unknown, board: Board = emptyBoard()) => applyOps(board, ops);
const ok = (ops: unknown, board?: Board) => {
  const result = run(ops, board);
  expect(result.errors).toEqual([]);
  return result.board;
};
const base = () => ok([{ op: "board", title: "主題" }, { op: "thread", id: "a", title: "A" }, { op: "thread", id: "b", title: "B" }]);

describe("width", () => {
  test("counts Japanese as 2 and ASCII as 1", () => {
    expect(width("abc")).toBe(3);
    expect(width("ひらがなカタカナ漢字")).toBe(20);
    expect(width("（）！")).toBe(6);
    expect(width("mod は HTML")).toBe(11);
  });
});

describe("threads", () => {
  test("thread creates an open thread and renames an existing one", () => {
    const board = ok([{ op: "thread", id: "a", title: "B" }], base());
    expect(board.threads.map(t => [t.id, t.title, t.status])).toEqual([["a", "B", "open"], ["b", "B", "open"]]);
  });

  test("focus moves the active thread", () => {
    let board = ok([{ op: "focus", id: "a" }], base());
    board = ok([{ op: "focus", id: "b" }], board);
    expect(board.threads.map(t => t.status)).toEqual(["open", "active"]);
  });

  test("wait, resolve and drop set the outcome; reopen clears it", () => {
    let board = ok([{ op: "wait", id: "a", ask: "どちら?" }, { op: "resolve", id: "b", outcome: "B にする" }], base());
    expect(board.threads.map(t => [t.status, t.outcome])).toEqual([["waiting", "どちら?"], ["done", "B にする"]]);
    board = ok([{ op: "drop", id: "a", reason: "不要" }, { op: "reopen", id: "b" }], board);
    expect(board.threads.map(t => [t.status, t.outcome])).toEqual([["dropped", "不要"], ["open", null]]);
  });

  test("focus refuses a resolved thread", () => {
    const board = ok([{ op: "resolve", id: "a", outcome: "済み" }], base());
    expect(run([{ op: "focus", id: "a" }], board).errors).toEqual(['ops[0] focus.id: thread "a" は done です。先に reopen してください']);
  });

  test("thread ids are short lowercase words", () => {
    expect(run([{ op: "thread", id: "Bad_ID", title: "x" }]).errors[0]).toStartWith('ops[0] thread.id: "Bad_ID" は');
    expect(run([{ op: "thread", id: "a".repeat(25), title: "x" }]).errors).toHaveLength(1);
  });

  test("at most 7 unresolved threads", () => {
    const ops = Array.from({ length: 8 }, (_, i) => ({ op: "thread", id: `t${i}`, title: "x" }));
    expect(run(ops).errors.at(-1)).toContain("上限 7 個を超えています。先に解決");
    expect(run([...ops, { op: "drop", id: "t0", reason: "統合" }]).errors).toEqual([]);
  });

  test("reset clears everything but keeps card ids moving forward", () => {
    let board = ok([{ op: "card", thread: "a", role: "fact", title: "x" }], base());
    board = ok([{ op: "reset" }, { op: "thread", id: "a", title: "A" }, { op: "card", thread: "a", role: "idea", title: "y" }], board);
    expect(board.title).toBe("");
    expect(board.threads[0].cards[0].id).toBe(2);
  });
});

describe("options", () => {
  test("wait stores options and the summary shows them", () => {
    const board = ok([{ op: "wait", id: "a", ask: "どちら?", options: ["A にする", "B にする"] }], base());
    expect(board.threads[0].options).toEqual(["A にする", "B にする"]);
    expect(summary(board, false)).toContain("waiting a  A  → どちら?  (cards 0)\n  options: A にする | B にする");
  });

  test("other status changes and a wait without options clear them", () => {
    const waiting = () => ok([{ op: "wait", id: "a", ask: "?", options: ["x", "y"] }], base());
    expect(ok([{ op: "wait", id: "a", ask: "?" }], waiting()).threads[0].options).toEqual([]);
    for (const op of [{ op: "focus", id: "a" }, { op: "resolve", id: "a", outcome: "x" }, { op: "drop", id: "a", reason: "x" }, { op: "reopen", id: "a" }]) {
      expect(ok([op], waiting()).threads[0].options).toEqual([]);
    }
  });

  test("checks count, width, newlines and duplicates", () => {
    const wait = (options: unknown) => run([{ op: "wait", id: "a", ask: "?", options }], base()).errors;
    expect(wait(["x"])).toEqual(["ops[0] wait.options: 個数 1 が下限 2 を下回っています"]);
    expect(wait(["a", "b", "c", "d", "e"])).toEqual(["ops[0] wait.options: 個数 5 が上限 4 を超えています"]);
    expect(wait(["x", "あ".repeat(17)])).toEqual(["ops[0] wait.options[1]: 幅 34 が上限 32 を超えています (全角 16 文字まで)"]);
    expect(wait(["x", "a\nb"])).toEqual(["ops[0] wait.options[1]: 改行を含められません"]);
    expect(wait(["x", "x"])).toEqual(['ops[0] wait.options[1]: "x" が重複しています']);
    expect(wait("x")).toEqual(["ops[0] wait.options: 配列で指定してください"]);
  });

  test("a board written before options existed still loads", () => {
    const old = { version: 1, title: "t", rev: 1, next_card: 1, threads: [{ id: "a", title: "A", status: "waiting", outcome: "?", cards: [] }] };
    expect(fromJSON(old).threads[0].options).toEqual([]);
  });
});

describe("control characters", () => {
  test("are refused in every text field", () => {
    const errors = run([
      { op: "board", title: "a\x1bb" },
      { op: "card", thread: "a", role: "fact", title: "t\x07", note: "n\x9b" },
      { op: "wait", id: "b", ask: "?", options: ["x", "y\x1b"] },
    ], base()).errors;
    expect(errors).toEqual([
      "ops[0] board.title: 制御文字 U+001B を含められません",
      "ops[1] card.title: 制御文字 U+0007 を含められません",
      "ops[1] card.note: 制御文字 U+009B を含められません",
      "ops[2] wait.options[1]: 制御文字 U+001B を含められません",
    ]);
  });

  test("are refused in visuals, where code text may only break lines", () => {
    const card = (visual: unknown) => run([{ op: "card", thread: "a", role: "fact", title: "x", visual }], base()).errors;
    expect(card({ type: "flow", nodes: ["A", "B"], edges: ["\x1b"] })).toEqual(["ops[0] card.visual.edges[0]: 制御文字 U+001B を含められません"]);
    expect(card({ type: "code", lang: "sh\x00", text: "ok\n\tindent" })).toEqual([
      "ops[0] card.visual.lang: 制御文字 U+0000 を含められません",
      "ops[0] card.visual.text の 2 行目: 制御文字 U+0009 を含められません",
    ]);
    expect(card({ type: "code", text: "one\r\ntwo" })).toEqual(["ops[0] card.visual.text の 1 行目: 制御文字 U+000D を含められません"]);
    expect(card({ type: "code", text: "one\ntwo" })).toEqual([]);
    expect(card({ type: "terms", items: [{ term: "t", meaning: "m\x7f" }] })).toEqual(["ops[0] card.visual.items[0].meaning: 制御文字 U+007F を含められません"]);
  });
});

describe("overview", () => {
  test("replaces the whole overview each time and doesn't count as a card", () => {
    let board = ok([
      { op: "overview", text: "Focus panel の設計を話している", visuals: [{ type: "flow", nodes: ["A", "B"], edges: ["→"] }] },
      { op: "card", thread: "a", role: "fact", title: "1" },
      { op: "card", thread: "a", role: "fact", title: "2" },
    ], base());
    expect(board.overview).toEqual({ text: "Focus panel の設計を話している", visuals: [{ type: "flow", nodes: ["A", "B"], edges: ["→"] }] });
    board = ok([{ op: "overview", text: "次の話題" }], board);
    expect(board.overview).toEqual({ text: "次の話題", visuals: [] });
    expect(summary(board, false).split("\n").slice(0, 2)).toEqual(["主題  resolved 0/2", "overview: 次の話題"]);
  });

  test("takes up to three visuals and lists their types in the summary", () => {
    const flow = { type: "flow", nodes: ["A", "B"], edges: [""] };
    const table = { type: "table", columns: ["項目", "案"], rows: [["A", "x"]] };
    const list = { type: "list", items: ["a", "b"] };
    expect(ok([{ op: "overview", text: "x", visuals: [] }], base()).overview.visuals).toEqual([]);
    const board = ok([{ op: "overview", text: "x", visuals: [flow, table, list] }], base());
    expect(summary(board, true).split("\n")[1]).toBe("overview: x  [flow, table, list]");
    expect(run([{ op: "overview", text: "x", visuals: [flow, table, list, list] }], base()).errors).toEqual(["ops[0] overview.visuals: 個数 4 が上限 3 を超えています"]);
  });

  test("refuses the single visual and points to visuals", () => {
    expect(run([{ op: "overview", text: "x", visual: { type: "list", items: ["a", "b"] } }], base()).errors)
      .toEqual(['ops[0] overview.visual: "visual" は使えません。配列の "visuals" で指定してください']);
  });

  test("checks the text and each visual like a card's", () => {
    expect(run([{ op: "overview", text: "あ".repeat(101) }], base()).errors).toEqual(["ops[0] overview.text: 幅 202 が上限 200 を超えています (全角 100 文字まで)"]);
    expect(run([{ op: "overview", text: "a\nb" }], base()).errors).toEqual(["ops[0] overview.text: 改行を含められません"]);
    expect(run([{ op: "overview", text: "a\x1b" }], base()).errors).toEqual(["ops[0] overview.text: 制御文字 U+001B を含められません"]);
    expect(run([{ op: "overview" }], base()).errors).toEqual(["ops[0] overview.text: 必須の項目です"]);
    expect(run([{ op: "overview", text: "x", visuals: [{ type: "list", items: ["a"] }, null] }], base()).errors).toEqual([
      "ops[0] overview.visuals[0].items: 個数 1 が下限 2 を下回っています",
      "ops[0] overview.visuals[1]: オブジェクトで指定してください",
    ]);
  });

  test("reset clears it; older boards load, a single visual becoming a list of one", () => {
    expect(ok([{ op: "overview", text: "x" }, { op: "reset" }], base()).overview).toBeNull();
    const old = { version: 1, title: "t", rev: 1, next_card: 1, threads: [] as unknown[] };
    expect(fromJSON(old).overview).toBeNull();
    const single = { ...old, overview: { text: "x", visual: { type: "list", items: ["a", "b"], ordered: false } } };
    expect(fromJSON(single).overview).toEqual({ text: "x", visuals: [{ type: "list", items: ["a", "b"], ordered: false }] });
    expect(fromJSON({ ...old, overview: { text: "x", visual: null } }).overview).toEqual({ text: "x", visuals: [] });
  });
});

describe("markdown", () => {
  const card = (visual: unknown) => run([{ op: "card", thread: "a", role: "fact", title: "x", visual }], base()).errors;

  test("accepts lines of markdown", () => {
    const board = ok([{ op: "card", thread: "a", role: "fact", title: "x", visual: { type: "markdown", text: "## 見出し\n- 項目\n" } }], base());
    expect(board.threads[0].cards[0].visual).toEqual({ type: "markdown", text: "## 見出し\n- 項目" });
    expect(summary(ok([{ op: "overview", text: "x", visuals: [{ type: "markdown", text: "a" }, { type: "svg", source: '<svg viewBox="0 0 1 1"></svg>' }] }], base()), false).split("\n")[1])
      .toBe("overview: x  [markdown, svg]");
  });

  test("limits lines and total width, and refuses control characters", () => {
    expect(card({ type: "markdown", text: Array.from({ length: 25 }, () => "a").join("\n") })).toEqual(["ops[0] card.visual.text: 個数 25 が上限 24 を超えています"]);
    expect(card({ type: "markdown", text: `${"あ".repeat(300)}\n${"あ".repeat(301)}` })).toEqual(["ops[0] card.visual.text: 幅 1202 が上限 1200 を超えています (全角 600 文字まで)"]);
    expect(card({ type: "markdown", text: "a\tb" })).toEqual(["ops[0] card.visual.text: 制御文字 U+0009 を含められません"]);
    expect(card({ type: "markdown" })).toEqual(["ops[0] card.visual.text: 必須の項目です"]);
  });
});

describe("svg", () => {
  const card = (source: unknown) => run([{ op: "card", thread: "a", role: "fact", title: "x", visual: { type: "svg", source } }], base()).errors;
  const wrap = (inner: string) => `<svg viewBox="0 0 10 10">${inner}</svg>`;

  test("accepts a figure with local references and newlines", () => {
    expect(card(`\n<svg viewBox="0 0 320 120" xmlns="http://www.w3.org/2000/svg">\n<defs><path id="p"/></defs><use href="#p" fill="@accent"/>\n</svg>\n`)).toEqual([]);
  });

  test("names what is refused", () => {
    expect(card(wrap("<script>x</script>"))).toEqual(["ops[0] card.visual.source: <script は使えません"]);
    expect(card(wrap("<Style/>"))).toEqual(["ops[0] card.visual.source: <style は使えません"]);
    expect(card(wrap("<foreignObject/>"))).toEqual(["ops[0] card.visual.source: <foreignObject は使えません"]);
    expect(card(wrap('<image href="#a"/>'))).toEqual(["ops[0] card.visual.source: <image は使えません"]);
    expect(card(wrap('<use href="https://x/y.svg#a"/>'))).toEqual(['ops[0] card.visual.source: href には "#" で始まる値だけ使えます ("https://x/y.svg#a")']);
    expect(card(wrap('<rect onclick="x"/>'))).toEqual(["ops[0] card.visual.source: イベント属性 onclick= は使えません"]);
    expect(card(wrap('<a href="javascript:x"/>'))).toEqual(["ops[0] card.visual.source: javascript: は使えません"]);
    expect(card('<svg width="10"></svg>')).toEqual(["ops[0] card.visual.source: ルートの <svg> に viewBox がありません"]);
    expect(card('<svg viewBox="0 0 -1 10"></svg>')).toEqual(['ops[0] card.visual.source: viewBox "0 0 -1 10" は 4 つの数値で、幅と高さを正の数にしてください']);
    expect(card("<g/>")).toEqual(["ops[0] card.visual.source: <svg で始まり </svg> で終わる必要があります"]);
    expect(card(wrap("\t"))).toEqual(["ops[0] card.visual.source: 制御文字 U+0009 を含められません"]);
    expect(card(wrap(" ".repeat(16000)))[0]).toStartWith("ops[0] card.visual.source: 長さ 16031 が上限 16000 文字を超えています");
  });
});

describe("table", () => {
  const card = (visual: unknown) => run([{ op: "card", thread: "a", role: "fact", title: "x", visual }], base()).errors;

  test("accepts columns with rows of the same length, blank cells included", () => {
    expect(card({ type: "table", columns: ["項目", "現状", "案"], rows: [["A", "", "x"], ["B", "y", " "]] })).toEqual([]);
  });

  test("checks the number of columns and rows", () => {
    expect(card({ type: "table", columns: ["a"], rows: [["x"]] })).toEqual(["ops[0] card.visual.columns: 個数 1 が下限 2 を下回っています"]);
    expect(card({ type: "table", columns: ["a", "b", "c", "d", "e"], rows: [["1", "2", "3", "4", "5"]] })).toEqual(["ops[0] card.visual.columns: 個数 5 が上限 4 を超えています"]);
    expect(card({ type: "table", columns: ["a", "b"], rows: [] })).toEqual(["ops[0] card.visual.rows: 個数 0 が下限 1 を下回っています"]);
    expect(card({ type: "table", columns: ["a", "b"], rows: Array.from({ length: 7 }, () => ["1", "2"]) })).toEqual(["ops[0] card.visual.rows: 個数 7 が上限 6 を超えています"]);
  });

  test("checks that each row has one cell per column", () => {
    expect(card({ type: "table", columns: ["a", "b"], rows: [["1"], ["1", "2"], "x"] })).toEqual([
      "ops[0] card.visual.rows[0]: セル数 1 が columns の数 2 と一致しません",
      "ops[0] card.visual.rows[2]: 配列で指定してください",
    ]);
  });

  test("checks widths, newlines and control characters", () => {
    expect(card({ type: "table", columns: ["あ".repeat(11), "b"], rows: [["x".repeat(41), "a\nb"]] })).toEqual([
      "ops[0] card.visual.columns[0]: 幅 22 が上限 20 を超えています (全角 10 文字まで)",
      "ops[0] card.visual.rows[0][0]: 幅 41 が上限 40 を超えています (全角 20 文字まで)",
      "ops[0] card.visual.rows[0][1]: 改行を含められません",
    ]);
    expect(card({ type: "table", columns: ["a", "b"], rows: [["\t", "\x1b"]] })).toEqual([
      "ops[0] card.visual.rows[0][0]: 制御文字 U+0009 を含められません",
      "ops[0] card.visual.rows[0][1]: 制御文字 U+001B を含められません",
    ]);
  });
});

describe("multiple", () => {
  test("wait stores it and the summary marks the options", () => {
    const board = ok([{ op: "wait", id: "a", ask: "どれ?", options: ["x", "y"], multiple: true }], base());
    expect(board.threads[0].multiple).toBe(true);
    expect(summary(board, false)).toContain("  options (multiple): x | y");
    expect(ok([{ op: "wait", id: "a", ask: "?", options: ["x", "y"] }], base()).threads[0].multiple).toBe(false);
  });

  test("goes back to false wherever the options are cleared", () => {
    const waiting = () => ok([{ op: "wait", id: "a", ask: "?", options: ["x", "y"], multiple: true }], base());
    for (const op of [{ op: "wait", id: "a", ask: "?" }, { op: "focus", id: "a" }, { op: "resolve", id: "a", outcome: "x" }, { op: "drop", id: "a", reason: "x" }, { op: "reopen", id: "a" }]) {
      expect(ok([op], waiting()).threads[0].multiple).toBe(false);
    }
  });

  test("needs options and a boolean", () => {
    expect(run([{ op: "wait", id: "a", ask: "?", multiple: true }], base()).errors).toEqual(["ops[0] wait.multiple: options が無いときは true にできません"]);
    expect(run([{ op: "wait", id: "a", ask: "?", options: ["x", "y"], multiple: "yes" }], base()).errors).toEqual(["ops[0] wait.multiple: true か false で指定してください"]);
  });

  test("a board written before it existed still loads", () => {
    const old = { version: 1, title: "t", rev: 1, next_card: 1, threads: [{ id: "a", title: "A", status: "waiting", outcome: "?", options: ["x", "y"], cards: [] as unknown[] }] };
    expect(fromJSON(old).threads[0].multiple).toBe(false);
  });
});

describe("confirm", () => {
  const options = [{ label: "push して PR を作る", confirm: true }, "まだ作らない", { label: "後で", confirm: false }];

  test("keeps options as labels and lists the ones to confirm", () => {
    const board = ok([{ op: "wait", id: "a", ask: "どうする?", options }], base());
    expect(board.threads[0].options).toEqual(["push して PR を作る", "まだ作らない", "後で"]);
    expect(board.threads[0].confirm).toEqual(["push して PR を作る"]);
    expect(summary(board, false)).toContain("  options: push して PR を作る (confirm) | まだ作らない | 後で");
  });

  test("goes back to empty wherever the options are cleared", () => {
    const waiting = () => ok([{ op: "wait", id: "a", ask: "?", options }], base());
    for (const op of [{ op: "wait", id: "a", ask: "?" }, { op: "wait", id: "a", ask: "?", options: ["x", "y"] }, { op: "focus", id: "a" }, { op: "resolve", id: "a", outcome: "x" }, { op: "drop", id: "a", reason: "x" }, { op: "reopen", id: "a" }]) {
      expect(ok([op], waiting()).threads[0].confirm).toEqual([]);
    }
  });

  test("checks a label like a plain option, and confirm as a boolean", () => {
    const wait = (opts: unknown) => run([{ op: "wait", id: "a", ask: "?", options: opts }], base()).errors;
    expect(wait([{ label: "x", confirm: "yes" }, "y"])).toEqual(["ops[0] wait.options[0].confirm: true か false で指定してください"]);
    expect(wait([{ label: "x", confirm: true, danger: true }, "y"])).toEqual(["ops[0] wait.options[0].danger: 未知の項目です (使える項目: label, confirm)"]);
    expect(wait([{ confirm: true }, "y"])).toEqual(["ops[0] wait.options[0].label: 必須の項目です"]);
    expect(wait([{ label: "x", confirm: true }, "x"])).toEqual(['ops[0] wait.options[1]: "x" が重複しています']);
    expect(wait([{ label: "あ".repeat(17), confirm: true }, "y"])).toEqual(["ops[0] wait.options[0].label: 幅 34 が上限 32 を超えています (全角 16 文字まで)"]);
    expect(wait([{ label: "x\x1b", confirm: true }, "y"])).toEqual(["ops[0] wait.options[0].label: 制御文字 U+001B を含められません"]);
  });

  test("a board written before it existed still loads", () => {
    const old = { version: 1, title: "t", rev: 1, next_card: 1, threads: [{ id: "a", title: "A", status: "waiting", outcome: "?", options: ["x", "y"], cards: [] as unknown[] }] };
    expect(fromJSON(old).threads[0].confirm).toEqual([]);
  });
});

describe("cards", () => {
  test("numbers cards from next_card", () => {
    const board = ok([
      { op: "card", thread: "a", role: "fact", title: "one", note: "補足" },
      { op: "card", thread: "a", role: "decision", title: "two", visual: { type: "list", items: ["x", "y"] } },
    ], base());
    expect(board.threads[0].cards.map(c => [c.id, c.role, c.note])).toEqual([[1, "fact", "補足"], [2, "decision", null]]);
    expect(board.threads[0].cards[1].visual).toEqual({ type: "list", items: ["x", "y"], ordered: false });
    expect(board.next_card).toBe(3);
  });

  test("accepts every visual", () => {
    const visuals = [
      { type: "flow", nodes: ["A", "B", "C"], edges: ["書く", "読む"], highlight: 1 },
      { type: "compare", options: [{ name: "案 A", points: ["速い"] }, { name: "案 B", points: ["安全"], chosen: true }] },
      { type: "change", before: "前", after: "後" },
      { type: "list", items: ["x", "y"], ordered: true },
      { type: "terms", items: [{ term: "mod", meaning: "拡張" }] },
      { type: "code", lang: "sh", text: "make herdr-mods\nmake herdr-test\n" },
    ];
    for (const visual of visuals) {
      expect(run([{ op: "card", thread: "a", role: "fact", title: "x", visual }], base()).errors).toEqual([]);
    }
  });

  test("reports width with the limit and the full-width count", () => {
    const title = "あ".repeat(39);
    expect(run([{ op: "card", thread: "a", role: "fact", title }], base()).errors)
      .toEqual(["ops[0] card.title: 幅 78 が上限 72 を超えています (全角 36 文字まで)"]);
  });

  test("reports every violation and changes nothing", () => {
    const before = base();
    const { board, errors } = run([
      { op: "card", thread: "a", role: "fact", title: "ok" },
      { op: "card", thread: "zzz", role: "guess", title: "" },
      { op: "card", thread: "a", role: "fact", title: "x", visual: { type: "flow", nodes: ["A"], edges: [] } },
    ], before);
    expect(errors).toEqual([
      'ops[1] card.thread: thread "zzz" がありません (先に thread 操作で作成してください)',
      'ops[1] card.role: "guess" は使えません (使える role: fact, idea, decision, question, risk)',
      "ops[1] card.title: 空にできません",
      "ops[2] card.visual.nodes: 個数 1 が下限 2 を下回っています",
      "ops: card が 3 枚あります。1 回の apply で追加できる card は 2 枚までです",
    ]);
    expect(before.threads[0].cards).toEqual([]);
    expect(board.threads[0].cards).toHaveLength(1);
  });

  test("checks visual counts and sizes", () => {
    const card = (visual: unknown) => run([{ op: "card", thread: "a", role: "fact", title: "x", visual }], base()).errors;
    expect(card({ type: "flow", nodes: ["A", "B"], edges: [] })).toEqual(["ops[0] card.visual.edges: 個数 0 が nodes より 1 少ない 1 ではありません"]);
    expect(card({ type: "compare", options: [{ name: "A", points: [] }, { name: "B", points: ["x"] }] }))
      .toEqual(["ops[0] card.visual.options[0].points: 個数 0 が下限 1 を下回っています"]);
    expect(card({ type: "list", items: ["a", "b", "c", "d", "e"] })).toEqual(["ops[0] card.visual.items: 個数 5 が上限 4 を超えています"]);
    expect(card({ type: "code", text: "1\n2\n3\n4\n5\n6\n7" })).toEqual(["ops[0] card.visual.text: 個数 7 が上限 6 を超えています"]);
    expect(card({ type: "code", text: "x".repeat(57) })).toEqual(["ops[0] card.visual.text の 1 行目: 幅 57 が上限 56 を超えています (全角 28 文字まで)"]);
    expect(card({ type: "chart" })[0]).toStartWith('ops[0] card.visual.type: 未知の種類 "chart" です');
  });

  test("names unknown fields so a typo isn't silently dropped", () => {
    expect(run([{ op: "wait", id: "a", outcome: "?" }], base()).errors).toEqual([
      "ops[0] wait.outcome: 未知の項目です (使える項目: id, ask, options, multiple)",
      "ops[0] wait.ask: 必須の項目です",
    ]);
  });
});

describe("limits", () => {
  test("rejects input that isn't a list of operations", () => {
    expect(run({ op: "reset" }).errors).toEqual(["ops: 操作の JSON 配列を渡してください"]);
    expect(run([]).errors).toEqual(["ops: 操作がありません"]);
    expect(run([{ op: "nope" }]).errors[0]).toStartWith('ops[0] op: 未知の操作 "nope" です');
  });
});

describe("files", () => {
  test("fromJSON reads back what applyOps wrote", () => {
    const board = ok([{ op: "card", thread: "a", role: "risk", title: "x" }], base());
    expect(fromJSON(JSON.parse(JSON.stringify(board)))).toEqual(board);
    expect(fromJSON({ version: 2, threads: [] })).toBeNull();
  });

  test("rev always moves forward", () => {
    expect(nextRev(10, 20)).toBe(20);
    expect(nextRev(20, 20)).toBe(21);
  });

  test("summary lists threads in the panel's order", () => {
    const board = ok([{ op: "resolve", id: "a", outcome: "済み" }, { op: "focus", id: "b" }, { op: "card", thread: "b", role: "idea", title: "案" }], base());
    expect(summary(board, true)).toBe(["主題  resolved 1/2", "active  b  B  (cards 1)", "  #1 idea: 案", "done    a  A  → 済み  (cards 0)"].join("\n"));
  });
});
