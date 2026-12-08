// Prefix mode, as in the TUI: ctrl-a or cmd-j opens this popup, the next key
// runs one action and closes it. Keys come from on_key_down, or from
// "herdr-app do prefix.key:<key>" for testing without a keyboard.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { run, exec, props, closeOverlay, openOverlay, focused, panes, spaces, agents, terminals, shared, notify, theme, checking, nextCommand } from "herdr";

const ASCII_SOURCE = "com.google.inputmethod.Japanese.Roman";

// US layout, used only when the event carries no typed character.
const SHIFTED = { "1": "!", "2": "@", "3": "#", "4": "$", "5": "%", "6": "^", "7": "&", "8": "*", "9": "(", "0": ")", "-": "_", "=": "+", "[": "{", "]": "}", "\\": "|", ";": ":", "'": "\"", ",": "<", ".": ">", "/": "?", "\x60": "~" };
const NAMED = new Set(["escape", "enter", "tab", "backspace", "space", "left", "right", "up", "down"]);

function normalize(e) {
  const m = e.modifiers ?? {};
  if (m.control || m.platform) return e.keystroke;
  const k = e.key;
  if (NAMED.has(k)) return m.shift && k === "tab" ? "shift-tab" : k;
  // key_char can be a kana while the IME is still on, so fall back to the key cap.
  const c = e.key_char;
  if (c && c.length === 1 && c >= "!" && c <= "~") return c;
  if (k.length === 1) return m.shift ? (SHIFTED[k] ?? k.toUpperCase()) : k;
  return k;
}

