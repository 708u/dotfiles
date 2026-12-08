// Open a new space on a folder: the focused terminal's folder or a ghq repository.
// Type to filter, ↑/↓ to choose, Enter to make the space and start Claude Code in it,
// Tab to switch the machine it is made on, ←/→ to choose its priority, Esc to leave.
// Commands for scripts: machine, priority:left|right|P1|P2|P3, filter:<text>,
// pick:<n> (the n-th shown row, 1-based), dir:<path>.

import { View, div } from "gpui-kit";
import type { AsyncContext, Color, Context, FocusHandle } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { exec, hc, run, theme, focused, machines, props, closeOverlay, nextCommand, checking } from "herdr";
import type { Props } from "gpui-shell";

interface Origin {
  machine: string | null;
  cwd: string | null;
}

interface RepoList {
  state: "loading" | "ready" | "error";
  root: string | null;
  home: string | null;
  repos: { path: string; name: string }[];
  promise?: Promise<void>;
}

type Row =
  | { kind: "cwd" | "repo"; path: string; label: string }
  | { kind: "info" | "error"; label: string };

interface SpaceNewResult {
  space?: string;
  terminal?: string;
  error?: string;
}

const PRIORITIES = ["P1", "P2", "P3"];
// NOTE: keep in step with the priority colors the sidebar draws.
const PRIORITY_COLORS: Record<string, Color> = { P1: "#e06c75", P2: "#e5c07b", P3: "#98c379" };

// Globbing host/owner/repo is much faster than ghq list, which walks the whole root.
// A linked worktree has a .git file, so only primary checkouts match. The first line
// carries the root and home so the caller can shorten paths of that machine.
const LIST_SCRIPT = 'root=$(ghq root 2>/dev/null); [ -n "$root" ] || root="$HOME/ghq"; ' +
  'printf "#\\t%s\\t%s\\n" "$root" "$HOME"; ' +
  'for g in "$root"/*/*/*/.git/; do [ -d "$g" ] || continue; d=${g%/.git/}; printf "%s\\t%s\\n" "$d" "${d#"$root"/}"; done';

const basename = (p: string) => p.replace(/\/+$/, "").split("/").pop() || p;

// fzf-like: every space-separated term must appear in order (case-insensitive);
// contiguous matches rank first, then the original order.
function score(text: string, query: string): number | null {
  const s = text.toLowerCase();
  let total = 0;
  for (const term of query.toLowerCase().split(/\s+/).filter(Boolean)) {
    if (s.includes(term)) continue;
    let i = 0;
    for (const ch of term) {
      i = s.indexOf(ch, i);
      if (i < 0) return null;
      i++;
    }
    total++;
  }
  return total;
}

export default class OpenSpace extends View {
  declare origin: Origin;
  declare machine: string | null;
  declare priority: string;
  declare query: string;
  declare at: number;
  declare lists: Map<string, RepoList>;
  declare originRepo: string | null;
  declare host: string | null;
  declare busy: boolean;
  declare error: string | null;
  declare handle: FocusHandle;
  declare scroll: ScrollHandle;

