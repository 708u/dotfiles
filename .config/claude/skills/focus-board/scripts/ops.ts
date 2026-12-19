// The board a Claude Code session keeps for the herdr-app Focus panel, and the operations that change
// it. The limits keep each card small enough to read at a glance; a violation names the field, its
// width and the limit so the session can shorten it and try again.

export type Status = "open" | "active" | "waiting" | "done" | "dropped";
export type Role = "fact" | "idea" | "decision" | "question" | "risk";

export type Visual =
  | { type: "flow"; nodes: string[]; edges: string[]; highlight?: number }
  | { type: "compare"; options: { name: string; points: string[]; chosen: boolean }[] }
  | { type: "change"; before: string; after: string }
  | { type: "list"; items: string[]; ordered: boolean }
  | { type: "terms"; items: { term: string; meaning: string }[] }
  | { type: "code"; lang: string; text: string }
  | { type: "table"; columns: string[]; rows: string[][] }
  | { type: "markdown"; text: string }
  | { type: "svg"; source: string };

export interface Card { id: number; role: Role; title: string; note: string | null; visual: Visual | null }
// confirm: the options with a heavy result, which the panel sends only after a second press.
// recommended: the option the session suggests, which the panel sets apart from the others.
export interface Thread { id: string; title: string; status: Status; outcome: string | null; options: string[]; multiple: boolean; confirm: string[]; recommended: string | null; cards: Card[] }
export interface Overview { text: string; visuals: Visual[] }
export interface Board { version: 1; title: string; rev: number; next_card: number; overview: Overview | null; threads: Thread[] }

export const LIMITS = {
  // Display width: East Asian wide characters count 2.
  width: {
    "board.title": 80,
    "overview.text": 400,
    "thread.title": 72,
    "wait.ask": 160,
    "resolve.outcome": 160,
    "drop.reason": 160,
    "wait.option": 48,
    "card.title": 100,
    "card.note": 400,
    "flow.node": 32,
    "flow.edge": 24,
    "compare.name": 32,
    "compare.point": 80,
    "change.before": 120,
    "change.after": 120,
    "list.item": 120,
    "terms.term": 32,
    "terms.meaning": 160,
    "code.line": 100,
    "table.column": 28,
    "table.cell": 80,
    // The total across lines.
    "markdown.text": 2400,
  },
  count: {
    "wait.options": [2, 4],
    "flow.nodes": [2, 7],
    "compare.options": [2, 4],
    "compare.points": [1, 5],
    "list.items": [1, 8],
    "terms.items": [1, 6],
    "code.lines": [1, 16],
    "table.columns": [2, 5],
    "table.rows": [1, 12],
    "overview.visuals": [0, 3],
    "markdown.lines": [1, 48],
  },
  svgLength: 16000,
  urlLength: 500,
  cardsPerApply: 4,
  unresolvedThreads: 7,
} as const;

type WidthKey = keyof typeof LIMITS.width;
type CountKey = keyof typeof LIMITS.count;

const ROLES: Role[] = ["fact", "idea", "decision", "question", "risk"];
const STATUSES: Status[] = ["open", "active", "waiting", "done", "dropped"];
const ORDER: Status[] = ["active", "waiting", "open", "done", "dropped"];
const ID = /^[a-z0-9][a-z0-9-]{0,23}$/;
// The panel types options into the session's terminal, and a control character there acts as a key.
const CONTROL = /[\x00-\x1f\x7f-\x9f]/;

const FIELDS: Record<string, string[]> = {
  board: ["title"],
  overview: ["text", "visuals"],
  thread: ["id", "title"],
  focus: ["id"],
  card: ["thread", "role", "title", "note", "visual"],
  wait: ["id", "ask", "options", "multiple"],
  resolve: ["id", "outcome"],
  drop: ["id", "reason"],
  reopen: ["id"],
  reset: [],
};

const VISUAL_FIELDS: Record<string, string[]> = {
  flow: ["type", "nodes", "edges", "highlight"],
  compare: ["type", "options"],
  change: ["type", "before", "after"],
  list: ["type", "items", "ordered"],
  terms: ["type", "items"],
  code: ["type", "lang", "text"],
  table: ["type", "columns", "rows"],
  markdown: ["type", "text"],
  svg: ["type", "source"],
};

