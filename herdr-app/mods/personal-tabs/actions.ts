import { run, exec, hc, focused, panes, spaces, terminals, shared, notify, checking } from "herdr";
import type { SpaceInfo } from "herdr";

interface Target {
  pane: string | null;
  terminal: string | null;
  cwd: string | null;
  tab: string | null;
  space: SpaceInfo | null;
}

interface SplitResult {
  pane?: string;
  error?: string;
}

const ASCII_SOURCE = "com.google.inputmethod.Japanese.Roman";
const PRIORITIES = ["P1", "P2", "P3"];

const address = (terminal: string, machine: string | null) =>
  machine && !terminal.startsWith(machine + "/") ? machine + "/" + terminal : terminal;

// The focused pane, or a given one ("<command>:<pane or terminal>") so tests that make panes stay in a test space.
function target(pane?: string): Target {
  const f = focused();
  const ps = panes();
  const p = pane ? ps.find((x) => x.pane === pane || x.terminal === pane) : ps.find((x) => x.pane === f?.pane);
  const tab = p?.tab ?? (pane ? null : f?.tab) ?? null;
  const space = spaces().find((s) => s.tabs.some((t) => t.id === tab)) ?? (pane ? null : spaces().find((s) => s.id === f?.space));
  return {
    pane: p?.pane ?? null,
    terminal: p?.terminal ?? (pane ? null : f?.terminal) ?? null,
    cwd: p?.cwd ?? (pane ? null : f?.cwd) ?? null,
    tab,
    space: space ?? null,
  };
}

const info = (title: string, body: string) => notify({ title, body, level: "info", timeout: 3000 });

function cyclePane(t: Target, step: number) {
  const list = panes().filter((p) => p.tab === t.tab);
  const i = list.findIndex((p) => p.pane === t.pane);
  if (list.length < 2 || i < 0) return;
  run("pane.focus", { pane: list[(i + step + list.length) % list.length].pane });
}

// Closes the pane while its tab has others; the last pane closes the tab, as the app's own key does.
function closePane(t: Target) {
  if (t.pane && panes().filter((p) => p.tab === t.tab).length > 1) return run("pane.close", { pane: t.pane });
  run("tab.close", t.tab ? { id: t.tab } : {});
}

// NOTE: nav.panes is [current, previous], kept by personal-side across spaces and tabs.
function lastPane() {
  const prev = (shared("nav.panes") as string[] ?? [])[1];
  if (prev && panes().some((p) => p.pane === prev)) return run("pane.focus", { pane: prev });
  info("pane", "直前の pane がない");
}

// A pane that closes when its program ends, zoomed like the TUI's command pane.
async function zoomedPane(t: Target, argv: string[]) {
  if (!t.pane) throw new Error("pane に focus がない");
  const r = await exec("herdr-app", ["do", "pane.split", JSON.stringify({ direction: "right", pane: t.pane, argv })]);
  let out: SplitResult = {};
  try { out = JSON.parse(r.stdout || "{}") as SplitResult; } catch {}
  if (r.code !== 0 || !out.pane) throw new Error(out.error ?? (r.stderr.trim() || "pane.split failed"));
  run("pane.zoom", { pane: out.pane });
}

async function yazi(t: Target) {
  // yazi takes single-key commands, so typing starts in ASCII as the TUI's command did.
  if (!checking()) await exec("macism", [ASCII_SOURCE]).catch(() => {});
  await zoomedPane(t, ["/bin/sh", "-c", 'cd -- "$1" 2>/dev/null; exec yazi', "sh", t.cwd ?? ""]);
}

async function zoetrope(t: Target) {
  const term = terminals().find((x) => x.address === (t.terminal && address(t.terminal, t.space?.machine)));
  // The same key closes it, as the TUI overlay does.
  if (term && /(^|\/)zoe$/.test(term.argv?.[0] ?? "")) return run("pane.close", { pane: t.pane });
  const transcript = term?.labels?.["cc.transcript"];
  if (!transcript) return notify({ title: "zoetrope", body: "この terminal には cc.transcript の label がない", level: "warning", timeout: 4000 });
  await zoomedPane(t, ["zoe", "--provider", "claude", "--follow", transcript]);
}

// A space's priority is the highest space.priority among its terminals, so every terminal gets the same value.
async function setPriority(t: Target, value: string | null) {
  const s = t.space;
  if (!s) throw new Error("space が見つからない");
  const tabs = new Set(s.tabs.map((x) => x.id));
  const targets = new Set(panes().filter((p) => p.terminal && tabs.has(p.tab)).map((p) => address(p.terminal, s.machine)));
  // Terminals without a pane (an agent's helpers) carry the space in their label, by its id on that machine.
  const machine = s.machine ?? null;
  const local = machine && s.id.startsWith(machine + "/") ? s.id.slice(machine.length + 1) : s.id;
  for (const k of terminals()) {
    const on = k.address.includes("/") ? k.address.split("/")[0] : null;
    if (on === machine && k.labels?.["herdr.space"] === local) targets.add(k.address);
  }
  for (const a of targets) {
    const r = await hc(["label", a, "space.priority=" + (value ?? "")]);
    if (r.code !== 0) throw new Error("hc label " + a + ": " + (r.stderr.trim() || r.stdout.trim()));
  }
}

const ACTIONS: Record<string, (t: Target) => unknown> = {
  "last-pane": () => lastPane(),
  "next-pane": (t) => cyclePane(t, 1),
  "prev-pane": (t) => cyclePane(t, -1),
  close: closePane,
  yazi,
  zoetrope,
  "priority-none": (t) => setPriority(t, null),
  ...Object.fromEntries(PRIORITIES.map((p) => ["priority-" + p.toLowerCase(), (t: Target) => setPriority(t, p)] as const)),
};

export async function runAction(command: string) {
  const i = command.indexOf(":");
  const name = i < 0 ? command : command.slice(0, i);
  const fn = ACTIONS[name];
  if (!fn) return;
  try {
    await fn(target(i < 0 ? undefined : command.slice(i + 1)));
  } catch (err) {
    notify({ title: name, body: String((err as Error)?.message ?? err), level: "error" });
  }
}
