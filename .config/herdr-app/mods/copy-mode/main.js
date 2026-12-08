// Herdr TUI's copy mode: move a cursor through the screen and scrollback with
// vi keys, select, and copy. Opened on the focused terminal with
// mod.open {name: "copy-mode"}; "copy-mode.key:<key>" runs a key as if pressed.

import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { run, props, closeOverlay, theme, focused, terminals, terminalRows, panes, nextCommand, checking } from "herdr";

const CHUNK = 128;
const NAMED = new Set(["escape", "enter", "left", "right", "up", "down", "pageup", "pagedown", "home", "end", "backspace", "space"]);
// For keys that arrive without key_char, as the TUI maps shifted ASCII keys.
const SHIFTED = { 1: "!", 2: "@", 3: "#", 4: "$", 5: "%", 6: "^", 7: "&", 8: "*", 9: "(", 0: ")", "-": "_", "=": "+", "[": "{", "]": "}", "\\": "|", ";": ":", "'": '"', ",": "<", ".": ">", "/": "?", "`": "~" };

// Spells a key the way "copy-mode.key:<key>" takes it: a typed character, a named key, or ctrl-<letter>.
function token(e) {
  const m = e.modifiers ?? {};
  if (m.platform || m.alt || m.function) return null;
  if (m.control) return /^[a-z]$/.test(e.key) ? "ctrl-" + e.key : null;
  if (NAMED.has(e.key)) return e.key;
  const ch = e.key_char;
  if (ch && [...ch].length === 1) return ch === " " ? "space" : ch;
  if (e.key && [...e.key].length === 1) {
    if (!m.shift) return e.key;
    return /^[a-z]$/.test(e.key) ? e.key.toUpperCase() : SHIFTED[e.key] ?? e.key;
  }
  return null;
}

function normalize(k) {
  if (k === "esc") return "escape";
  if (k === "return") return "enter";
  if (k === " ") return "space";
  if (k === "page_up" || k === "pgup") return "pageup";
  if (k === "page_down" || k === "pgdn") return "pagedown";
  if (k.startsWith("ctrl+")) return "ctrl-" + k.slice(5);
  return k;
}

const blank = (t) => !t || /^\s+$/u.test(t);
const wordClass = (t, big) => (blank(t) ? 0 : big ? 1 : /^[\p{L}\p{N}_]/u.test(t) ? 1 : 2);
const before = (a, b) => a.row < b.row || (a.row === b.row && a.col < b.col);
const same = (a, b) => !!a && !!b && a.row === b.row && a.col === b.col;