// NOTE: the same rules as svgProblem in the focus-board mod's svg.ts.
// Anything that runs code, pulls in another document or reaches outside the figure.
const SVG_FORBIDDEN: [RegExp, string][] = [
  [/<script/i, "<script"],
  [/<style/i, "<style"],
  [/<foreignObject/i, "<foreignObject"],
  [/<image/i, "<image"],
  [/<!ENTITY/i, "<!ENTITY"],
  [/<!DOCTYPE/i, "<!DOCTYPE"],
  [/javascript:/i, "javascript:"],
];

// Why the panel would refuse to draw the figure, or null.
export function svgProblem(source: string): string | null {
  if (source.length > LIMITS.svgLength) return `長さ ${source.length} が上限 ${LIMITS.svgLength} 文字を超えています`;
  const trimmed = source.trim();
  if (!/^<svg\b/i.test(trimmed) || !/<\/svg>$/i.test(trimmed)) return "<svg で始まり </svg> で終わる必要があります";
  for (const [pattern, name] of SVG_FORBIDDEN) if (pattern.test(source)) return `${name} は使えません`;
  const event = source.match(/\s(on[a-z]+)\s*=/i);
  if (event) return `イベント属性 ${event[1]}= は使えません`;
  for (const m of source.matchAll(/\bhref\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi)) {
    const value = m[1].replace(/^["']|["']$/g, "").trim();
    if (!value.startsWith("#")) return `href には "#" で始まる値だけ使えます (${JSON.stringify(value)})`;
  }
  const root = trimmed.match(/^<svg\b[^>]*>/i)?.[0];
  const box = root?.match(/\bviewBox\s*=\s*["']([^"']*)["']/i)?.[1];
  if (box === undefined) return "ルートの <svg> に viewBox がありません";
  const numbers = box.trim().split(/[\s,]+/).map(Number);
  if (numbers.length !== 4 || !numbers.every(Number.isFinite) || numbers[2] <= 0 || numbers[3] <= 0) {
    return `viewBox ${JSON.stringify(box)} は 4 つの数値で、幅と高さを正の数にしてください`;
  }
  return null;
}

// NOTE: the same rules as the link parsing in the focus-board mod's links.ts.
// A link is [label](url), or a bare http(s) URL that ends before a space, <, >, " or a non-ASCII
// character and leaves out the punctuation that usually follows it in a sentence.
const LINK = /\[([^\]]+)\]\(([^)\s]+)\)|https?:\/\/[!#-;=?-~]+/g;
const TRAILING = /[.,;:!?)\]']+$/;

export type Segment = { kind: "text"; text: string } | { kind: "link"; label: string; url: string; bare: boolean };

// An absolute http or https URL whose host is a name or an IP address. Credentials before the host are
// refused, since they let the start of a URL look like a host it doesn't go to.
const URL_SHAPE = /^https?:\/\/(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*|\[[0-9a-f:.]+\])(?::\d{1,5})?(?:[/?#]\S*)?$/i;

export const webUrl = (url: string): boolean => URL_SHAPE.test(url) && /^https?:/.test(url);

// The text split into plain runs and links. A [label](url) is a link whatever its url, so the CLI can
// name a bad one; a bare URL without a host stays text.
export function parseLinks(text: string): Segment[] {
  const segments: Segment[] = [];
  let plain = "", last = 0;
  for (const m of text.matchAll(LINK)) {
    let written = m[0], link: Segment | null = null;
    if (m[1] !== undefined) link = { kind: "link", label: m[1], url: m[2], bare: false };
    else {
      written = written.replace(TRAILING, "");
      if (webUrl(written)) link = { kind: "link", label: written, url: written, bare: true };
    }
    plain += text.slice(last, m.index);
    if (link) {
      if (plain) segments.push({ kind: "text", text: plain });
      segments.push(link);
      plain = "";
    } else plain += written;
    last = m.index + written.length;
  }
  plain += text.slice(last);
  if (plain) segments.push({ kind: "text", text: plain });
  return segments;
}

// What the panel shows: a [label](url) takes the width of its label alone.
export const shown = (text: string) => parseLinks(text).map(s => (s.kind === "text" ? s.text : s.label)).join("");

// Hangul, CJK, kana, fullwidth forms and the common emoji blocks; enough to make Japanese count 2.
const WIDE: [number, number][] = [
  [0x1100, 0x115f], [0x2e80, 0x303e], [0x3041, 0x33ff], [0x3400, 0x4dbf], [0x4e00, 0x9fff], [0xa000, 0xa4cf],
  [0xac00, 0xd7a3], [0xf900, 0xfaff], [0xfe30, 0xfe4f], [0xff00, 0xff60], [0xffe0, 0xffe6],
  [0x1f300, 0x1f64f], [0x1f900, 0x1f9ff], [0x20000, 0x3fffd],
];

export function width(text: string): number {
  let w = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0);
    w += WIDE.some(([from, to]) => c >= from && c <= to) ? 2 : 1;
  }
  return w;
}

