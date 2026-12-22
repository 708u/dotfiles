import { run, exec, hc, focused, panes, spaces, terminals, shared, notify, checking } from "herdr";
import type { AsyncContext } from "gpui-kit";
import type { SpaceInfo } from "herdr";
import { address, localSpaceId, machineOf } from "./address.js";
import { argvOf, parseStack, push } from "./closed.js";
import type { Closed, TabRestore } from "./closed.js";
import { build, nextMove, panesOf, reconcile, split } from "./even.js";
import type { Axis, Leaf, Shape, Tree } from "./even.js";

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
const SHAPES_KEY = "split-shapes";
const CLOSED_KEY = "closed";
const PRIORITIES = ["P1", "P2", "P3"];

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

// The panel is an app of its own, so it takes pasted images and is the same one Option + Space opens.
async function quickSession(t: Target) {
  const r = await exec("quick-session", ["--open", t.space?.machine ?? "", t.cwd ?? ""]);
  if (r.code !== 0) throw new Error(r.stderr.trim() || "quick-session failed");
}

// A space's priority is the highest space.priority among its terminals, so every terminal gets the same value.
async function setPriority(t: Target, value: string | null) {
  const s = t.space;
  if (!s) throw new Error("space が見つからない");
  const tabs = new Set(s.tabs.map((x) => x.id));
  const targets = new Set(panes().filter((p) => p.terminal && tabs.has(p.tab)).map((p) => address(p.terminal, s.machine)));
  // Terminals without a pane (an agent's helpers) carry the space in their label, by its id on that machine.
  const machine = s.machine ?? null;
  const local = localSpaceId(s.id, machine);
  for (const k of terminals()) {
    if (machineOf(k.address) === machine && k.labels?.["herdr.space"] === local) targets.add(k.address);
  }
  for (const a of targets) {
    const r = await hc(["label", a, "space.priority=" + (value ?? "")]);
    if (r.code !== 0) throw new Error("hc label " + a + ": " + (r.stderr.trim() || r.stdout.trim()));
  }
}

// The app doesn't tell a tab's split tree, and sizes alone can't: equal panes fit side by side
// as well as stacked. So each split through here stores the tree it makes, per tab.
function loadShapes(): Record<string, Shape> {
  try {
    const shapes = JSON.parse(localStorage.getItem(SHAPES_KEY) ?? "{}") as Record<string, Shape>;
    if (shapes && typeof shapes === "object" && !Array.isArray(shapes)) return shapes;
  } catch {}
  return {};
}

function saveShape(tab: string, shape: Shape) {
  const open = new Set(spaces().flatMap((s) => s.tabs.map((x) => x.id)));
  const kept = Object.entries(loadShapes()).filter(([id]) => open.has(id));
  localStorage.setItem(SHAPES_KEY, JSON.stringify({ ...Object.fromEntries(kept), [tab]: shape }));
}

const tabPanes = (tab: string) => panes().filter((p) => p.tab === tab);

// A hidden tab's terminals keep their last size, so only the shown tab can be measured.
const shown = (tab: string) => spaces().some((s) => s.active && s.tabs.some((x) => x.id === tab && x.active));

// Sizes in cells from the panes' terminals; a mod pane or a zoomed one has none to give.
async function measure(tab: string, machine: string | null): Promise<Map<string, Leaf> | null> {
  const list = tabPanes(tab);
  if (!shown(tab) || list.some((p) => !p.terminal || p.zoomed)) return null;
  const leaves = await Promise.all(list.map(async (p): Promise<Leaf | null> => {
    const r = await hc(["get", address(p.terminal!, machine), "--json"]);
    try {
      const { cols, rows } = JSON.parse(r.stdout) as { cols?: unknown; rows?: unknown };
      return typeof cols === "number" && typeof rows === "number" ? { pane: p.pane, cols, rows } : null;
    } catch {
      return null;
    }
  }));
  return leaves.every((l) => l) ? new Map(leaves.map((l) => [l!.pane, l!])) : null;
}

interface Measured {
  tree: Tree;
  sizes: Map<string, Leaf>;
}

// The terminals take a split's or a resize's size a moment later: wait until two reads agree
// and differ from what was there before.
async function settled(shape: Shape, tab: string, machine: string | null, cx: AsyncContext, before: Tree | null, current: () => boolean): Promise<Measured | null> {
  const old = JSON.stringify(before);
  let last = "";
  for (let i = 0; i < 30 && current() && shown(tab); i++) {
    await cx.sleep(50);
    const sizes = await measure(tab, machine);
    const tree = sizes && build(shape, sizes);
    const key = JSON.stringify(tree);
    if (tree && key === last && key !== old) return { tree, sizes: sizes! };
    last = key;
  }
  return null;
}

// px that pane.resize moves a divider per cell: a guess until a move measures it.
const pxPerCell: Record<Axis, number> = { x: 7, y: 16 };

const cellsOf = (sizes: Map<string, Leaf>, pane: string, axis: Axis) => {
  const leaf = sizes.get(pane);
  return leaf ? (axis === "x" ? leaf.cols : leaf.rows) : 0;
};

// The latest split per tab: an older pass stops so it doesn't move dividers under the newer one.
const passes = new Map<string, number>();