export default class CopyMode extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.ready = false;
    this.done = false;
    this.queue = [];
    this.cursor = { row: 0, col: 0 };
    // null, {row, col} for a character selection, or {row, line: true} for V.
    this.anchor = null;
    this.query = "";
    this.direction = 1;
    // The search prompt's text while it is open, else null.
    this.prompt = null;
    this.match = null;
    this.cache = new Map();
    this.total = 0;
    this.cols = 1;
    if (checking()) return;
    const f = focused();
    this.term = f?.terminal ?? null;
    this.pane = f?.pane ?? null;
    if (!this.term) {
      this.exit(false);
      return;
    }
    this.entryFromBottom = this.view()?.from_bottom ?? 0;
    cx.spawn(async (cx) => {
      await this.start(cx);
      cx.notify();
    });
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c.startsWith("key:")) this.press(normalize(c.slice(4)));
        cx.notify();
      }
    });
  }

  async close(_cx) {
    this.exit(false);
  }

  selection() {
    return terminals().find((t) => t.address === this.term)?.selection ?? null;
  }

  // The focused pane's scroll: offset is the top row shown, len the rows shown.
  view() {
    const all = panes();
    const p = all.find((p) => p.pane === this.pane && p.terminal === this.term) ?? all.find((p) => p.terminal === this.term && p.focused) ?? all.find((p) => p.terminal === this.term);
    return p?.scroll ?? null;
  }

  viewRows() {
    // No scroll info on the alternate screen, where the rows are the screen.
    return this.view()?.len ?? (this.total || 24);
  }

  async start(cx) {
    const wait = (ms) => new Promise((resolve) => cx.timer.after(ms, () => resolve()));
    const prev = JSON.stringify(this.selection());
    // Start where the program's cursor is, as the TUI does, and read it back from the selection.
    run("terminal.select", { terminal: this.term });
    let sel = null;
    for (let i = 0; i < 25; i++) {
      await wait(20);
      sel = this.selection();
      if (sel && JSON.stringify(sel) !== prev) break;
    }
    this.refresh();
    const v = this.view();
    const top = v ? v.offset : Math.max(0, this.total - this.viewRows());
    const bottom = top + (v?.len ?? this.viewRows()) - 1;
    if (sel && sel.end.row >= top && sel.end.row <= bottom) this.cursor = { ...sel.end };
    else this.cursor = { row: Math.min(bottom, Math.max(0, this.total - 1)), col: 0 };
    this.ready = true;
    this.paint();
    for (const k of this.queue.splice(0)) this.press(k);
  }

  // Rows are re-read on every key: output may have arrived since.
  refresh() {
    this.cache.clear();
    const r = terminalRows(this.term, 0, 1);
    this.total = r?.total ?? 0;
    this.cols = 1;
    for (const row of [this.cursor.row, this.total - 1]) {
      const cells = this.row(row)?.cells;
      if (cells && cells.length > this.cols) this.cols = cells.length;
    }
  }

  // Cells by column; a wide character fills its second column too, marked head: false.
  row(n) {
    if (n < 0 || n >= this.total) return null;
    if (!this.cache.has(n)) {
      const from = Math.floor(n / CHUNK) * CHUNK;
      const r = terminalRows(this.term, from, Math.min(CHUNK, this.total - from));
      if (!r) return null;
      r.rows.forEach((row, i) => {
        const cells = [];
        for (const c of row.cells) {
          cells.push({ t: c.text, head: true });
          if (c.wide) cells.push({ t: c.text, head: false });
        }
        this.cache.set(from + i, { cells, wrapped: row.wrapped });
      });
    }
    return this.cache.get(n) ?? null;
  }

  // Head cells after (dir 1) or before (dir -1) a position; a row that doesn't wrap ends with a break.
  *walk(from, dir, limit = 5000) {
    let row = from.row;
    let col = from.col + dir;
    for (let rows = 0; rows < limit; rows++) {
      const r = this.row(row);
      if (!r) return;
      if (dir > 0) {
        for (; col < r.cells.length; col++) if (r.cells[col].head) yield { row, col, t: r.cells[col].t };
        if (!r.wrapped) yield { row, col: r.cells.length, t: "", gap: true };
        row += 1;
        col = 0;
      } else {
        for (col = Math.min(col, r.cells.length - 1); col >= 0; col--) if (r.cells[col].head) yield { row, col, t: r.cells[col].t };
        const up = this.row(row - 1);
        if (!up) return;
        if (!up.wrapped) yield { row: row - 1, col: up.cells.length, t: "", gap: true };
        row -= 1;
        col = up.cells.length - 1;
      }
    }
  }

  cellAt(p) {
    return this.row(p.row)?.cells[p.col]?.t ?? "";
  }

  wordStart(big) {
    const c0 = wordClass(this.cellAt(this.cursor), big);
    const it = this.walk(this.cursor, 1);
    let x = it.next().value;
    if (c0 !== 0) while (x && !x.gap && wordClass(x.t, big) === c0) x = it.next().value;
    while (x && (x.gap || wordClass(x.t, big) === 0)) x = it.next().value;
    return x ?? null;
  }

  // e moves forward to a word's last cell; b back to its first.
  wordEdge(big, dir) {
    const it = this.walk(this.cursor, dir);
    let x = it.next().value;
    while (x && (x.gap || wordClass(x.t, big) === 0)) x = it.next().value;
    if (!x) return null;
    const c = wordClass(x.t, big);
    let last = x;
    for (;;) {
      const n = it.next().value;
      if (!n || n.gap || wordClass(n.t, big) !== c) break;
      last = n;
    }
    return last;
  }

  paragraph(dir) {
    for (let d = 1; d < Math.min(this.total, 1000); d++) {
      const r = this.row(this.cursor.row + dir * d);
      if (!r) return null;
      if (r.cells.every((c) => blank(c.t))) return { row: this.cursor.row + dir * d, col: this.cursor.col };
    }
    return null;
  }

  lineEdge(last) {
    const cells = this.row(this.cursor.row)?.cells ?? [];
    let col = 0;
    if (last) {
      for (let i = cells.length - 1; i >= 0; i--) if (cells[i].head && !blank(cells[i].t)) { col = i; break; }
    } else {
      const i = cells.findIndex((c) => c.head && !blank(c.t));
      col = i < 0 ? 0 : i;
    }
    return { row: this.cursor.row, col };
  }

  // The logical line (wrapped rows joined) containing row n, with each character's cell.
  line(n) {
    let start = n;
    while (start > 0 && this.row(start - 1)?.wrapped) start--;
    let end = n;
    while (end < this.total - 1 && this.row(end)?.wrapped) end++;
    let text = "";
    let lower = "";
    const at = [];
    for (let row = start; row <= end; row++) {
      const cells = this.row(row)?.cells ?? [];
      cells.forEach((c, col) => {
        if (!c.head) return;
        const t = c.t || " ";
        const l = t.toLowerCase();
        text += t;
        lower += l;
        for (let i = 0; i < Math.max(t.length, l.length); i++) at.push({ row, col });
      });
    }
    return { start, end, text, lower, at };
  }

  // Literal, case-insensitive unless the query has an uppercase letter; wraps around.
  search(dir) {
    const q = this.query;
    if (!q || this.total === 0) return null;
    const fold = q === q.toLowerCase();
    const from = this.cursor;
    const matchesIn = (ln) => {
      const hay = fold ? ln.lower : ln.text;
      const out = [];
      for (let i = hay.indexOf(q); i >= 0; i = hay.indexOf(q, i + 1)) {
        const s = ln.at[i];
        const e = ln.at[Math.min(i + q.length - 1, ln.at.length - 1)];
        if (s && e) out.push({ start: s, end: e });
      }
      return out;
    };
    const first = this.line(from.row);
    let ln = first;
    let seen = 0;
    for (;;) {
      const ms = matchesIn(ln);
      const wrapped = seen > 0 && ln.start === first.start;
      const pick = dir > 0
        ? ms.find((m) => (ln.start === first.start && !wrapped ? before(from, m.start) : true))
        : [...ms].reverse().find((m) => (ln.start === first.start && !wrapped ? before(m.start, from) : true));
      if (pick) return pick;
      if (wrapped) return null;
      seen += ln.end - ln.start + 1;
      let next = dir > 0 ? ln.end + 1 : ln.start - 1;
      if (next >= this.total) next = 0;
      if (next < 0) next = this.total - 1;
      ln = this.line(next);
      if (seen > this.total + 1 && ln.start !== first.start) return null;
    }
  }

  find(dir) {
    const m = this.search(dir);
    if (m) {
      this.match = m;
      this.cursor = { ...m.start };
    }
  }

  page(dir, half) {
    const h = this.viewRows();
    const n = h <= 2 ? 1 : half ? Math.floor(h / 2) : h - 2;
    this.cursor.row = Math.max(0, Math.min(this.total - 1, this.cursor.row + dir * n));
    run("terminal.scroll", { terminal: this.term, lines: dir * n });
  }

  // Shows the cursor as the selection's moving end; without v or V it is a one-cell selection,
  // or the current search match when the cursor is on it.
  paint() {
    const t = this.term;
    const c = this.cursor;
    if (this.anchor?.line) run("terminal.select", { terminal: t, at: { row: this.anchor.row, col: 0 }, to: c, mode: "line" });
    else if (this.anchor) run("terminal.select", { terminal: t, at: this.anchor, to: c });
    else if (this.match && same(this.match.start, c)) run("terminal.select", { terminal: t, at: this.match.end, to: c });
    else run("terminal.select", { terminal: t, at: c, to: c });
  }

  press(k) {
    if (this.done) return false;
    if (!this.ready) {
      this.queue.push(k);
      return true;
    }
    if (this.prompt !== null) return this.typePrompt(k);
    this.refresh();
    const c = this.cursor;
    const moveTo = (p) => {
      if (p) this.cursor = { row: p.row, col: p.col };
    };
    switch (k) {
      case "escape":
        if (this.anchor || this.query || this.match) {
          this.anchor = null;
          this.query = "";
          this.match = null;
          break;
        }
        this.exit(false);
        return true;
      case "q":
        this.exit(false);
        return true;
      case "y":
      case "enter":
        this.exit(true);
        return true;
      case "v":
      case "space":
        this.anchor = { row: c.row, col: c.col };
        break;
      case "V":
        this.anchor = { row: c.row, line: true };
        break;
      case "h":
      case "left":
        c.col = Math.max(0, c.col - 1);
        break;
      case "l":
      case "right":
        c.col = Math.min(this.cols - 1, c.col + 1);
        break;
      case "k":
      case "up":
        c.row = Math.max(0, c.row - 1);
        break;
      case "j":
      case "down":
        c.row = Math.min(this.total - 1, c.row + 1);
        break;
      case "pageup":
      case "ctrl-b":
        this.page(-1, false);
        break;
      case "pagedown":
      case "ctrl-f":
        this.page(1, false);
        break;
      case "ctrl-u":
        this.page(-1, true);
        break;
      case "ctrl-d":
        this.page(1, true);
        break;
      case "g":
        c.row = 0;
        break;
      case "G":
        c.row = Math.max(0, this.total - 1);
        break;
      case "0":
      case "home":
        c.col = 0;
        break;
      case "$":
      case "end":
        moveTo(this.lineEdge(true));
        break;
      case "^":
        moveTo(this.lineEdge(false));
        break;
      case "w":
        moveTo(this.wordStart(false));
        break;
      case "W":
        moveTo(this.wordStart(true));
        break;
      case "e":
        moveTo(this.wordEdge(false, 1));
        break;
      case "E":
        moveTo(this.wordEdge(true, 1));
        break;
      case "b":
        moveTo(this.wordEdge(false, -1));
        break;
      case "B":
        moveTo(this.wordEdge(true, -1));
        break;
      case "{":
        moveTo(this.paragraph(-1));
        break;
      case "}":
        moveTo(this.paragraph(1));
        break;
      case "/":
        this.direction = 1;
        this.prompt = "";
        return true;
      case "?":
        this.direction = -1;
        this.prompt = "";
        return true;
      case "n":
        this.find(this.direction);
        break;
      case "N":
        this.find(-this.direction);
        break;
      default:
        return false;
    }
    this.paint();
    return true;
  }

  typePrompt(k) {
    if (k === "escape") this.prompt = null;
    else if (k === "enter") {
      const q = this.prompt;
      this.prompt = null;
      if (q) {
        this.query = q;
        this.refresh();
        this.find(this.direction);
        this.paint();
      }
    } else if (k === "backspace") this.prompt = [...this.prompt].slice(0, -1).join("");
    else if (k === "space") this.prompt += " ";
    else if ([...k].length === 1) this.prompt += k;
    else return false;
    return true;
  }

  exit(copy) {
    if (this.done) return;
    this.done = true;
    const t = this.term;
    if (t) {
      if (copy && (this.anchor || this.match)) {
        if (!this.anchor) run("terminal.select", { terminal: t, at: this.match.start, to: this.match.end });
        run("terminal.copy");
      }
      run("terminal.clear_selection", { terminal: t });
      // Back to where the view was when copy mode opened, as the TUI does.
      run("terminal.scroll", { terminal: t, to: "bottom" });
      if (this.entryFromBottom > 0) run("terminal.scroll", { terminal: t, lines: -this.entryFromBottom });
    }
    const id = props()?.overlay;
    if (id) closeOverlay(id);
  }

  render(cx) {
    const t = theme();
    const mode = this.anchor?.line ? "V-LINE" : this.anchor ? "VISUAL" : "";
    const info = this.prompt !== null
      ? (this.direction > 0 ? "/" : "?") + this.prompt + "▏"
      : this.query ? (this.direction > 0 ? "/" : "?") + this.query : "";
    const pos = this.total ? (this.cursor.row + 1) + "/" + this.total + ":" + (this.cursor.col + 1) : "";
    return h_flex()
      .id("copy-mode")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        const k = token(e);
        if (k && this.press(k)) {
          cx.stop_propagation();
          cx.notify();
        }
      })      .size_full()
      .px(10)
      .gap(10)
      .items_center()
      .rounded(6)
      .bg(t.popover)
      .text_size(12)
      .child(div().px(6).rounded(4).bg(t.accent).text_color(t.accent_foreground).font_semibold().child("COPY"))
      .when(mode !== "", (el) => el.child(div().text_color(t.foreground).font_semibold().child(mode)))
      .child(div().flex_1().min_w(0).truncate().text_color(this.prompt !== null ? t.foreground : t.muted).child(info))
      .child(div().text_color(t.dim).child(pos));
  }
}