export const emptyBoard = (): Board => ({ version: 1, title: "", rev: 0, next_card: 1, overview: null, threads: [] });

type Raw = Record<string, unknown>;
const isObject = (value: unknown): value is Raw => typeof value === "object" && value !== null && !Array.isArray(value);

// A board read back from disk. Null when it isn't one this version wrote.
export function fromJSON(value: unknown): Board | null {
  if (!isObject(value) || value.version !== 1 || !Array.isArray(value.threads)) return null;
  const threads = value.threads.filter(isObject).flatMap((t): Thread[] => {
    if (typeof t.id !== "string" || typeof t.title !== "string") return [];
    const cards = (Array.isArray(t.cards) ? t.cards : []).filter(isObject).flatMap((c): Card[] =>
      typeof c.title === "string" && Number.isInteger(c.id) ? [{
        id: c.id as number,
        role: ROLES.includes(c.role as Role) ? c.role as Role : "fact",
        title: c.title,
        note: typeof c.note === "string" ? c.note : null,
        visual: isObject(c.visual) ? c.visual as unknown as Visual : null,
      }] : []);
    return [{
      id: t.id,
      title: t.title,
      status: STATUSES.includes(t.status as Status) ? t.status as Status : "open",
      outcome: typeof t.outcome === "string" ? t.outcome : null,
      options: Array.isArray(t.options) ? t.options.filter((o): o is string => typeof o === "string") : [],
      multiple: t.multiple === true,
      confirm: Array.isArray(t.confirm) ? t.confirm.filter((c): c is string => typeof c === "string") : [],
      recommended: typeof t.recommended === "string" ? t.recommended : null,
      cards,
    }];
  });
  const highest = Math.max(0, ...threads.flatMap(t => t.cards.map(c => c.id)));
  // Boards written before overviews had several visuals keep their one visual.
  const o = value.overview;
  const overview = isObject(o) && typeof o.text === "string"
    ? { text: o.text, visuals: (Array.isArray(o.visuals) ? o.visuals.filter(isObject) : isObject(o.visual) ? [o.visual] : []) as unknown as Visual[] }
    : null;
  return {
    version: 1,
    title: typeof value.title === "string" ? value.title : "",
    rev: Number.isFinite(value.rev) ? value.rev as number : 0,
    next_card: Math.max(Number.isInteger(value.next_card) ? value.next_card as number : 1, highest + 1),
    overview,
    threads,
  };
}

// The panel reads the file again only when the revision changes, so it must always move forward.
export const nextRev = (previous: number, now: number) => (now > previous ? now : previous + 1);

class Check {
  at: string;
  errors: string[] = [];

  constructor(at: string) {
    this.at = at;
  }

  fail(field: string, message: string) {
    this.errors.push(`${this.at}${field ? " " + field : ""}: ${message}`);
  }

  text(field: string, value: unknown, limit: WidthKey, { required = true, multiline = false, links = false } = {}): string | null {
    if (value === undefined || value === null || (typeof value === "string" && !value.trim())) {
      if (required) this.fail(field, value === undefined || value === null ? "必須の項目です" : "空にできません");
      return null;
    }
    if (typeof value !== "string") {
      this.fail(field, "文字列で指定してください");
      return null;
    }
    if (!multiline && /[\r\n]/.test(value)) {
      this.fail(field, "改行を含められません");
      return null;
    }
    if (!this.plain(field, multiline ? value.replace(/\n/g, "") : value)) return null;
    if (links) this.links(field, value);
    this.fits(field, links ? shown(value) : value, limit);
    return value;
  }