async function even(shape: Shape, tab: string, machine: string | null, cx: AsyncContext, current: () => boolean) {
  let now = await settled(shape, tab, machine, cx, null, current);
  // One move per divider, with room for the first moves that only measure pxPerCell.
  for (let i = 0; now && i < 3 * panesOf(shape).length; i++) {
    const move = nextMove(now.tree);
    if (!move || !current()) return;
    const px = Math.round(move.cells * pxPerCell[move.axis]);
    run("pane.resize", { pane: move.pane, direction: move.direction, px });
    const next = await settled(shape, tab, machine, cx, now.tree, current);
    if (!next) return;
    const grown = cellsOf(next.sizes, move.pane, move.axis) - cellsOf(now.sizes, move.pane, move.axis);
    if (grown > 0) pxPerCell[move.axis] = px / grown;
    now = next;
  }
}

// Splits like the app's own key, then gives every pane of the tab an equal share. A tab whose
// splits weren't all made here has no stored tree and is only split.
async function splitEven(t: Target, direction: "right" | "down", cx: AsyncContext) {
  const { pane, tab } = t;
  const before = tab ? tabPanes(tab).map((p) => p.pane) : [];
  run("pane.split", pane ? { direction, pane } : { direction });
  if (!pane || !tab) return;
  let added: string | undefined;
  for (let i = 0; i < 40 && !added; i++) {
    await cx.sleep(25);
    added = tabPanes(tab).find((p) => !before.includes(p.pane))?.pane;
  }
  if (!added) return;
  const known = before.length === 1 ? before[0] : reconcile(loadShapes()[tab] ?? null, before);
  if (!known) return;
  const shape = split(known, pane, direction === "right" ? "x" : "y", added);
  saveShape(tab, shape);
  const pass = (passes.get(tab) ?? 0) + 1;
  passes.set(tab, pass);
  // Not awaited, so the keys after this one don't wait for the panes to even out.
  even(shape, tab, t.space?.machine ?? null, cx, () => passes.get(tab) === pass)
    .catch((err) => notify({ title: "split", body: String((err as Error)?.message ?? err), level: "error" }));
}

export function rememberClosed(closed: Closed[]) {
  localStorage.setItem(CLOSED_KEY, JSON.stringify(push(parseStack(localStorage.getItem(CLOSED_KEY)), closed)));
}

const tabArgs = (tab: TabRestore) => ({ name: tab.name, folder: tab.cwd, argv: argvOf(tab) });

async function newSpace(entry: Closed): Promise<void> {
  const tabs = entry.kind === "space" ? entry.tabs : [entry.tab];
  if (tabs.length === 0) return;
  const [first, ...rest] = tabs;
  const name = entry.kind === "space" ? entry.name : null;
  const folder = first.cwd ?? (entry.kind === "space" ? entry.folder : "");
  const argv = argvOf(first);
  const r = await exec("herdr-app", ["do", "space.new",
    ...(name ? ["--name", name] : []), ...(first.name ? ["--tab", first.name] : []), ...(folder ? ["--folder", folder] : []),
    ...(argv ? ["--argv", JSON.stringify(argv)] : []), "--machine", entry.machine ?? ""]);
  let made: { space?: string; error?: string } = {};
  try { made = JSON.parse(r.stdout || "{}") as typeof made; } catch {}
  if (r.code !== 0 || !made.space) throw new Error(made.error ?? (r.stderr.trim() || "space.new failed"));
  for (const tab of rest) run("tab.new", { space: made.space, ...tabArgs(tab), focus: false });
}

// The latest closed tab goes back into its space; a closed space, or a tab whose space is gone, comes back as a new space.
async function reopen() {
  const stack = parseStack(localStorage.getItem(CLOSED_KEY));
  const entry = stack.pop();
  if (!entry) return info("reopen", "閉じた tab と space がない");
  localStorage.setItem(CLOSED_KEY, JSON.stringify(stack));
  try {
    if (entry.kind === "tab" && spaces().some((s) => s.id === entry.space)) run("tab.new", { space: entry.space, ...tabArgs(entry.tab) });
    else await newSpace(entry);
  } catch (err) {
    rememberClosed([entry]);
    throw err;
  }
}

const ACTIONS: Record<string, (t: Target, cx: AsyncContext) => unknown> = {
  "last-pane": () => lastPane(),
  "next-pane": (t) => cyclePane(t, 1),
  "prev-pane": (t) => cyclePane(t, -1),
  close: closePane,
  reopen: () => reopen(),
  "split-right": (t, cx) => splitEven(t, "right", cx),
  "split-down": (t, cx) => splitEven(t, "down", cx),
  yazi,
  zoetrope,
  "quick-session": quickSession,
  "priority-none": (t) => setPriority(t, null),
  ...Object.fromEntries(PRIORITIES.map((p) => ["priority-" + p.toLowerCase(), (t: Target) => setPriority(t, p)] as const)),
};

export async function runAction(command: string, cx: AsyncContext) {
  const i = command.indexOf(":");
  const name = i < 0 ? command : command.slice(0, i);
  const fn = ACTIONS[name];
  if (!fn) return;
  try {
    await fn(target(i < 0 ? undefined : command.slice(i + 1)), cx);
  } catch (err) {
    notify({ title: name, body: String((err as Error)?.message ?? err), level: "error" });
  }
}
