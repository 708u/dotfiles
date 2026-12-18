// What `herdr-app check` renders: every visual and every status, so a check builds all of them.
// The check shows the waiting thread, which carries the cards, so its banner, options and the
// reply composer are built too.
import type { Board } from "./state.js";

export const SAMPLE_SHOWN = "transport";
// A waiting thread the check treats as already answered, so the list builds its answered row.
export const SAMPLE_ANSWERED = "storage";
// A single-choice waiting thread with an option to confirm, which the check shows picked.
export const SAMPLE_CONFIRM = "publish";

export const SAMPLE: Board = {
  title: "Focus panel の設計",
  rev: 1,
  overview: {
    text: "Claude Code の会話を問いごとに分け、herdr-app の panel に 1 枚ずつ表示する仕組みを設計している",
    visuals: [
      { type: "flow", nodes: ["会話", "board", "Focus panel"], edges: ["分ける", "表示する"], highlight: 2 },
      { type: "table", columns: ["部分", "役割"], rows: [["CLI", "board を検証して書き込む"], ["mod", "board を読み込んで描画する"], ["hook", "圧縮のあとに board を渡す"]] },
      { type: "svg", source: '<svg viewBox="0 0 320 80" xmlns="http://www.w3.org/2000/svg"><rect x="2" y="16" width="120" height="48" rx="8" fill="@surface" stroke="@border"/><text x="62" y="45" text-anchor="middle" font-size="14" fill="@fg">Claude</text><path d="M124 40 H194" stroke="@accent" stroke-width="2"/><rect x="198" y="16" width="120" height="48" rx="8" fill="@surface" stroke="@accent"/><text x="258" y="45" text-anchor="middle" font-size="14" fill="@fg">Focus</text></svg>' },
    ],
  },
  threads: [
    {
      id: "limits",
      title: "1 枚のカードの情報量",
      status: "active",
      outcome: null,
      options: [], multiple: false, confirm: [],
      cards: [{ id: 8, role: "idea", title: "幅の上限を CLI で検証する", note: null, visual: null }],
    },
    {
      id: "transport",
      title: "board のデータをどう mod に届けるか",
      status: "waiting",
      outcome: "更新の通知に label を使ってよいか",
      options: ["label にする", "watchFolder にする", "もう少し調べる"],
      multiple: true,
      confirm: [],
      cards: [
        { id: 1, role: "fact", title: "mod は HTML を描画できない", note: "GPUI の要素を組み立てて描画する", visual: { type: "flow", nodes: ["Claude Code", "状態ファイル", "Focus panel"], edges: ["書く", "読む"], highlight: 1 } },
        { id: 2, role: "idea", title: "更新は terminal の label で知らせる", note: null, visual: { type: "compare", options: [{ name: "label", points: ["render で差分を検出できる", "remote でも同じ"], chosen: true }, { name: "watchFolder", points: ["ローカルのみ"], chosen: false }] } },
        { id: 3, role: "decision", title: "rev が変わったときだけ読み込む", note: null, visual: { type: "change", before: "3 秒ごとに読み込む", after: "label の rev が変わったときに読み込む" } },
        { id: 4, role: "question", title: "どの terminal の board を表示するか", note: "表示中の space に複数あるとき", visual: { type: "list", items: ["focus 中の terminal", "active な tab の terminal", "rev が最大の terminal"], ordered: true } },
        { id: 5, role: "risk", title: "用語が通じない", note: null, visual: { type: "terms", items: [{ term: "mod", meaning: "herdr-app の画面を構成する TypeScript のプログラム" }, { term: "label", meaning: "hc の terminal に付ける key=value" }] } },
        { id: 6, role: "fact", title: "CLI で board を更新する", note: null, visual: { type: "code", lang: "sh", text: "echo '[{\"op\":\"focus\",\"id\":\"transport\"}]' \\\n  | bun board.ts apply" } },
        { id: 9, role: "decision", title: "visual の種類と上限", note: null, visual: { type: "table", columns: ["種類", "上限"], rows: [["flow", "node 5 個"], ["table", "4 列 6 行"], ["code", "6 行"]] } },
        { id: 10, role: "fact", title: "決まった型で表せない内容", note: null, visual: { type: "markdown", text: "## 自由な説明\n- **markdown** で書く\n- 図は `svg` で描く" } },
        { id: 7, role: "idea", title: "残りのカードは Next で開く", note: null, visual: null },
      ],
    },
    { id: "storage", title: "board をどこに保存するか", status: "waiting", outcome: "XDG_STATE_HOME の下でよいか", options: ["よい", "別の場所"], multiple: false, confirm: [], cards: [] },
    { id: "publish", title: "変更をどう公開するか", status: "waiting", outcome: "PR を作ってよいか", options: ["push して PR を作る", "まだ作らない"], multiple: false, confirm: ["push して PR を作る"], cards: [] },
    { id: "layout", title: "panel のどこに置くか", status: "open", outcome: null, options: [], multiple: false, confirm: [], cards: [] },
    { id: "naming", title: "panel の名前", status: "done", outcome: "Focus にする", options: [], multiple: false, confirm: [], cards: [] },
    { id: "html", title: "HTML で描画する", status: "dropped", outcome: "mod では使えない", options: [], multiple: false, confirm: [], cards: [] },
  ],
};
