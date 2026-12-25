// What `herdr-app check` renders: every visual and every status, so a check builds all of them. Some
// items are large, so the check also builds an overview of two rows and a table that scrolls sideways.
// The check shows the waiting thread, which carries the cards, so its question box, options and the
// composer are built too.
import type { Board } from "./state.js";

export const SAMPLE_SHOWN = "transport";
// A waiting thread the check treats as already answered, so the list builds its answered row.
export const SAMPLE_ANSWERED = "storage";
// A single-choice waiting thread with an option to confirm, which the check shows picked. The option is
// also the recommended one, so the check builds both looks on one button.
export const SAMPLE_CONFIRM = "publish";

export const SAMPLE: Board = {
  title: "Focus panel の設計",
  rev: 1,
  overview: {
    text: "Claude Code の会話を問いごとに分け、herdr-app の panel に表示する仕組みを設計している。会話全体の要点を上の帯に置き、その下に論点の一覧と選択した論点のカードを並べる。判断待ちの論点では、質問と選択肢を論点の見出しの下に表示し、入力欄から回答する。カードは追加された順に並び、最新のカードを枠で強調する。仕様は https://example.com/spec にある",
    visuals: [
      { type: "flow", nodes: ["会話", "board", "Focus panel"], edges: ["分ける", "表示する"], highlight: 2 },
      { type: "table", columns: ["部分", "役割"], rows: [["CLI", "[ops.ts](https://example.com/ops) で board を検証して書き込む"], ["mod", "board を読み込んで描画する"], ["hook", "圧縮のあとに board を渡す"]] },
      { type: "svg", source: '<svg viewBox="0 0 320 80" xmlns="http://www.w3.org/2000/svg"><rect x="2" y="16" width="120" height="48" rx="8" fill="@surface" stroke="@border"/><text x="62" y="45" text-anchor="middle" font-size="14" fill="@fg">Claude</text><path d="M124 40 H194" stroke="@accent" stroke-width="2"/><rect x="198" y="16" width="120" height="48" rx="8" fill="@surface" stroke="@accent"/><text x="258" y="45" text-anchor="middle" font-size="14" fill="@fg">Focus</text></svg>' },
      { type: "list", items: ["論点を選ぶ", "選択肢で答える", "カードに返信する"], ordered: false },
    ],
  },
  threads: [
    {
      id: "limits",
      title: "1 枚のカードの情報量",
      status: "active",
      outcome: null,
      options: [], multiple: false, confirm: [], recommended: null,
      cards: [{ id: 8, role: "idea", title: "長さにも個数にも上限を設けない", note: null, visual: null }],
    },
    {
      id: "transport",
      title: "board のデータをどう mod に届けるか",
      status: "waiting",
      outcome: "更新の通知に label を使ってよいか",
      options: ["label にする", "watchFolder にする", "もう少し調べる"],
      multiple: true,
      confirm: [],
      recommended: "label にする",
      cards: [
        { id: 1, role: "fact", title: "mod は HTML を描画できない", note: "GPUI の要素を組み立てて描画する。[API の説明](https://example.com/gpui)を参照", visual: { type: "flow", nodes: ["Claude Code", "CLI で検証", "状態ファイル", "terminal の label", "mod が読み込む", "正規化", "Focus panel"], edges: ["ops を渡す", "書く", "rev を更新", "変化を検知", "parse", "描画する"], highlight: 2 } },
        { id: 2, role: "idea", title: "更新は terminal の label で知らせる", note: null, visual: { type: "compare", options: [{ name: "label", points: ["render のたびに rev の差分を検出でき、追加の監視が要らない", "remote の machine でも同じ仕組みで動く (https://example.com/remote)", "書き込みと通知が CLI の 1 回の呼び出しで済む"], chosen: true }, { name: "watchFolder", points: ["ローカルのファイルしか監視できない", "通知の頻度を制御しにくい"], chosen: false }, { name: "定期的に読み込む", points: ["実装は単純だが、更新が最大で数秒遅れる", "変化が無いときも読み込み続ける"], chosen: false }] } },
        { id: 3, role: "decision", title: "rev が変わったときだけ読み込む", note: null, visual: { type: "change", before: "3 秒ごとに読み込む", after: "label の rev が変わったときに読み込む" } },
        { id: 4, role: "question", title: "どの terminal の board を表示するか", note: "表示中の space に複数あるとき", visual: { type: "list", items: ["focus 中の terminal", "[active な tab](https://example.com/tabs) の terminal", "rev が最大の terminal", "layout で名前を指定した file", "同じ space にある、最後に更新された board", "親の space の board", "他の machine の terminal の board", "どれも無ければ、board を始める方法を表示する"], ordered: true } },
        { id: 5, role: "risk", title: "用語が通じない", note: null, visual: { type: "terms", items: [{ term: "mod", meaning: "herdr-app の画面を構成する TypeScript のプログラム" }, { term: "label", meaning: "hc の terminal に付ける key=value。https://example.com/labels を参照" }] } },
        { id: 6, role: "fact", title: "CLI で board を更新する", note: null, visual: { type: "code", lang: "sh", text: "echo '[{\"op\":\"focus\",\"id\":\"transport\"}]' \\\n  | bun board.ts apply" } },
        { id: 9, role: "decision", title: "visual の種類ごとの表示", note: "狭い panel では縦に並べる。\n収まらない内容は横にスクロールする。", visual: { type: "table", columns: ["種類", "用途", "広いとき", "狭いとき", "リンク", "改行", "スクロール", "備考"], rows: [["flow", "順に通過する流れ", "横に並べる", "縦に並べる", "使えない", "使える", "しない", "node が多いほど幅が要る"], ["compare", "選択肢の比較", "横に並べる", "縦に並べる", "要点で使える", "使える", "しない", "選ばれた選択肢を accent の枠で示す"], ["code", "command や code", "そのまま", "そのまま", "使えない", "使える", "横にする", "行は折り返さない"]] } },
        { id: 10, role: "fact", title: "決まった型で表せない内容", note: null, visual: { type: "markdown", text: "## 自由な説明\n- **markdown** で書く\n- 図は `svg` で描く" } },
        { id: 7, role: "idea", title: "最新のカードを枠で強調し、それ以前のカードは区切り線で分ける", note: null, visual: null },
      ],
    },
    { id: "storage", title: "board をどこに保存するか", status: "waiting", outcome: "XDG_STATE_HOME の下でよいか", options: ["よい", "別の場所"], multiple: false, confirm: [], recommended: "よい", cards: [] },
    { id: "publish", title: "変更をどう公開するか", status: "waiting", outcome: "レイアウトの変更、おすすめの選択肢、リンクの表示をまとめて 1 つの PR にしてよいか。分ける場合は、レビューしやすい単位を選んでほしい", options: ["push して 1 つの PR を作る", "レイアウトとそれ以外で 2 つの PR に分ける", "機能ごとに 3 つの PR に分けて順に出す", "まだ作らず、手元で確認を続ける"], multiple: false, confirm: ["push して 1 つの PR を作る"], recommended: "push して 1 つの PR を作る", cards: [] },
    { id: "layout", title: "panel のどこに置くか", status: "open", outcome: null, options: [], multiple: false, confirm: [], recommended: null, cards: [] },
    { id: "naming", title: "panel の名前", status: "done", outcome: "Focus にする。会話の中で今どの論点に取り組んでいるかを示す panel であり、herdr-app の他の panel の名前と同じく 1 語で、sidebar の幅でも切れずに表示できるため", options: [], multiple: false, confirm: [], recommended: null, cards: [] },
    { id: "html", title: "HTML で描画する", status: "dropped", outcome: "mod では使えない", options: [], multiple: false, confirm: [], recommended: null, cards: [] },
  ],
};