const bare = (address) => address?.replace(/^[^/]+\//, "") ?? null;

export default class Prefix extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.mode = "prefix";
    this.busy = null;
    this.restoreSource = true;
    this.tgt = this.capture();
    this.ime = checking() ? Promise.resolve(null) : this.toAscii();
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c.startsWith("key:")) await this.press(c.slice(4), cx);
        else if (c.startsWith("target:")) this.tgt = this.capture(c.slice(7));
        cx.notify();
      }
    });
  }

  async toAscii() {
    try {
      const prev = (await exec("macism", [])).stdout.trim();
      if (prev && prev !== ASCII_SOURCE) await exec("macism", [ASCII_SOURCE]);
      return prev || null;
    } catch {
      return null;
    }
  }

  async close() {
    if (checking()) return;
    const prev = await this.ime.catch(() => null);
    if (this.restoreSource && prev && prev !== ASCII_SOURCE) await exec("macism", [prev]).catch(() => {});
  }

  // What the actions work on: the focused pane when opened, or a given pane
  // (target:<pane>) so tests that create panes stay inside a test space.
  capture(pane) {
    const f = focused();
    const p = pane ? panes().find((x) => x.pane === pane) : panes().find((x) => x.pane === f?.pane);
    const tab = p?.tab ?? f?.tab ?? null;
    const space = spaces().find((s) => s.tabs.some((t) => t.id === tab)) ?? spaces().find((s) => s.id === f?.space);
    return {
      pane: p?.pane ?? f?.pane ?? null,
      terminal: pane ? p?.terminal ?? null : f?.terminal ?? p?.terminal ?? null,
      cwd: pane ? p?.cwd ?? null : f?.cwd ?? p?.cwd ?? null,
      tab,
      space: space?.id ?? f?.space ?? null,
      machine: space?.machine ?? null,
    };
  }

  done() {
    this.closed = true;
    closeOverlay(props().overlay);
  }

  // Closes first so dialogs the command opens get the keyboard.
  then(name, args = {}) {
    this.done();
    run(name, args);
  }

  actions() {
    const t = this.tgt;
    // A Map keeps the listed order; digit keys would sort first in an object.
    const a = new Map();
    const add = (key, label, fn) => a.set(key, { label, fn });
    add("d", "split right", () => this.then("pane.split", { direction: "right", pane: t.pane }));
    add("D", "split down", () => this.then("pane.split", { direction: "down", pane: t.pane }));
    add("x", "close pane", () => this.then("pane.close", { pane: t.pane }));
    add("z", "zoom", () => this.then("pane.zoom", { pane: t.pane }));
    add("h", "focus left", () => this.then("pane.go", { direction: "left" }));
    add("k", "focus up", () => this.then("pane.go", { direction: "up" }));
    add("l", "focus right", () => this.then("pane.go", { direction: "right" }));
    add("H", "swap left", () => this.then("pane.swap", { pane: t.pane, direction: "left" }));
    add("J", "swap down", () => this.then("pane.swap", { pane: t.pane, direction: "down" }));
    add("K", "swap up", () => this.then("pane.swap", { pane: t.pane, direction: "up" }));
    add("L", "swap right", () => this.then("pane.swap", { pane: t.pane, direction: "right" }));
    add("[", "previous pane", () => this.cyclePane(-1));
    add("]", "next pane", () => this.cyclePane(1));
    add("tab", "last pane", () => this.lastPane());
    add("P", "rename pane", () => this.then("pane.rename", { pane: t.pane }));
    add("r", "resize mode", () => (this.mode = "resize"));
    add("e", "edit scrollback", () => this.editScrollback());
    add("v", "copy mode", () => this.then("mod.open", { name: "copy-mode" }));
    add("c", "new tab", () => this.then("tab.new", { space: t.space }));
    add("{", "previous tab", () => this.then("tab.prev"));
    add("}", "next tab", () => this.then("tab.next"));
    add("T", "rename tab", () => this.then("tab.rename", { id: t.tab }));
    add("X", "close tab", () => this.then("tab.close", { id: t.tab }));
    add("n", "open space", () => this.then("mod.open", { name: "open-space" }));
    add("N", "new space", () => this.then("space.new"));
    add("R", "rename space", () => this.then("space.rename", { id: t.space }));
    add("W", "close space", () => this.then("space.close", { id: t.space }));
    add(",", "previous space", () => this.then("space.prev"));
    add(".", "next space", () => this.then("space.next"));
    add("p", "space picker", () => this.then("mod.open", { name: "picker" }));
    add("f", "goto", () => this.then("mod.open", { name: "picker" }));
    add("G", "new worktree", () => {
      this.done();
      openOverlay({ mod: "worktree", kind: "dialog", width: 460, height: 280, props: { space: t.space, folder: t.cwd, action: "new" } });
    });
    for (let i = 1; i <= 9; i++) add(String(i), i === 1 ? "agent 1..9" : null, () => this.then("agent.select", { index: i }));
    // The TUI ran in a terminal that sent these two keys as 1 after the prefix.
    add("a", "agent 1", () => this.then("agent.select", { index: 1 }));
    add("j", null, () => this.then("agent.select", { index: 1 }));
    add("s", "next agent", () => this.then("agent.next"));
    add("o", "notified agent", () => this.notified());
    add("g", "yazi", () => this.yazi());
    add("Z", "zoetrope", () => this.zoetrope());
    add("b", "toggle sidebar", () => this.then("layout.toggle", { id: "sidebar" }));
    add(";", "settings", () => this.then("app.settings"));
    add("?", "help", () => this.then("app.help"));
    // The app reloads config files on save, so there is nothing to do.
    add("S", "reload config", () => this.done());
    // Pressing the prefix again sends it to the program, as in the TUI.
    add("ctrl-a", "send ctrl-a", () => this.then("terminal.send_key", { keys: "ctrl-a", terminal: t.terminal }));
    add("cmd-j", null, () => this.then("terminal.send_key", { keys: "cmd-j", terminal: t.terminal }));
    return a;
  }

  async press(key, cx) {
    // A key bound in keys.json can also reach on_key_down; act on it once.
    if (this.busy || this.closed) return;
    if (this.mode === "resize") {
      const dir = { h: "left", j: "down", k: "up", l: "right", left: "left", down: "down", up: "up", right: "right" }[key];
      if (dir) run("pane.resize", { direction: dir, pane: this.tgt.pane });
      else if (key === "escape" || key === "enter") this.done();
      return;
    }
    const act = this.actions().get(key);
    if (!act) return this.done();
    try {
      await act.fn();
    } catch (err) {
      this.done();
      notify({ title: "prefix", body: String(err?.message ?? err), level: "error" });
    }
    cx?.notify();
  }

  cyclePane(step) {
    const list = panes().filter((p) => p.tab === this.tgt.tab);
    const i = list.findIndex((p) => p.pane === this.tgt.pane);
    if (list.length < 2 || i < 0) return this.done();
    this.then("pane.focus", { pane: list[(i + step + list.length) % list.length].pane });
  }

  // NOTE: nav.panes is [current, previous], kept by personal-side across spaces and tabs.
  lastPane() {
    const prev = (shared("nav.panes") ?? [])[1];
    if (prev && panes().some((p) => p.pane === prev)) return this.then("pane.focus", { pane: prev });
    this.done();
    notify({ title: "prefix", body: "直前の pane がない", level: "info", timeout: 3000 });
  }

  // The TUI jumps to the pane of the last notification; the app keeps no such
  // record, so this goes to the agent that most recently needed you or finished.
  notified() {
    const list = agents().filter((x) => x.status === "blocked" || x.status === "done");
    list.sort((x, y) => (y.status === "blocked") - (x.status === "blocked") || (y.since ?? 0) - (x.since ?? 0));
    if (list[0]) return this.then("agent.focus", { terminal: list[0].address });
    this.done();
    notify({ title: "prefix", body: "対応が必要な agent はいない", level: "info", timeout: 3000 });
  }

  // A pane that closes when its program ends, zoomed like the TUI's command pane.
  async zoomedPane(label, argv) {
    if (!this.tgt.pane) throw new Error("pane に focus がない");
    this.busy = label;
    const r = await exec("herdr-app", ["do", "pane.split", JSON.stringify({ direction: "right", pane: this.tgt.pane, argv })]);
    const out = JSON.parse(r.stdout || "{}");
    if (r.code !== 0 || !out.pane) throw new Error(out.error ?? r.stderr ?? "pane.split failed");
    run("pane.zoom", { pane: out.pane });
    this.done();
  }

  async yazi() {
    const t = this.tgt;
    const env = ["env"];
    // NOTE: the yazi plugin send-to-agent reads these variables and pastes into this terminal through herdr-app, which only reaches this computer.
    if (!t.machine && t.terminal) env.push("HERDR_APP_SOURCE_TERMINAL=" + t.terminal, "HERDR_APP_SOURCE_CWD=" + (t.cwd ?? ""));
    // The input source stays ASCII for yazi, as the TUI's command does.
    this.restoreSource = false;
    await this.zoomedPane("yazi", ["/bin/sh", "-c", 'cd -- "$1" 2>/dev/null; shift; exec "$@" yazi', "sh", t.cwd ?? "", ...env]);
  }

  async editScrollback() {
    const t = this.tgt;
    if (!t.terminal) throw new Error("terminal に focus がない");
    // Runs on the terminal's machine, where hc reads it by its bare address.
    const script = 'f=$(mktemp "\x24{TMPDIR:-/tmp}/scrollback.XXXXXX") && hc read --lines 100000 "$1" > "$f" && exec \x24{EDITOR:-vi} "$f"';
    await this.zoomedPane("scrollback", ["/bin/sh", "-c", script, "sh", bare(t.terminal)]);
  }

  async zoetrope() {
    const t = this.tgt;
    const term = terminals().find((x) => x.address === t.terminal);
    // The same key closes it, as the TUI overlay does.
    if (term && /(^|\/)zoe$/.test(term.argv?.[0] ?? "")) return this.then("pane.close", { pane: t.pane });
    const transcript = term?.labels?.["cc.transcript"];
    if (!transcript) {
      this.done();
      notify({ title: "zoetrope", body: "この terminal には cc.transcript の label がない", level: "warning", timeout: 4000 });
      return;
    }
    await this.zoomedPane("zoetrope", ["zoe", "--provider", "claude", "--follow", transcript]);
  }

  hints() {
    if (this.mode === "resize") return [["h j k l", "resize"], ["esc / enter", "done"]];
    const shown = [...this.actions()].filter(([, v]) => v.label);
    return shown.map(([k, v]) => [k === "1" ? "1..9" : k, v.label]);
  }

  render(cx) {
    const t = theme();
    const hints = this.hints();
    const cols = this.mode === "resize" ? 2 : 4;
    const rows = Math.ceil(hints.length / cols);
    const columns = Array.from({ length: cols }, (_, c) => hints.slice(c * rows, (c + 1) * rows));
    return v_flex()
      .id("prefix")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        cx.stop_propagation();
        this.press(normalize(e), cx);
      })
      .size_full()
      .min_h(0)
      .p(14)
      .gap(10)
      .bg(t.popover)
      .text_size(12)
      .child(
        h_flex()
          .items_center()
          .child(div().flex_1().text_size(13).font_semibold().text_color(t.foreground).child(this.busy ? this.busy + "…" : this.mode === "resize" ? "RESIZE" : "PREFIX"))
          .child(div().text_size(11).text_color(t.dim).child("Esc")),
      )
      .child(
        h_flex().gap(16).items_start().children(
          columns.map((list, c) =>
            v_flex().id("col-" + c).flex_1().gap(3).children(
              list.map(([k, label]) =>
                h_flex().gap(8).items_center()
                  .child(div().w(52).flex_none().text_color(t.accent).font_semibold().child(k))
                  .child(div().flex_1().truncate().text_color(t.muted).child(label)),
              ),
            ),
          ),
        ),
      );
  }
}