  links(field: string, value: string) {
    for (const s of parseLinks(value)) {
      if (s.kind !== "link" || s.bare) continue;
      const { label, url } = s;
      if (!webUrl(url)) this.fail(field, `リンク [${label}] の URL ${JSON.stringify(url)} は、ホストを持つ http または https の絶対 URL にしてください`);
      else if (url.length > LIMITS.urlLength) this.fail(field, `リンク [${label}] の URL の長さ ${url.length} が上限 ${LIMITS.urlLength} 文字を超えています`);
    }
  }

  plain(field: string, value: string): boolean {
    const found = value.match(CONTROL);
    if (found) this.fail(field, `制御文字 U+${found[0].charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")} を含められません`);
    return !found;
  }

  fits(field: string, value: string, limit: WidthKey) {
    const max = LIMITS.width[limit], w = width(value);
    if (w > max) this.fail(field, `幅 ${w} が上限 ${max} を超えています (全角 ${Math.floor(max / 2)} 文字まで)`);
  }

  list(field: string, value: unknown, limit: CountKey): unknown[] {
    if (!Array.isArray(value)) {
      this.fail(field, "配列で指定してください");
      return [];
    }
    const [min, max] = LIMITS.count[limit];
    if (value.length < min) this.fail(field, `個数 ${value.length} が下限 ${min} を下回っています`);
    if (value.length > max) this.fail(field, `個数 ${value.length} が上限 ${max} を超えています`);
    return value;
  }

  bool(field: string, value: unknown): boolean {
    if (value !== undefined && typeof value !== "boolean") this.fail(field, "true か false で指定してください");
    return value === true;
  }

  fields(field: string, value: Raw, allowed: string[], skip: string[] = []) {
    for (const key of Object.keys(value)) {
      if (!allowed.includes(key) && !skip.includes(key)) {
        this.fail(`${field}.${key}`, `未知の項目です (使える項目: ${allowed.join(", ") || "なし"})`);
      }
    }
  }
}