  init(_props: Props, cx: AsyncContext) {
    const f = focused();
    const address = f?.terminal ?? "";
    // A terminal on another machine is addressed "<machine>/<id>".
    this.origin = { machine: address.includes("/") ? address.split("/")[0] : null, cwd: f?.cwd ?? null };
    this.machine = this.origin.machine;
    this.priority = "P2";
    this.query = "";
    this.at = 0;
    this.lists = new Map();
    this.originRepo = null;
    this.host = null;
    this.busy = false;
    this.error = null;
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.handle.focus();
    if (checking()) return;
    cx.timer.after(600, () => this.handle.focus());
    cx.spawn(async (cx) => {
      try {
        const r = await exec("hostname", ["-s"]);
        this.host = r.stdout.trim() || null;
      } catch {}
      cx.notify();
    });
    cx.spawn(async (cx) => {
      await this.load(this.origin.machine);
      this.originRepo = await this.repoOf(this.origin);
      cx.notify();
    });
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        await this.command(c, cx);
        cx.notify();
      }
    });
  }

  key(m: string | null) {
    return m ?? "";
  }

  // Lists the repositories of a machine once; a failed list is tried again when asked.
  load(machine: string | null): Promise<void> {
    const k = this.key(machine);
    const cur = this.lists.get(k);
    if (cur && cur.state !== "error") return cur.promise;
    const entry: RepoList = { state: "loading", root: null, home: null, repos: [] };
    entry.promise = (async () => {
      try {
        const r = await exec("sh", ["-c", LIST_SCRIPT], { on: machine, timeout: 10000 });
        if (r.code !== 0) throw new Error(r.stderr);
        for (const line of r.stdout.split("\n")) {
          const [a, b, c] = line.split("\t");
          if (a === "#") { entry.root = b; entry.home = c; }
          // A remote shell can print terminal control sequences; keep only path lines.
          else if (a?.startsWith("/") && b) entry.repos.push({ path: a, name: b });
        }
        entry.state = "ready";
      } catch {
        entry.state = "error";
      }
    })();
    this.lists.set(k, entry);
    return entry.promise;
  }

  // The ghq name of the repository the folder belongs to, also from a linked worktree or a subfolder.
  async repoOf({ machine, cwd }: Origin): Promise<string | null> {
    const list = this.lists.get(this.key(machine));
    if (!cwd || !list?.root) return null;
    try {
      const r = await exec("git", ["-C", cwd, "rev-parse", "--path-format=absolute", "--git-common-dir"], { on: machine, timeout: 10000 });
      if (r.code !== 0) return null;
      const dir = r.stdout.trim().replace(/\/\.git$/, "");
      return dir.startsWith(list.root + "/") ? dir.slice(list.root.length + 1) : null;
    } catch {
      return null;
    }
  }

  // Under the ghq root the folder is written like the repository rows.
  cwdLabel() {
    const cwd = this.origin.cwd;
    const list = this.lists.get(this.key(this.origin.machine));
    if (list?.root && cwd.startsWith(list.root + "/")) return cwd.slice(list.root.length + 1);
    if (list?.home && (cwd === list.home || cwd.startsWith(list.home + "/"))) return "~" + cwd.slice(list.home.length);
    return cwd;
  }

  machineLabel() {
    return this.machine ?? this.host ?? "this computer";
  }

  rows(): Row[] {
    const out: Row[] = [];
    const here = this.machine === this.origin.machine;
    if (here && this.origin.cwd) out.push({ kind: "cwd", path: this.origin.cwd, label: "+ " + this.cwdLabel() });
    const list = this.lists.get(this.key(this.machine));
    if (!list || list.state === "loading") out.push({ kind: "info", label: "読み込み中…" });
    else if (list.state === "error") out.push({ kind: "error", label: "! " + this.machineLabel() + " に接続できない" });
    else {
      // On another machine, the repository the current folder belongs to comes first, so Enter alone picks it.
      const pin = here ? null : this.originRepo;
      const repos = pin ? [...list.repos.filter((r) => r.name === pin), ...list.repos.filter((r) => r.name !== pin)] : list.repos;
      for (const r of repos) out.push({ kind: "repo", path: r.path, label: "  " + r.name });
    }
    if (!this.query) return out;
    return out
      .map((r, i) => ({ r, i, s: r.kind === "info" || r.kind === "error" ? 0 : score(r.label, this.query) }))
      .filter((x) => x.s !== null)
      .sort((a, b) => a.s - b.s || a.i - b.i)
      .map((x) => x.r);
  }

  // This computer first, then every other machine, then back.
  nextMachine(cx: Context) {
    const cycle = [null, ...machines().map((m) => m.name).filter((n) => n !== null)];
    const i = cycle.indexOf(this.machine);
    this.machine = cycle[(i + 1) % cycle.length] ?? null;
    this.at = 0;
    this.error = null;
    const p = this.load(this.machine);
    cx.spawn(async (cx) => { await p; cx.notify(); });
  }

  movePriority(by: number) {
    const i = PRIORITIES.indexOf(this.priority);
    this.priority = PRIORITIES[(i + by + PRIORITIES.length) % PRIORITIES.length];
  }

  setQuery(q: string) {
    this.query = q;
    this.at = 0;
  }

  close() {
    closeOverlay(props().overlay);
  }

  async choose(r: Row) {
    if (!r || this.busy) return;
    if (r.kind === "error") {
      this.lists.delete(this.key(this.machine));
      await this.load(this.machine);
      return;
    }
    if (r.kind === "cwd" || r.kind === "repo") await this.create(r.path);
  }

  async create(dir: string) {
    this.busy = true;
    this.error = null;
    const machine = this.machine;
    try {
      // focus false keeps this overlay open until the label is set; the space is shown after.
      const r = await exec("herdr-app", ["do", "space.new", "--name", basename(dir), "--folder", dir,
        "--argv", JSON.stringify(["claude"]), "--machine", machine ?? "", "--focus", "false"]);
      let made: SpaceNewResult = {};
      try { made = JSON.parse(r.stdout); } catch {}
      if (r.code !== 0 || !made.space) throw new Error(made.error || r.stderr.trim() || r.stdout.trim() || "space.new failed");
      if (made.terminal) {
        const address = machine && !made.terminal.includes("/") ? machine + "/" + made.terminal : made.terminal;
        const l = await hc(["label", address, "space.priority=" + this.priority]);
        if (l.code !== 0) throw new Error("hc label: " + (l.stderr.trim() || l.stdout.trim()));
      }
      run("space.select", { id: made.space });
      this.close();
    } catch (e) {
      this.error = String((e as Error)?.message ?? e);
    }
    this.busy = false;
  }

  async command(c: string, cx: Context) {
    const [name, ...rest] = c.split(":");
    const arg = rest.join(":");
    if (name === "machine") this.nextMachine(cx);
    else if (name === "priority") {
      if (PRIORITIES.includes(arg)) this.priority = arg;
      else this.movePriority(arg === "left" ? -1 : 1);
    } else if (name === "filter") this.setQuery(arg);
    else if (name === "pick") await this.choose(this.rows()[Number(arg) - 1]);
    else if (name === "dir" && arg) await this.create(arg);
  }

  render() {
    const t = theme() as Record<string, Color>;
    const rows = this.rows();
    this.at = Math.max(0, Math.min(this.at, rows.length - 1));
    const sel = rows[this.at];
    const pickable = rows.filter((r) => r.kind === "cwd" || r.kind === "repo").length;

    const chip = (p: string) =>
      div().px(6).py(1).rounded(5).text_size(12).border_1()
        .when(p === this.priority, (el) => el.font_bold().text_color(PRIORITY_COLORS[p]).border_color(PRIORITY_COLORS[p]))
        .when(p !== this.priority, (el) => el.text_color(t.dim).border_color(t.popover))
        .child(p);

    const row = (r: Row, i: number) =>
      h_flex().id("os-row-" + i).px(10).h(28).flex_none().items_center().rounded(6).cursor_pointer()
        .text_color(r.kind === "error" ? t.blocked : r.kind === "info" ? t.dim : t.foreground)
        .when(r === sel, (el) => el.bg(t.selected))
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => {
          this.at = i;
          cx.spawn(async (cx) => { await this.choose(r); cx.notify(); });
          cx.notify();
        })
        .child(div().truncate().child(r.label));

    return v_flex()
      .id("open-space")
      .track_focus(this.handle)
      .size_full()
      .min_h(0)
      .p(16)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .on_key_down((e, cx) => {
        const k = e.key;
        const m = e.modifiers;
        if (k === "escape") return this.close();
        if (k === "enter") cx.spawn(async (cx) => { const p = this.choose(sel); cx.notify(); await p; cx.notify(); });
        else if (k === "tab" && !m.shift) this.nextMachine(cx);
        else if (k === "left") this.movePriority(-1);
        else if (k === "right") this.movePriority(1);
        else if (k === "down" || (m.control && (k === "n" || k === "j"))) this.at = Math.min(this.at + 1, rows.length - 1);
        else if (k === "up" || (m.control && (k === "p" || k === "k"))) this.at = Math.max(this.at - 1, 0);
        else if (k === "backspace") this.setQuery(this.query.slice(0, -1));
        else if (m.control && k === "u") this.setQuery("");
        else if (m.control && k === "w") this.setQuery(this.query.replace(/\S*\s*$/, ""));
        else if (e.key_char && !m.control && !m.platform && !m.alt) this.setQuery(this.query + e.key_char);
        else return;
        this.scroll.scroll_to_item(this.at);
        cx.stop_propagation();
        cx.notify();
      })
      .child(
        h_flex().gap(8).items_center()
          .child(div().text_size(15).font_semibold().text_color(t.foreground).child(this.machineLabel()))
          .children(PRIORITIES.map(chip))
          .child(div().flex_1())
          .child(div().id("os-esc").px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer()
            .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => this.close()).child("Esc")))
      .child(div().text_size(12).text_color(t.dim).child("enter: 新しく作る / tab: 作成先の machine を切り替える / ←→: 優先度を選択する"))
      .child(
        h_flex().h(34).flex_none().px(10).gap(6).items_center().rounded(8).border_1().border_color(this.handle.is_focused() ? t.accent : t.border).bg(t.background)
          .child(div().text_color(t.dim).child("space>"))
          .child(div().text_color(t.foreground).child(this.query))
          .child(div().w(1.5).h(16).bg(t.foreground).loop("opacity", { from: 0.2, to: 1, period: 1000 }))
          .child(div().flex_1())
          .child(div().text_size(11).text_color(t.dim).child(this.busy ? "作成中…" : pickable + " 件")))
      .when(!!this.error, (el) => el.child(div().text_size(12).text_color(t.blocked).child(this.error)))
      .child(
        v_flex().id("os-list").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll)
          .children(rows.map(row)));
  }
}
