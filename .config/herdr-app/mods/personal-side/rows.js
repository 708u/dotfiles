// Sidebar rows drawn the way the herdr TUI draws them: inline tokens with a state symbol,
// " · " between tokens, and the TUI config's colors.

import { div, image, svg } from "gpui-kit";
import { h_flex } from "gpui-base";

const SYMBOLS = { blocked: "×", working: "◐", done: "✓", idle: "○" };
export const stateSymbol = status => SYMBOLS[status] ?? "·";

const MACHINES = { Local: { color: "#61afef", bold: true }, server: { color: "#e5c07b" } };
export const PRIORITY_COLORS = { P1: "#e06c75", P2: "#e5c07b", P3: "#98c379" };
export const priorityRank = p => ({ P1: 0, P2: 1, P3: 2 })[p] ?? 3;
export const validPriority = p => typeof p === "string" && Object.hasOwn(PRIORITY_COLORS, p) ? p : null;

const MODELS = [["opus", "#c678dd"], ["sonnet", "#56b6c2"], ["haiku", "#98c379"], ["fable", "#e06c75"]];
const EFFORTS = { medium: "#98c379", high: "#e5c07b", xhigh: "#e06c75", max: "#e06c75" };

// Keep the same title rules as the shipped Agents list.
export const clean = s => (s ?? "").replace(/^(?:\[ [!.] \] |[✋⏳]\u{FE0F}?(?=\s)|(?!(?:\p{Emoji}\u{FE0F}|[#*]\u{20E3}))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();

export const isClaude = a => a?.program?.key === "claude" || a?.app === "claude-code";

// What the work is: the pane's name, else a tab someone named, else a terminal title that says more
// than the program, a path or user@host.
export function workTitle({ paneName, tab, title, program, terminal }) {
  if (paneName) return paneName;
  if (tab?.named) return tab.name;
  const live = clean(title);
  const path = /^[~/]|^[A-Za-z]:\\/.test((title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== terminal && live !== program?.name && !path && !live.includes("@")
    && live.toLowerCase() !== program?.key;
  // A tab nobody named is called by its position, which says nothing about the work.
  return telling ? live : /^\d+$/.test(tab?.name ?? "") ? "" : tab?.name ?? "";
}

// The pane a tab is known by: its agent, else its focused pane, else its first terminal.
export function leadPanes(ps) {
  const leads = new Map();
  for (const pane of ps) {
    if (!pane.terminal) continue;
    const lead = leads.get(pane.tab);
    if (!lead || (!lead.program?.agent && (pane.program?.agent || (!lead.focused && pane.focused)))) leads.set(pane.tab, pane);
  }
  return leads;
}

// Remote panes may name their terminal without the machine; terminals() always has it.
export const terminalAddress = (terminal, machine) =>
  machine && !terminal.startsWith(`${machine}/`) ? `${machine}/${terminal}` : terminal;

export const stateToken = (t, status) => ({ kind: "state", text: stateSymbol(status), color: t[status] ?? t.unknown });

export function machineToken(t, name) {
  const style = MACHINES[name];
  return { text: name, color: style?.color ?? t.muted, bold: style?.bold, fixed: true };
}

export function modelToken(t, model) {
  if (!model) return null;
  const lower = model.toLowerCase();
  return { text: model, color: MODELS.find(([word]) => lower.includes(word))?.[1] ?? t.muted };
}

export const effortToken = (t, effort) => effort ? { text: effort, color: EFFORTS[effort] ?? t.dim } : null;

export function ctxToken(ctx) {
  const n = Number(ctx);
  if (ctx === undefined || ctx === null || ctx === "" || !Number.isFinite(n)) return null;
  return { text: `ctx ${n}%`, color: n <= 30 ? "#98c379" : n <= 50 ? "#e5c07b" : "#e06c75" };
}

export function subagentsToken(count) {
  const n = Number(count);
  return Number.isFinite(n) && n > 0 ? { text: `subagents ${n}`, color: "#61afef" } : null;
}

export function iconToken(program, color) {
  if (!program?.icon) return null;
  const el = program.tint ? svg(program.icon).size(13).text_color(color) : image(program.icon).size(13);
  return { el: el.flex_none() };
}

export function gitToken(t, ahead, behind) {
  if (!(ahead > 0) && !(behind > 0)) return null;
  return {
    kind: "git",
    el: h_flex().flex_none().gap(4)
      .when(ahead > 0, el => el.child(div().text_color(t.ansi2 ?? t.done).child(`↑${ahead}`)))
      .when(behind > 0, el => el.child(div().text_color(t.ansi1 ?? t.blocked).child(`↓${behind}`))),
  };
}

// One line of tokens. Missing tokens drop out with their separator, as in the TUI.
// `fixed` tokens keep their width; the others shrink and truncate.
export function tokenLine(t, tokens, color) {
  const list = tokens.filter(token => token && (token.el || token.text));
  const children = [];
  list.forEach((token, i) => {
    if (i > 0) {
      const plain = list[i - 1].kind === "state" || token.kind === "git";
      children.push(div().flex_none().text_color(t.dim).child(plain ? "\u{a0}" : "\u{a0}·\u{a0}"));
    }
    if (token.el) { children.push(token.el); return; }
    const shrink = token.kind !== "state" && !token.fixed;
    children.push(div().when(shrink, el => el.min_w(0).truncate()).when(!shrink, el => el.flex_none())
      .text_color(token.color ?? color ?? t.muted).when(Boolean(token.bold), el => el.font_bold())
      .child(token.text));
  });
  return h_flex().min_w(0).items_center().overflow_hidden().children(children);
}