function visual(check: Check, value: unknown, at = "card.visual"): Visual | null {
  if (value === undefined || value === null) return null;
  if (!isObject(value)) {
    check.fail(at, "オブジェクトか null で指定してください");
    return null;
  }
  const type = value.type as string;
  if (!(type in VISUAL_FIELDS)) {
    check.fail(`${at}.type`, `未知の種類 ${JSON.stringify(value.type)} です (使える種類: ${Object.keys(VISUAL_FIELDS).join(", ")})`);
    return null;
  }
  check.fields(at, value, VISUAL_FIELDS[type]);
  switch (type) {
    case "flow": {
      const nodes = check.list(`${at}.nodes`, value.nodes, "flow.nodes").map((n, i) => check.text(`${at}.nodes[${i}]`, n, "flow.node"));
      const edges = Array.isArray(value.edges) ? value.edges : [];
      if (!Array.isArray(value.edges)) check.fail(`${at}.edges`, "配列で指定してください");
      else if (edges.length !== Math.max(0, nodes.length - 1)) check.fail(`${at}.edges`, `個数 ${edges.length} が nodes より 1 少ない ${Math.max(0, nodes.length - 1)} ではありません`);
      const labels = edges.map((e, i) => {
        if (typeof e !== "string") { check.fail(`${at}.edges[${i}]`, "文字列で指定してください"); return ""; }
        if (check.plain(`${at}.edges[${i}]`, e)) check.fits(`${at}.edges[${i}]`, e, "flow.edge");
        return e;
      });
      const h = value.highlight;
      if (h !== undefined && h !== null && !(Number.isInteger(h) && (h as number) >= 0 && (h as number) < nodes.length)) {
        check.fail(`${at}.highlight`, `0 から ${nodes.length - 1} の整数で指定してください`);
      }
      return { type, nodes, edges: labels, ...(Number.isInteger(h) ? { highlight: h as number } : {}) };
    }
    case "compare": {
      const options = check.list(`${at}.options`, value.options, "compare.options").map((o, i) => {
        const where = `${at}.options[${i}]`;
        if (!isObject(o)) { check.fail(where, "オブジェクトで指定してください"); return null; }
        check.fields(where, o, ["name", "points", "chosen"]);
        return {
          name: check.text(`${where}.name`, o.name, "compare.name"),
          points: check.list(`${where}.points`, o.points, "compare.points").map((p, j) => check.text(`${where}.points[${j}]`, p, "compare.point", { links: true })),
          chosen: check.bool(`${where}.chosen`, o.chosen),
        };
      });
      return { type, options };
    }
    case "change":
      return { type, before: check.text(`${at}.before`, value.before, "change.before"), after: check.text(`${at}.after`, value.after, "change.after") };
    case "list":
      return {
        type,
        items: check.list(`${at}.items`, value.items, "list.items").map((item, i) => check.text(`${at}.items[${i}]`, item, "list.item", { links: true })),
        ordered: check.bool(`${at}.ordered`, value.ordered),
      };
    case "terms": {
      const items = check.list(`${at}.items`, value.items, "terms.items").map((o, i) => {
        const where = `${at}.items[${i}]`;
        if (!isObject(o)) { check.fail(where, "オブジェクトで指定してください"); return null; }
        check.fields(where, o, ["term", "meaning"]);
        return { term: check.text(`${where}.term`, o.term, "terms.term"), meaning: check.text(`${where}.meaning`, o.meaning, "terms.meaning", { links: true }) };
      });
      return { type, items };
    }
    case "code": {
      if (value.lang !== undefined && typeof value.lang !== "string") check.fail(`${at}.lang`, "文字列で指定してください");
      else if (typeof value.lang === "string") check.plain(`${at}.lang`, value.lang);
      if (typeof value.text !== "string" || !value.text.trim()) {
        check.fail(`${at}.text`, typeof value.text === "string" ? "空にできません" : "必須の項目です");
        return null;
      }
      const lines = check.list(`${at}.text`, value.text.replace(/\n+$/, "").split("\n"), "code.lines") as string[];
      lines.forEach((line, i) => { if (check.plain(`${at}.text の ${i + 1} 行目`, line)) check.fits(`${at}.text の ${i + 1} 行目`, line, "code.line"); });
      return { type, lang: typeof value.lang === "string" ? value.lang : "", text: lines.join("\n") };
    }
    case "table": {
      const columns = check.list(`${at}.columns`, value.columns, "table.columns").map((c, i) => check.text(`${at}.columns[${i}]`, c, "table.column"));
      const rows = check.list(`${at}.rows`, value.rows, "table.rows").map((row, i) => {
        const where = `${at}.rows[${i}]`;
        if (!Array.isArray(row)) { check.fail(where, "配列で指定してください"); return []; }
        if (row.length !== columns.length) check.fail(where, `セル数 ${row.length} が columns の数 ${columns.length} と一致しません`);
        return row.map((cell, j) => {
          // A blank cell is allowed; it still may not hide a control character.
          if (typeof cell === "string" && !cell.trim()) return check.plain(`${where}[${j}]`, cell) ? "" : null;
          return check.text(`${where}[${j}]`, cell, "table.cell", { links: true });
        });
      });
      return { type, columns, rows };
    }
    case "markdown": {
      if (typeof value.text !== "string" || !value.text.trim()) {
        check.fail(`${at}.text`, typeof value.text === "string" ? "空にできません" : "必須の項目です");
        return null;
      }
      const text = value.text.replace(/\n+$/, "");
      if (check.plain(`${at}.text`, text.replace(/\n/g, ""))) {
        check.list(`${at}.text`, text.split("\n"), "markdown.lines");
        check.fits(`${at}.text`, text.replace(/\n/g, ""), "markdown.text");
      }
      return { type, text };
    }
    case "svg": {
      if (typeof value.source !== "string" || !value.source.trim()) {
        check.fail(`${at}.source`, typeof value.source === "string" ? "空にできません" : "必須の項目です");
        return null;
      }
      if (!check.plain(`${at}.source`, value.source.replace(/\n/g, ""))) return null;
      const problem = svgProblem(value.source);
      if (problem) check.fail(`${at}.source`, problem);
      return { type, source: value.source.trim() };
    }
  }
  return null;
}

