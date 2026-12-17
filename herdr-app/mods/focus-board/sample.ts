// What `herdr-app check` renders: every visual and every status, so a check builds all of them.
import type { Board } from "./state.js";

export const SAMPLE: Board = {
  title: "Focus panel の設計",
  rev: 1,
  threads: [
    {
      id: "transport",
      title: "board のデータをどう mod に届けるか",
      status: "active",
      outcome: null,
      cards: [
        { id: 1, role: "fact", title: "mod は HTML を描画できない", note: "GPUI の要素を組み立てて描画する", visual: { type: "flow", nodes: ["Claude Code", "状態ファイル", "Focus panel"], edges: ["書く", "読む"], highlight: 1 } },
        { id: 2, role: "idea", title: "更新は terminal の label で知らせる", note: null, visual: { type: "compare", options: [{ name: "label", points: ["render で差分を検出できる", "remote でも同じ"], chosen: true }, { name: "watchFolder", points: ["ローカルのみ"], chosen: false }] } },
        { id: 3, role: "decision", title: "rev が変わったときだけ読み込む", note: null, visual: { type: "change", before: "3 秒ごとに読み込む", after: "label の rev が変わったときに読み込む" } },
        { id: 4, role: "question", title: "どの terminal の board を表示するか", note: "表示中の space に複数あるとき", visual: { type: "list", items: ["focus 中の terminal", "active な tab の terminal", "rev が最大の terminal"], ordered: true } },
        { id: 5, role: "risk", title: "用語が通じない", note: null, visual: { type: "terms", items: [{ term: "mod", meaning: "herdr-app の画面を構成する TypeScript のプログラム" }, { term: "label", meaning: "hc の terminal に付ける key=value" }] } },
        { id: 6, role: "fact", title: "CLI で board を更新する", note: null, visual: { type: "code", lang: "sh", text: "echo '[{\"op\":\"focus\",\"id\":\"transport\"}]' \\\n  | bun board.ts apply" } },
        { id: 7, role: "idea", title: "残りのカードは Next で開く", note: null, visual: null },
      ],
    },
    { id: "layout", title: "panel のどこに置くか", status: "waiting", outcome: "Files と Changes の隣でよいか", cards: [] },
    { id: "limits", title: "1 枚のカードの情報量", status: "open", outcome: null, cards: [] },
    { id: "naming", title: "panel の名前", status: "done", outcome: "Focus にする", cards: [] },
    { id: "html", title: "HTML で描画する", status: "dropped", outcome: "mod では使えない", cards: [] },
  ],
};
