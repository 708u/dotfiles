// What this sidebar adds to the shipped rows: a Claude Code agent's model, effort, context and
// subagents from its terminal's labels, and a space's priority.

import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { hc, panes, terminals } from "herdr";

export const PRIORITY_COLORS = { P1: "#e06c75", P2: "#e5c07b", P3: "#98c379" };
export const PRIORITIES = Object.keys(PRIORITY_COLORS);
export const priorityRank = p => ({ P1: 0, P2: 1, P3: 2 })[p] ?? 3;
export const validPriority = p => typeof p === "string" && Object.hasOwn(PRIORITY_COLORS, p) ? p : null;

const MODELS = [["opus", "#c678dd"], ["sonnet", "#56b6c2"], ["haiku", "#98c379"], ["fable", "#e06c75"]];
const EFFORTS = { medium: "#98c379", high: "#e5c07b", xhigh: "#e06c75", max: "#e06c75" };

export const isClaude = a => a?.program?.key === "claude" || a?.app === "claude-code";

// Remote panes may name their terminal without the machine; terminals() always has it.
const terminalAddress = (terminal, machine) =>
  machine && !terminal.startsWith(`${machine}/`) ? `${machine}/${terminal}` : terminal;

// A space's id as its machine knows it: what a herdr.space or space.parent label holds.
export const localSpaceId = (s) => {
  const machine = s.machine ?? null;
  return machine && s.id.startsWith(`${machine}/`) ? s.id.slice(machine.length + 1) : s.id;
};

// A space's terminals: those in its panes, and those labelled for it (labels hold the id local to the machine).
// `ps`, `all`: panes() and terminals(), read once by the caller.
export function spaceTerminals(s, ps, all) {
  const machine = s.machine ?? null;
  const tabs = new Set((s.tabs ?? []).map(tab => tab.id));
  const out = new Set(ps.filter(p => p.terminal && tabs.has(p.tab)).map(p => terminalAddress(p.terminal, machine)));
  const local = localSpaceId(s);
  for (const k of all) {
    const on = k.address.includes("/") ? k.address.split("/")[0] : null;
    if (on === machine && k.labels?.["herdr.space"] === local) out.add(k.address);
  }
  return [...out];
}

// Keep the same title rules as the shipped Agents list.
const clean = s => (s ?? "").replace(/^(?:\[ [!.] \] |[✋⏳]\u{FE0F}?(?=\s)|(?!(?:\p{Emoji}\u{FE0F}|[#*]\u{20E3}))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();

// What a tab's work is: its pane's name, else a tab someone named, else a terminal title that says
// more than the program, a path or user@host. A tab nobody named is called by its position, which
// says nothing about the work.
function workTitle(tab, lead) {
  if (lead?.name) return lead.name;
  if (tab.named) return tab.name;
  const live = clean(lead?.title);
  const path = /^[~/]|^[A-Za-z]:\\/.test((lead?.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== lead?.terminal && live !== lead?.program?.name && !path && !live.includes("@")
    && live.toLowerCase() !== lead?.program?.key;
  return telling ? live : /^\d+$/.test(tab.name ?? "") ? "" : tab.name ?? "";
}

// Space id -> the work of the tab it shows, for the second line of its row.
// `ps`: panes(), read once by the caller.
export function spaceTopics(sp, ps) {
  // The pane a tab is known by: its agent, else its focused pane, else its first terminal.
  const leads = new Map();
  for (const pane of ps) {
    if (!pane.terminal) continue;
    const lead = leads.get(pane.tab);
    if (!lead || (!lead.program?.agent && (pane.program?.agent || (!lead.focused && pane.focused)))) leads.set(pane.tab, pane);
  }
  const out = {};
  for (const s of sp) {
    const tab = (s.tabs ?? []).find(x => x.active);
    const topic = tab ? workTitle(tab, leads.get(tab.id)) : "";
    if (topic) out[s.id] = topic;
  }
  return out;
}

// The highest space.priority label among a space's terminals, or null.
export function spacePriority(s, ps, all) {
  const labels = new Map(all.map(k => [k.address, k.labels]));
  let top = null;
  for (const address of spaceTerminals(s, ps, all)) {
    const value = validPriority(labels.get(address)?.["space.priority"]);
    if (value && priorityRank(value) < priorityRank(top)) top = value;
  }
  return top;
}

// The space a space was made from: the first space.parent label among its terminals, or null.
export function spaceParent(s, ps, all) {
  const labels = new Map(all.map(k => [k.address, k.labels]));
  for (const address of spaceTerminals(s, ps, all)) {
    const value = labels.get(address)?.["space.parent"];
    if (value) return value;
  }
  return null;
}

// Labels every terminal of the space, so the priority holds whichever of them the space is read from;
// null clears it.
export async function setSpacePriority(s, value) {
  const addresses = spaceTerminals(s, panes(), terminals());
  await Promise.all(addresses.map(address => hc(["label", address, `space.priority=${value ?? ""}`])));
}

function modelToken(t, model) {
  if (!model) return null;
  const lower = model.toLowerCase();
  return { text: model, color: MODELS.find(([word]) => lower.includes(word))?.[1] ?? t.muted, fixed: true };
}

const effortToken = (t, effort) => effort ? { text: effort, color: EFFORTS[effort] ?? t.dim, fixed: true } : null;

function ctxToken(ctx) {
  const n = Number(ctx);
  if (ctx === undefined || ctx === null || ctx === "" || !Number.isFinite(n)) return null;
  return { text: `ctx ${n}%`, color: n <= 30 ? "#98c379" : n <= 50 ? "#e5c07b" : "#e06c75", fixed: true };
}

function subagentsToken(count) {
  const n = Number(count);
  return Number.isFinite(n) && n > 0 ? { text: `subagents ${n}`, color: "#61afef", fixed: true } : null;
}

// "model · effort · ctx N% · subagents N · branch", missing ones dropped with their separator;
// null when there is none. Only the branch gives way when the row is narrow.
export function claudeDetail(t, labels) {
  const tokens = [modelToken(t, labels["cc.model"]), effortToken(t, labels["cc.effort"]), ctxToken(labels["cc.ctx"]),
    subagentsToken(labels["cc.subagents"]), labels["cc.branch"] ? { text: labels["cc.branch"], color: t.dim } : null]
    .filter(Boolean);
  if (!tokens.length) return null;
  return h_flex().min_w(0).items_center().overflow_hidden().children(tokens.flatMap((token, i) => [
    ...(i > 0 ? [div().flex_none().text_color(t.dim).child("\u{a0}·\u{a0}")] : []),
    div().when(token.fixed, el => el.flex_none()).when(!token.fixed, el => el.min_w(0).truncate())
      .text_color(token.color).child(token.text),
  ]));
}
