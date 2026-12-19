// The board a Claude Code session writes. Anything the mod can't use is dropped or given a
// default, so one bad card or an older writer doesn't blank the panel.

import { svgProblem } from "./svg.js";

export type Status = "open" | "active" | "waiting" | "done" | "dropped";
export type Role = "fact" | "idea" | "decision" | "question" | "risk";

export interface FlowVisual { type: "flow"; nodes: string[]; edges: string[]; highlight: number | null }
export interface CompareOption { name: string; points: string[]; chosen: boolean }
export interface CompareVisual { type: "compare"; options: CompareOption[] }
export interface ChangeVisual { type: "change"; before: string; after: string }
export interface ListVisual { type: "list"; items: string[]; ordered: boolean }
export interface Term { term: string; meaning: string }
export interface TermsVisual { type: "terms"; items: Term[] }
export interface CodeVisual { type: "code"; lang: string; text: string }
export interface TableVisual { type: "table"; columns: string[]; rows: string[][] }
export interface MarkdownVisual { type: "markdown"; text: string }
export interface SvgVisual { type: "svg"; source: string }
export type Visual = FlowVisual | CompareVisual | ChangeVisual | ListVisual | TermsVisual | CodeVisual | TableVisual | MarkdownVisual | SvgVisual;

export interface Card { id: number | null; role: Role; title: string; note: string | null; visual: Visual | null }
// recommended: the option the session suggests, which the panel sets apart from the others.
export interface Thread { id: string; title: string; status: Status; outcome: string | null; options: string[]; multiple: boolean; confirm: string[]; recommended: string | null; cards: Card[] }
export interface Overview { text: string; visuals: Visual[] }
export interface Board { title: string; rev: number; overview: Overview | null; threads: Thread[] }

// NOTE: the same rule as the thread id check in the focus-board skill's ops.ts.
export const THREAD_ID = /^[a-z0-9][a-z0-9-]{0,23}$/;
// Characters a terminal could read as keys rather than text.
// oxlint-disable-next-line no-control-regex
export const CONTROL = /[\x00-\x1f\x7f-\x9f]/;

const STATUSES: Status[] = ["open", "active", "waiting", "done", "dropped"];
const ROLES: Role[] = ["fact", "idea", "decision", "question", "risk"];

type Raw = Record<string, unknown>;
const isObject = (value: unknown): value is Raw => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown) => typeof value === "string" && value.trim() ? value : null;
const texts = (value: unknown) => Array.isArray(value) ? value.map(text).filter((s): s is string => s !== null) : [];
const objects = (value: unknown) => Array.isArray(value) ? value.filter(isObject) : [];

export function normalizeVisual(value: unknown): Visual | null {
  if (!isObject(value)) return null;
  switch (value.type) {
    case "flow": {
      const nodes = texts(value.nodes);
      if (nodes.length < 2) return null;
      const raw = Array.isArray(value.edges) ? value.edges : [];
      const edges = nodes.slice(1).map((_, i) => typeof raw[i] === "string" ? raw[i] as string : "");
      const h = value.highlight;
      const highlight = Number.isInteger(h) && (h as number) >= 0 && (h as number) < nodes.length ? h as number : null;
      return { type: "flow", nodes, edges, highlight };
    }
    case "compare": {
      const options = objects(value.options).flatMap((o): CompareOption[] => {
        const name = text(o.name);
        return name ? [{ name, points: texts(o.points), chosen: o.chosen === true }] : [];
      });
      return options.length ? { type: "compare", options } : null;
    }
    case "change": {
      const before = text(value.before), after = text(value.after);
      return before && after ? { type: "change", before, after } : null;
    }
    case "list": {
      const items = texts(value.items);
      return items.length ? { type: "list", items, ordered: value.ordered === true } : null;
    }
    case "terms": {
      const items = objects(value.items).flatMap((o): Term[] => {
        const term = text(o.term), meaning = text(o.meaning);
        return term && meaning ? [{ term, meaning }] : [];
      });
      return items.length ? { type: "terms", items } : null;
    }
    case "code": {
      const body = text(value.text);
      return body ? { type: "code", lang: typeof value.lang === "string" ? value.lang : "", text: body } : null;
    }
    case "table": {
      if (!Array.isArray(value.columns) || !value.columns.length || !Array.isArray(value.rows)) return null;
      const cell = (c: unknown) => typeof c === "string" ? c : "";
      const columns = value.columns.map(cell);
      // A row with another number of cells would put values under the wrong heading.
      const rows = value.rows.filter((r): r is unknown[] => Array.isArray(r) && r.length === columns.length).map(r => r.map(cell));
      return rows.length ? { type: "table", columns, rows } : null;
    }
    case "markdown": {
      const body = text(value.text);
      return body ? { type: "markdown", text: body } : null;
    }
    case "svg":
      return typeof value.source === "string" && !svgProblem(value.source) ? { type: "svg", source: value.source.trim() } : null;
    default:
      return null;
  }
}

