import { describe, expect, test } from "bun:test";
import { applyOps, emptyBoard, fromJSON, nextRev, parseLinks, summary, webUrl } from "./ops";
import type { Board } from "./ops";

const run = (ops: unknown, board: Board = emptyBoard()) => applyOps(board, ops);
const ok = (ops: unknown, board?: Board) => {
  const result = run(ops, board);
  expect(result.errors).toEqual([]);
  return result.board;
};
const base = () => ok([{ op: "board", title: "主題" }, { op: "thread", id: "a", title: "A" }, { op: "thread", id: "b", title: "B" }]);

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
    expect(run([{ op: "thread", id: "-a", title: "x" }]).errors).toHaveLength(1);
    expect(ok([{ op: "thread", id: "a".repeat(200), title: "x" }]).threads[0].id).toBe("a".repeat(200));
  });

  test("takes any number of threads", () => {
    expect(ok(Array.from({ length: 50 }, (_, i) => ({ op: "thread", id: `t${i}`, title: "x" }))).threads).toHaveLength(50);
  });
});

describe("options", () => {
  test("wait stores options and the summary shows them", () => {
    const board = ok([{ op: "wait", id: "a", ask: "どちら?", options: [{ label: "A にする", recommended: true }, "B にする"] }], base());
    expect(board.threads[0].options).toEqual(["A にする", "B にする"]);
    expect(summary(board, false)).toContain("waiting a  A  → どちら?  (cards 0)\n  options: A にする (recommended) | B にする");
  });

  test("other status changes and a wait without options clear them", () => {
    const waiting = () => ok([{ op: "wait", id: "a", ask: "?", options: [{ label: "x", recommended: true }, "y"] }], base());
    expect(ok([{ op: "wait", id: "a", ask: "?" }], waiting()).threads[0].options).toEqual([]);
    for (const op of [{ op: "focus", id: "a" }, { op: "resolve", id: "a", outcome: "x" }, { op: "drop", id: "a", reason: "x" }, { op: "reopen", id: "a" }]) {
      expect(ok([op], waiting()).threads[0].options).toEqual([]);
    }
  });

  test("takes any number, and checks duplicates", () => {
    const wait = (options: unknown) => run([{ op: "wait", id: "a", ask: "?", options }], base()).errors;
    const x = { label: "x", recommended: true };
    for (const options of [[], ["a"], [x], ["a", "b", "c", "d", "e", "f"]]) expect(wait(options)).toEqual([]);
    expect(wait([x, "x"])).toEqual(['ops[0] wait.options[1]: "x" が重複しています']);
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
      { op: "wait", id: "b", ask: "?", options: [{ label: "x", recommended: true }, "y\x1b"] },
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
    expect(card({ type: "code", lang: "sh\x00", text: "ok\n\x1bindent" })).toEqual([
      "ops[0] card.visual.lang: 制御文字 U+0000 を含められません",
      "ops[0] card.visual.text の 2 行目: 制御文字 U+001B を含められません",
    ]);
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

  test("takes any number of visuals and lists their types in the summary", () => {
    const flow = { type: "flow", nodes: ["A", "B"], edges: [""] };
    const table = { type: "table", columns: ["項目", "案"], rows: [["A", "x"]] };
    const list = { type: "list", items: ["a", "b"] };
    expect(ok([{ op: "overview", text: "x", visuals: [] }], base()).overview.visuals).toEqual([]);
    const board = ok([{ op: "overview", text: "x", visuals: [flow, table, list] }], base());
    expect(summary(board, true).split("\n")[1]).toBe("overview: x  [flow, table, list]");
    expect(ok([{ op: "overview", text: "x", visuals: Array.from({ length: 10 }, () => list) }], base()).overview.visuals).toHaveLength(10);
  });

  test("refuses the single visual and points to visuals", () => {
    expect(run([{ op: "overview", text: "x", visual: { type: "list", items: ["a", "b"] } }], base()).errors)
      .toEqual(['ops[0] overview.visual: "visual" は使えません。配列の "visuals" で指定してください']);
  });

  test("checks the text and each visual like a card's", () => {
    expect(run([{ op: "overview", text: "a\x1b" }], base()).errors).toEqual(["ops[0] overview.text: 制御文字 U+001B を含められません"]);
    expect(run([{ op: "overview" }], base()).errors).toEqual(["ops[0] overview.text: 必須の項目です"]);
    expect(run([{ op: "overview", text: "x", visuals: [{ type: "list", items: [] }, null] }], base()).errors).toEqual([
      "ops[0] overview.visuals[0].items: 個数 0 が下限 1 を下回っています",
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

  test("refuses control characters and a missing text", () => {
    expect(card({ type: "markdown", text: "a\x1bb" })).toEqual(["ops[0] card.visual.text: 制御文字 U+001B を含められません"]);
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
    expect(card(wrap("\x1b"))).toEqual(["ops[0] card.visual.source: 制御文字 U+001B を含められません"]);
  });
});

describe("table", () => {
  const card = (visual: unknown) => run([{ op: "card", thread: "a", role: "fact", title: "x", visual }], base()).errors;

  test("accepts columns with rows of the same length, blank cells included", () => {
    expect(card({ type: "table", columns: ["項目", "現状", "案"], rows: [["A", "", "x"], ["B", "y", " "]] })).toEqual([]);
  });

  test("takes any number of columns and rows, but not none", () => {
    const wide = Array.from({ length: 20 }, () => "x");
    expect(card({ type: "table", columns: wide, rows: Array.from({ length: 100 }, () => wide) })).toEqual([]);
    expect(card({ type: "table", columns: ["a"], rows: [["x"]] })).toEqual([]);
    expect(card({ type: "table", columns: ["a", "b"], rows: [] })).toEqual(["ops[0] card.visual.rows: 個数 0 が下限 1 を下回っています"]);
  });

  test("checks that each row has one cell per column", () => {
    expect(card({ type: "table", columns: ["a", "b"], rows: [["1"], ["1", "2"], "x"] })).toEqual([
      "ops[0] card.visual.rows[0]: セル数 1 が columns の数 2 と一致しません",
      "ops[0] card.visual.rows[2]: 配列で指定してください",
    ]);
  });

  test("checks control characters, in a blank cell too", () => {
    expect(card({ type: "table", columns: ["a", "b"], rows: [["\x07", "\x1b"]] })).toEqual([
      "ops[0] card.visual.rows[0][0]: 制御文字 U+0007 を含められません",
      "ops[0] card.visual.rows[0][1]: 制御文字 U+001B を含められません",
    ]);
  });
});

describe("multiple", () => {
  test("wait stores it and the summary marks the options", () => {
    const board = ok([{ op: "wait", id: "a", ask: "どれ?", options: ["x", "y"], multiple: true }], base());
    expect(board.threads[0].multiple).toBe(true);
    expect(summary(board, false)).toContain("  options (multiple): x | y");
    expect(ok([{ op: "wait", id: "a", ask: "?", options: [{ label: "x", recommended: true }, "y"] }], base()).threads[0].multiple).toBe(false);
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
  const options = [{ label: "push して PR を作る", confirm: true }, { label: "まだ作らない", recommended: true }, { label: "後で", confirm: false }];

  test("keeps options as labels and lists the ones to confirm", () => {
    const board = ok([{ op: "wait", id: "a", ask: "どうする?", options }], base());
    expect(board.threads[0].options).toEqual(["push して PR を作る", "まだ作らない", "後で"]);
    expect(board.threads[0].confirm).toEqual(["push して PR を作る"]);
    expect(summary(board, false)).toContain("  options: push して PR を作る (confirm) | まだ作らない (recommended) | 後で");
  });

  test("goes back to empty wherever the options are cleared", () => {
    const waiting = () => ok([{ op: "wait", id: "a", ask: "?", options }], base());
    for (const op of [{ op: "wait", id: "a", ask: "?" }, { op: "wait", id: "a", ask: "?", options: [{ label: "x", recommended: true }, "y"] }, { op: "focus", id: "a" }, { op: "resolve", id: "a", outcome: "x" }, { op: "drop", id: "a", reason: "x" }, { op: "reopen", id: "a" }]) {
      expect(ok([op], waiting()).threads[0].confirm).toEqual([]);
    }
  });

  test("checks a label like a plain option, and confirm as a boolean", () => {
    const wait = (opts: unknown) => run([{ op: "wait", id: "a", ask: "?", options: opts }], base()).errors;
    const y = { label: "y", recommended: true };
    expect(wait([{ label: "x", confirm: "yes" }, y])).toEqual(["ops[0] wait.options[0].confirm: true か false で指定してください"]);
    expect(wait([{ label: "x", confirm: true, danger: true }, y])).toEqual(["ops[0] wait.options[0].danger: 未知の項目です (使える項目: label, confirm, recommended)"]);
    expect(wait([{ confirm: true }, y])).toEqual(["ops[0] wait.options[0].label: 必須の項目です"]);
    expect(wait([{ label: "x", confirm: true, recommended: true }, "x"])).toEqual(['ops[0] wait.options[1]: "x" が重複しています']);
    expect(wait([{ label: "x\x1b", confirm: true }, y])).toEqual(["ops[0] wait.options[0].label: 制御文字 U+001B を含められません"]);
  });

  test("a board written before it existed still loads", () => {
    const old = { version: 1, title: "t", rev: 1, next_card: 1, threads: [{ id: "a", title: "A", status: "waiting", outcome: "?", options: ["x", "y"], cards: [] as unknown[] }] };
    expect(fromJSON(old).threads[0].confirm).toEqual([]);
  });
});

describe("recommended", () => {
  const wait = (options: unknown, extra: object = {}) => run([{ op: "wait", id: "a", ask: "?", options, ...extra }], base());

  test("stores the label of the recommended option and marks it in the summary", () => {
    const board = ok([{ op: "wait", id: "a", ask: "?", options: ["x", { label: "y", recommended: true }, { label: "z", recommended: false }] }], base());
    expect(board.threads[0].recommended).toBe("y");
    expect(summary(board, false)).toContain("  options: x | y (recommended) | z");
  });

  test("combines with confirm in one pair of parentheses", () => {
    const board = ok([{ op: "wait", id: "a", ask: "?", options: [{ label: "push する", recommended: true, confirm: true }, "まだ"] }], base());
    expect(board.threads[0].recommended).toBe("push する");
    expect(board.threads[0].confirm).toEqual(["push する"]);
    expect(summary(board, false)).toContain("  options: push する (recommended, confirm) | まだ");
  });

  test("takes none or one, but not two", () => {
    for (const extra of [{}, { multiple: true }]) {
      expect(wait(["x", "y"], extra).errors).toEqual([]);
      expect(wait(["x", { label: "y", recommended: false }], extra).board.threads[0].recommended).toBeNull();
      expect(wait([{ label: "x", recommended: true }, "y"], extra).board.threads[0].recommended).toBe("x");
      expect(wait([{ label: "x", recommended: true }, { label: "y", recommended: true }], extra).errors).toEqual(["ops[0] wait.options: recommended を true にできる選択肢は 1 つだけです (2 個あります)"]);
    }
  });

  test("a wait without options needs none", () => {
    expect(wait(undefined).errors).toEqual([]);
    expect(wait(undefined).board.threads[0].recommended).toBeNull();
  });

  test("must be a boolean", () => {
    expect(wait([{ label: "x", recommended: "yes" }, "y"]).errors).toEqual(["ops[0] wait.options[0].recommended: true か false で指定してください"]);
    expect(wait([{ label: "x", recommended: "yes" }, { label: "y", recommended: true }]).errors).toEqual(["ops[0] wait.options[0].recommended: true か false で指定してください"]);
    expect(wait([{ label: "", recommended: true }, "y"]).errors).toEqual(["ops[0] wait.options[0].label: 空にできません"]);
  });

  test("goes back to null wherever the options are cleared", () => {
    const waiting = () => ok([{ op: "wait", id: "a", ask: "?", options: [{ label: "x", recommended: true }, "y"] }], base());
    for (const op of [{ op: "wait", id: "a", ask: "?" }, { op: "wait", id: "a", ask: "?", options: ["x", "y"], multiple: true }, { op: "focus", id: "a" }, { op: "resolve", id: "a", outcome: "x" }, { op: "drop", id: "a", reason: "x" }, { op: "reopen", id: "a" }]) {
      expect(ok([op], waiting()).threads[0].recommended).toBeNull();
    }
    expect(ok([{ op: "thread", id: "c", title: "C" }], base()).threads[2].recommended).toBeNull();
  });

  test("a board written before it existed still loads", () => {
    const old = { version: 1, title: "t", rev: 1, next_card: 1, threads: [{ id: "a", title: "A", status: "waiting", outcome: "?", options: ["x", "y"], cards: [] as unknown[] }] };
    expect(fromJSON(old).threads[0].recommended).toBeNull();
    const written = ok([{ op: "wait", id: "a", ask: "?", options: [{ label: "x", recommended: true }, "y"] }], base());
    expect(fromJSON(JSON.parse(JSON.stringify(written)))).toEqual(written);
  });
});

describe("links", () => {
  const pr = "https://github.com/708u/dotfiles/pull/123";
  const link = (label: string, url: string, bare = false) => ({ kind: "link", label, url, bare });
  const text = (t: string) => ({ kind: "text", text: t });

  test("parses [label](url) and shows the label alone", () => {
    expect(parseLinks(`PR は [#123](${pr}) で出した`)).toEqual([text("PR は "), link("#123", pr), text(" で出した")]);
  });

  test("parses a bare URL, shown as written", () => {
    expect(parseLinks(`see ${pr}`)).toEqual([text("see "), link(pr, pr, true)]);
    expect(parseLinks("http://localhost:3000/a?b=c#d")).toEqual([link("http://localhost:3000/a?b=c#d", "http://localhost:3000/a?b=c#d", true)]);
  });

  test("ends a bare URL before Japanese, spaces, <, > and quotes", () => {
    expect(parseLinks(`${pr}を見る`)).toEqual([link(pr, pr, true), text("を見る")]);
    expect(parseLinks(`<${pr}>`)).toEqual([text("<"), link(pr, pr, true), text(">")]);
    expect(parseLinks(`"${pr}" と`)).toEqual([text('"'), link(pr, pr, true), text('" と')]);
  });

  test("leaves trailing punctuation out of a bare URL", () => {
    expect(parseLinks(`(${pr}).`)).toEqual([text("("), link(pr, pr, true), text(").")]);
    for (const tail of [".", ",", ";", ":", "!", "?", ")", "]", "'", "?!", "),"]) {
      expect(parseLinks(pr + tail)).toEqual([link(pr, pr, true), text(tail)]);
    }
  });

  test("keeps a [label](url) with a bad url as a link, and a bare URL without a host as text", () => {
    expect(parseLinks("[x](ftp://example.com)")).toEqual([link("x", "ftp://example.com")]);
    expect(parseLinks("https://. と http:///a")).toEqual([text("https://. と http:///a")]);
    expect(parseLinks("[](https://example.com)")).toEqual([text("[]("), link("https://example.com", "https://example.com", true), text(")")]);
    expect([pr, "http://a.b", "https://example.com:8080/x"].map(webUrl)).toEqual([true, true, true]);
    expect(["ftp://example.com", "https:example.com", "http:///a", "/pull/1", "example.com", "https://", "javascript:alert(1)", "https://user@evil.example", "HTTPS://example.com"].map(webUrl)).toEqual([false, false, false, false, false, false, false, false, false]);
    expect(["https://[::1]:8080/", "https://Example.COM/a"].map(webUrl)).toEqual([true, true]);
  });

  test("stores the text as written in the fields that take links", () => {
    const cell = `[#123 設計の変更](${pr})`;
    const board = ok([
      { op: "overview", text: `[作業の一覧](${pr})`, visuals: [{ type: "table", columns: ["PR", "状態"], rows: [[cell, "review 中"]] }] },
      { op: "card", thread: "a", role: "fact", title: "x", note: `[note](${pr})`, visual: { type: "list", items: [`[a](${pr})`, "b"] } },
      { op: "card", thread: "a", role: "fact", title: "y", visual: { type: "terms", items: [{ term: "PR", meaning: `[説明](${pr})` }] } },
    ], base());
    expect((board.overview.visuals[0] as { rows: string[][] }).rows[0][0]).toBe(cell);
    expect(board.threads[0].cards[0].note).toBe(`[note](${pr})`);
    const compare = { type: "compare", options: [{ name: "A", points: [`[x](${pr})`] }, { name: "B", points: ["y"] }] };
    expect(run([{ op: "card", thread: "a", role: "fact", title: "x", visual: compare }], base()).errors).toEqual([]);
  });

  test("refuses a bad url and names the field and the link", () => {
    const note = (n: string) => run([{ op: "card", thread: "a", role: "fact", title: "x", note: n }], base()).errors;
    expect(note("[設計](ftp://example.com) と [b](/pull/1)")).toEqual([
      'ops[0] card.note: リンク [設計] の URL "ftp://example.com" は、ホストを持つ http または https の絶対 URL にしてください',
      'ops[0] card.note: リンク [b] の URL "/pull/1" は、ホストを持つ http または https の絶対 URL にしてください',
    ]);
    expect(run([{ op: "overview", text: "[x](javascript:alert)" }], base()).errors).toEqual(['ops[0] overview.text: リンク [x] の URL "javascript:alert" は、ホストを持つ http または https の絶対 URL にしてください']);
  });

  test("leaves the other fields as plain text", () => {
    const bad = "[x](ftp://example.com)";
    expect(run([
      { op: "board", title: bad },
      { op: "thread", id: "c", title: bad },
      { op: "card", thread: "a", role: "fact", title: bad, visual: { type: "flow", nodes: [bad, "B"], edges: ["x"] } },
      { op: "card", thread: "a", role: "fact", title: "x", visual: { type: "code", text: bad } },
      { op: "wait", id: "b", ask: bad, options: [{ label: bad, recommended: true }, "y"] },
      { op: "resolve", id: "c", outcome: bad },
    ], base()).errors).toEqual([]);
    expect(run([{ op: "drop", id: "a", reason: "[x](/y)" }], base()).errors).toEqual([]);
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

  test("reports every violation and changes nothing", () => {
    const before = base();
    const { board, errors } = run([
      { op: "card", thread: "a", role: "fact", title: "ok" },
      { op: "card", thread: "a", role: "fact", title: "ok" },
      { op: "card", thread: "a", role: "fact", title: "ok" },
      { op: "card", thread: "zzz", role: "guess", title: "" },
      { op: "card", thread: "a", role: "fact", title: "x", visual: { type: "flow", nodes: ["A"], edges: [] } },
    ], before);
    expect(errors).toEqual([
      'ops[3] card.thread: thread "zzz" がありません (先に thread 操作で作成してください)',
      'ops[3] card.role: "guess" は使えません (使える role: fact, idea, decision, question, risk)',
      "ops[3] card.title: 空にできません",
      "ops[4] card.visual.nodes: 個数 1 が下限 2 を下回っています",
    ]);
    expect(before.threads[0].cards).toEqual([]);
    expect(board.threads[0].cards).toHaveLength(3);
  });

  test("takes any number of cards at once, and of items in a visual", () => {
    const card = (visual: unknown) => run([{ op: "card", thread: "a", role: "fact", title: "x", visual }], base()).errors;
    expect(card({ type: "flow", nodes: ["A", "B"], edges: [] })).toEqual(["ops[0] card.visual.edges: 個数 0 が nodes より 1 少ない 1 ではありません"]);
    const many = Array.from({ length: 50 }, (_, i) => `${i}`);
    expect(run(many.map(title => ({ op: "card", thread: "a", role: "fact", title })), base()).board.threads[0].cards).toHaveLength(50);
    for (const visual of [
      { type: "flow", nodes: many, edges: many.slice(1) },
      { type: "compare", options: many.map(name => ({ name, points: many })) },
      { type: "compare", options: [{ name: "A", points: [] }] },
      { type: "list", items: many },
      { type: "list", items: ["a"] },
      { type: "terms", items: many.map(term => ({ term, meaning: "x" })) },
    ]) expect(card(visual)).toEqual([]);
    expect(card({ type: "chart" })[0]).toStartWith('ops[0] card.visual.type: 未知の種類 "chart" です');
  });

  test("names unknown fields so a typo isn't silently dropped", () => {
    expect(run([{ op: "wait", id: "a", outcome: "?" }], base()).errors).toEqual([
      "ops[0] wait.outcome: 未知の項目です (使える項目: id, ask, options, multiple)",
      "ops[0] wait.ask: 必須の項目です",
    ]);
  });
});

describe("text length", () => {
  const long = "あ".repeat(5000);
  const lines = Array.from({ length: 500 }, () => long.slice(0, 200)).join("\n");
  const link = `[${long}](https://example.com/${"a".repeat(5000)})`;

  test("every text field takes text of any length and keeps all of it", () => {
    const board = ok([
      { op: "board", title: long },
      { op: "overview", text: link },
      { op: "thread", id: "a", title: long },
      { op: "card", thread: "a", role: "fact", title: long, note: link },
      { op: "wait", id: "a", ask: long, options: [{ label: long, recommended: true }, "y"] },
      { op: "resolve", id: "b", outcome: long },
      { op: "thread", id: "c", title: "C" },
      { op: "drop", id: "c", reason: long },
    ], base());
    const [a, b, c] = board.threads;
    expect([board.title, a.title, a.cards[0].title, a.outcome, a.options[0], b.outcome, c.outcome].every(s => s === long)).toBe(true);
    expect([board.overview.text, a.cards[0].note]).toEqual([link, link]);
  });

  test("every visual takes text of any length and keeps all of it", () => {
    const visuals = [
      { type: "flow", nodes: [long, "B"], edges: [long] },
      { type: "compare", options: [{ name: long, points: [link], chosen: false }, { name: "B", points: ["y"], chosen: true }] },
      { type: "change", before: long, after: long },
      { type: "list", items: [link], ordered: false },
      { type: "terms", items: [{ term: long, meaning: link }] },
      { type: "code", lang: "sh", text: long },
      { type: "code", lang: "sh", text: lines },
      { type: "table", columns: [long, "b"], rows: [[link, "x"]] },
      { type: "markdown", text: long },
      { type: "markdown", text: lines },
      { type: "svg", source: `<svg viewBox="0 0 10 10"><text>${"あ".repeat(20000)}</text></svg>` },
    ];
    for (const visual of visuals) {
      expect(ok([{ op: "card", thread: "a", role: "fact", title: "x", visual }], base()).threads[0].cards[0].visual).toEqual(visual as never);
    }
  });
});

describe("line breaks and tabs", () => {
  test("stay in text, tabs as spaces", () => {
    const board = ok([
      { op: "overview", text: "a\r\nb" },
      { op: "card", thread: "a", role: "fact", title: "x", note: "a\n\tb", visual: { type: "code", text: "one\r\n\ttwo\n" } },
      { op: "card", thread: "a", role: "fact", title: "x", visual: { type: "table", columns: ["a"], rows: [["a\nb"]] } },
      { op: "wait", id: "a", ask: "a\nb" },
    ], base());
    const [first, second] = board.threads[0].cards;
    expect([board.overview.text, first.note, board.threads[0].outcome]).toEqual(["a\nb", "a\n    b", "a\nb"]);
    expect(first.visual).toEqual({ type: "code", lang: "", text: "one\n    two" });
    expect(second.visual).toEqual({ type: "table", columns: ["a"], rows: [["a\nb"]] });
    expect(summary(board, false).split("\n").slice(0, 3)).toEqual(["主題  resolved 0/2", "overview: a b", "waiting a  A  → a b  (cards 2)"]);
  });

  test("become one space in titles and options, which the panel shows on one line or types into the terminal", () => {
    const board = ok([
      { op: "board", title: "a\nb" },
      { op: "thread", id: "a", title: "a \r\n b" },
      { op: "card", thread: "a", role: "fact", title: "a\tb" },
      { op: "wait", id: "a", ask: "?", options: [{ label: "a\nb", confirm: true, recommended: true }] },
    ], base());
    const [thread] = board.threads;
    expect([board.title, thread.title, thread.cards[0].title, thread.options, thread.confirm, thread.recommended]).toEqual(["a b", "a b", "a b", ["a b"], ["a b"], "a b"]);
  });
});

describe("input", () => {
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