// Answers the panel offers as buttons on a waiting thread. Leaving them out clears the old ones.
// An option is a label, or {label, confirm, recommended} for one whose result is heavy enough to ask
// twice or the one the session suggests. marked is true when any option sets recommended, a bad label
// or value included, so an error already reported doesn't also report a missing recommendation.
function choices(check: Check, value: unknown): { options: string[]; confirm: string[]; recommended: string | null; marked: boolean } {
  if (value === undefined || value === null) return { options: [], confirm: [], recommended: null, marked: false };
  const seen = new Set<string>();
  const confirm: string[] = [];
  let recommended: string | null = null, picked = 0, marked = false;
  const options = check.list("wait.options", value, "wait.options").map((option, i) => {
    const at = `wait.options[${i}]`;
    let field = at, label: unknown = option;
    if (isObject(option)) {
      check.fields(at, option, ["label", "confirm", "recommended"]);
      field = `${at}.label`;
      label = option.label;
    }
    const text = check.text(field, label, "wait.option");
    if (text !== null && seen.has(text)) check.fail(field, `${JSON.stringify(text)} が重複しています`);
    seen.add(text);
    if (isObject(option) && check.bool(`${at}.confirm`, option.confirm) && text !== null) confirm.push(text);
    if (isObject(option) && option.recommended !== undefined && option.recommended !== false) {
      marked = true;
      if (check.bool(`${at}.recommended`, option.recommended)) {
        picked++;
        recommended ??= text;
      }
    }
    return text;
  });
  if (picked > 1) check.fail("wait.options", `recommended を true にできる選択肢は 1 つだけです (${picked} 個あります)`);
  return { options, confirm, recommended, marked };
}

const unresolved = (t: Thread) => t.status === "open" || t.status === "active" || t.status === "waiting";

// Applies every operation to a copy. The caller writes the result only when errors is empty.
export function applyOps(input: Board, ops: unknown): { board: Board; errors: string[] } {
  if (!Array.isArray(ops)) return { board: input, errors: ["ops: 操作の JSON 配列を渡してください"] };
  const errors: string[] = ops.length ? [] : ["ops: 操作がありません"];
  let board = JSON.parse(JSON.stringify(input)) as Board;
  let cards = 0;
  ops.forEach((op, i) => {
    const check = new Check(`ops[${i}]`);
    if (!isObject(op)) {
      check.fail("", "オブジェクトで指定してください");
      errors.push(...check.errors);
      return;
    }
    const name = op.op as string;
    if (!(name in FIELDS)) {
      check.fail("op", `未知の操作 ${JSON.stringify(op.op)} です (使える操作: ${Object.keys(FIELDS).join(", ")})`);
      errors.push(...check.errors);
      return;
    }
    check.fields(name, op, FIELDS[name], name === "overview" ? ["op", "visual"] : ["op"]);
    const find = (field: string, id: unknown) => {
      if (typeof id !== "string") { check.fail(`${name}.${field}`, "thread の id を文字列で指定してください"); return null; }
      const thread = board.threads.find(t => t.id === id);
      if (!thread) check.fail(`${name}.${field}`, `thread "${id}" がありません (先に thread 操作で作成してください)`);
      return thread ?? null;
    };
    const apply = (change: () => void) => { if (!check.errors.length) change(); };

    switch (name) {
      case "board": {
        const title = check.text("board.title", op.title, "board.title");
        apply(() => { board.title = title; });
        break;
      }
      case "thread": {
        const id = op.id;
        if (typeof id !== "string" || !ID.test(id)) check.fail("thread.id", `${JSON.stringify(id)} は ${ID.source} に一致しません (英小文字、数字、ハイフンで 24 文字まで)`);
        const title = check.text("thread.title", op.title, "thread.title");
        apply(() => {
          const thread = board.threads.find(t => t.id === id);
          if (thread) thread.title = title;
          else board.threads.push({ id: id as string, title, status: "open", outcome: null, options: [], multiple: false, confirm: [], recommended: null, cards: [] });
        });
        break;
      }
      case "focus": {
        const thread = find("id", op.id);
        if (thread && (thread.status === "done" || thread.status === "dropped")) {
          check.fail("focus.id", `thread "${thread.id}" は ${thread.status} です。先に reopen してください`);
        }
        apply(() => {
          for (const t of board.threads) if (t.status === "active") t.status = "open";
          thread.status = "active";
          thread.outcome = null;
          thread.options = [];
          thread.multiple = false;
          thread.confirm = [];
          thread.recommended = null;
        });
        break;
      }
      case "wait":
      case "resolve":
      case "drop": {
        const field = { wait: "ask", resolve: "outcome", drop: "reason" }[name];
        const thread = find("id", op.id);
        const outcome = check.text(`${name}.${field}`, op[field], `${name}.${field}` as WidthKey);
        const { options, confirm, recommended, marked } = name === "wait" ? choices(check, op.options) : { options: [], confirm: [], recommended: null, marked: false };
        const multiple = name === "wait" && check.bool("wait.multiple", op.multiple);
        if (multiple && !options.length) check.fail("wait.multiple", "options が無いときは true にできません");
        // A multiple that isn't a boolean is already reported, and may have meant true.
        if (options.length && (op.multiple === undefined || op.multiple === false) && !marked) {
          check.fail("wait.options", '推奨する選択肢を 1 つ、{"label":"...","recommended":true} の形式で指定してください (multiple が true のときは省略できます)');
        }
        apply(() => {
          thread.status = ({ wait: "waiting", resolve: "done", drop: "dropped" } as const)[name];
          thread.outcome = outcome;
          thread.options = options;
          thread.multiple = multiple;
          thread.confirm = confirm;
          thread.recommended = recommended;
        });
        break;
      }
      case "reopen": {
        const thread = find("id", op.id);
        apply(() => {
          thread.status = "open";
          thread.outcome = null;
          thread.options = [];
          thread.multiple = false;
          thread.confirm = [];
          thread.recommended = null;
        });
        break;
      }
      case "card": {
        const thread = find("thread", op.thread);
        if (!ROLES.includes(op.role as Role)) check.fail("card.role", `${JSON.stringify(op.role)} は使えません (使える role: ${ROLES.join(", ")})`);
        const title = check.text("card.title", op.title, "card.title");
        const note = check.text("card.note", op.note, "card.note", { required: false, links: true });
        const shape = visual(check, op.visual);
        cards++;
        apply(() => {
          thread.cards.push({ id: board.next_card, role: op.role as Role, title, note, visual: shape });
          board.next_card++;
        });
        break;
      }
      case "overview": {
        const text = check.text("overview.text", op.text, "overview.text", { links: true });
        if ("visual" in op) check.fail("overview.visual", `"visual" は使えません。配列の "visuals" で指定してください`);
        const given = op.visuals === undefined || op.visuals === null ? [] : check.list("overview.visuals", op.visuals, "overview.visuals");
        const shapes = given.map((v, i) => {
          if (v === undefined || v === null) { check.fail(`overview.visuals[${i}]`, "オブジェクトで指定してください"); return null; }
          return visual(check, v, `overview.visuals[${i}]`);
        });
        apply(() => { board.overview = { text, visuals: shapes }; });
        break;
      }
      case "reset":
        apply(() => { board = { ...emptyBoard(), rev: board.rev, next_card: board.next_card }; });
        break;
    }
    errors.push(...check.errors);
  });
  if (cards > LIMITS.cardsPerApply) {
    errors.push(`ops: card が ${cards} 枚あります。1 回の apply で追加できる card は ${LIMITS.cardsPerApply} 枚までです`);
  }
  const live = board.threads.filter(unresolved).length;
  if (live > LIMITS.unresolvedThreads) {
    errors.push(`threads: open、active、waiting の thread が ${live} 個あり、上限 ${LIMITS.unresolvedThreads} 個を超えています。先に解決 (resolve)、見送り (drop)、統合をしてください`);
  }
  return { board, errors };
}