function normalizeCard(value: Raw): Card | null {
  const title = text(value.title);
  if (!title) return null;
  return {
    id: Number.isFinite(value.id) ? value.id as number : null,
    role: ROLES.includes(value.role as Role) ? value.role as Role : "fact",
    title,
    note: text(value.note),
    visual: normalizeVisual(value.visual),
  };
}

export function normalizeBoard(value: unknown): Board | null {
  if (!isObject(value)) return null;
  if (value.version !== undefined && value.version !== 1) return null;
  const seen = new Set<string>();
  let active = false;
  const threads = objects(value.threads).flatMap((raw): Thread[] => {
    const id = text(raw.id), title = text(raw.title);
    if (!id || !THREAD_ID.test(id) || !title || seen.has(id)) return [];
    seen.add(id);
    let status: Status = STATUSES.includes(raw.status as Status) ? raw.status as Status : "open";
    // Only one question is "now"; a second active one waits its turn as open.
    if (status === "active") {
      if (active) status = "open";
      active = true;
    }
    // Answers to pick only make sense while the thread waits for the person.
    // They're sent to the terminal as typed, so one with a control character is dropped.
    const options = status === "waiting" ? texts(raw.options).filter(o => !CONTROL.test(o)) : [];
    const multiple = options.length > 0 && raw.multiple === true;
    const confirm = texts(raw.confirm).filter(c => options.includes(c));
    const recommended = typeof raw.recommended === "string" && options.includes(raw.recommended) ? raw.recommended : null;
    return [{ id, title, status, outcome: text(raw.outcome), options, multiple, confirm, recommended, cards: objects(raw.cards).map(normalizeCard).filter(Boolean) }];
  });
  // An older board has one visual instead of a list.
  const o = value.overview;
  const overview = isObject(o) && text(o.text)
    ? { text: o.text as string, visuals: (Array.isArray(o.visuals) ? o.visuals : [o.visual]).map(normalizeVisual).filter(Boolean) }
    : null;
  return { title: text(value.title) ?? "", rev: Number.isFinite(value.rev) ? value.rev as number : 0, overview, threads };
}

export function parseBoard(source: string): Board | null {
  try {
    return normalizeBoard(JSON.parse(source));
  } catch {
    return null;
  }
}

const pending: Status[] = ["active", "waiting", "open"];

// Active, then waiting, then open, each in the order they were made.
export const unresolved = (board: Board) => pending.flatMap(s => board.threads.filter(t => t.status === s));
export const resolved = (board: Board) => board.threads.filter(t => t.status === "done" || t.status === "dropped");

// The thread shown when the person hasn't picked one.
export function current(board: Board): Thread | null {
  const of = (s: Status) => board.threads.filter(t => t.status === s);
  return of("active")[0] ?? of("waiting")[0] ?? of("open")[0] ?? of("done").at(-1) ?? null;
}

export function progress(board: Board) {
  const counted = board.threads.filter(t => t.status !== "dropped");
  return { done: counted.filter(t => t.status === "done").length, total: counted.length };
}