// One line per thread, in the panel's order, short enough to re-read after a compaction.
export function summary(board: Board, withCards: boolean): string {
  const done = board.threads.filter(t => t.status === "done").length;
  const total = board.threads.filter(t => t.status !== "dropped").length;
  const lines = [`${board.title || "(no title)"}  resolved ${done}/${total}`];
  const shapes = board.overview?.visuals.map(v => v.type) ?? [];
  if (board.overview) lines.push(`overview: ${board.overview.text}${shapes.length ? `  [${shapes.join(", ")}]` : ""}`);
  for (const status of ORDER) {
    for (const t of board.threads.filter(t => t.status === status)) {
      lines.push(`${t.status.padEnd(7)} ${t.id}  ${t.title}${t.outcome ? `  → ${t.outcome}` : ""}  (cards ${t.cards.length})`);
      const marks = (o: string) => [o === t.recommended && "recommended", t.confirm.includes(o) && "confirm"].filter(Boolean).join(", ");
      if (t.options.length) lines.push(`  options${t.multiple ? " (multiple)" : ""}: ${t.options.map(o => marks(o) ? `${o} (${marks(o)})` : o).join(" | ")}`);
      if (withCards) for (const c of t.cards) lines.push(`  #${c.id} ${c.role}: ${c.title}`);
    }
  }
  if (!board.threads.length) lines.push("(no threads)");
  return lines.join("\n");
}
