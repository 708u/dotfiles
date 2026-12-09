// Go to a tab. Drops from the Terminals layout's space chip (popup, at: "top"). One line per
// tab, its space beside it. Spaces with something that needs you come first, quiet spaces
// (no agent running) fold into "earlier". Type words to filter (each must appear in the
// space, tab or agent name), ↑/↓ and Enter to go, ctrl+d to close
// a tab, Esc to leave. Last rows: new work (a tab here, a space on this
// computer or on each connected machine).

import { View, div, svg } from "gpui-kit";
import type { AsyncContext, Color, Context, Element, FocusHandle } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { agents, spaces, terminals, panes, run, hc, theme, settings, props, closeOverlay, openOverlay, shared, setShared } from "herdr";
import type { AgentInfo, SpaceInfo, Status, TabInfo } from "herdr";
import type { Props } from "gpui-shell";
import { filterTerms, matchesTerms } from "./filter.js";
import { spaceAvatar } from "./avatar.js";
import { PROJECT_COLORS, assignColors } from "./colors.js";
import { label } from "./label.js";
import { listRows } from "./rows.js";
import type { ListRow } from "./rows.js";
import { spaceTree, teamSize } from "./tree.js";

type Theme = Record<string, Color>;

interface HcMachine {
  name: string;
  state: string;
  temporary?: boolean;
}

interface TabRow {
  w: SpaceInfo;
  ctx: TabInfo;
  mine: AgentInfo[];
  label: string;
  team: number;
  depth: number;
}

type Row = ListRow<TabRow>;

const LIST_MAX = 520;

const MARK: Record<string, Color> = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };

function spaceColors(): Record<string, string> {
  const { colors, changed } = assignColors(spaces(), shared("space.colors") as Record<string, string> ?? {});
  if (changed) setShared("space.colors", colors);
  return colors;
}
function spaceColor(t: Theme, p: SpaceInfo): Color {
  if (p.name === "~") return t.dim;
  const c = spaceColors()[p.id] ?? PROJECT_COLORS[0];
  return c.startsWith("#") ? c as Color : (MARK[c] ?? t[c]);
}

export default class Picker extends View {
  declare filter: string;
  declare input: InputState;
  declare at: number | null;
  declare scroll: number;
  declare showEarlier: boolean;
  declare machines: string[];
  declare handle: FocusHandle;
  declare listHeight: number;

  init(_props: Props, cx: AsyncContext) {
    this.filter = "";
    this.input = InputState.new({ placeholder: "Go to a tab, space or agent…" });
    this.input.on("change", (_e, cx) => {
      this.filter = this.input.value();
      this.at = this.filter ? Math.max(0, this.rows().findIndex(r => r.kind === "ctx")) : 0;
      cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.go(this.rows()[this.at], cx));
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
    this.at = null;
    this.scroll = 0;
    this.showEarlier = false;
    this.machines = [];
    this.handle = cx.focus_handle();
    cx.spawn(async (cx) => {
      try {
        const r = await hc(["machine", "ls", "--json"]);
        if (r.code === 0) this.machines = (JSON.parse(r.stdout).machines ?? []).filter((m: HcMachine) => m.state === "connected" && !m.temporary).map((m: HcMachine) => m.name);
      } catch {}
      cx.notify();
    });
  }

  close() {
    closeOverlay(props().overlay);
  }

  rows(filter = this.filter, showEarlier = this.showEarlier): Row[] {
    const terms = filterTerms(filter);
    const all = agents();
    const allPanes = panes();
    const live = terminals().filter((x) => x.state === "live");
    const sp = spaces();
    const tree = spaceTree(sp, (shared("space.parents") ?? {}) as Record<string, string>);
    const groups = new Map(sp.map((w) => {
      const names = [w.name, ...tree.ancestors(w).map((a) => a.name)];
      const ctxs = w.tabs
        .map((ctx) => {
          const mine = all.filter((a) => a.tab === ctx.id);
          const lead = allPanes.find((p) => p.tab === ctx.id && p.program?.agent) ?? allPanes.find((p) => p.tab === ctx.id);
          // Remote panes may name their terminal without the machine; terminals() always has it.
          const address = lead?.terminal && w.machine && !lead.terminal.startsWith(`${w.machine}/`) ? `${w.machine}/${lead.terminal}` : lead?.terminal;
          const terminalName = live.find((x) => x.address === address)?.name ?? undefined;
          return { w, ctx, mine, label: label(ctx, lead, terminalName), team: teamSize(live, mine.map((a) => a.address)), depth: 0 };
        })
        .filter((c) => matchesTerms(terms, [...names, c.label, ...c.mine.map((a) => a.program?.name ?? "")]));
      return [w.id, ctxs] as const;
    }));
    return listRows(tree.units(groups), showEarlier || terms.length > 0, this.machines);
  }

  go(r: Row, cx?: Context) {
    if (!r) return;
    if (r.kind === "earlier") {
      this.at = this.rows().findIndex(r => r.kind === "earlier");
      this.showEarlier = !this.showEarlier;
      this.input.focus();
      cx.notify();
      return;
    }
    this.close();
    if (r.kind === "ctx") run("tab.select", { id: r.ctx.id });
    else if (r.kind === "new") run("tab.new");
    else if (r.kind === "space") run("space.new", { machine: r.machine ?? "" });
  }

  glyph(t: Theme, st: Status | null) {
    if (st === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900);
    return div().w(12).flex_none().text_color(t[st] ?? t.dim).child(st === "idle" ? "○" : st ? "●" : "·");
  }

  render() {
    const t = theme() as Theme;
    const rows = this.rows();
    const pickable = rows;
    // Opens on where you are.
    if (this.at === null) this.at = Math.max(0, pickable.findIndex((r) => r.kind === "ctx" && r.w.active && r.ctx.active));
    this.at = Math.min(this.at, pickable.length - 1);
    const sel = pickable[this.at];
    // One continuous strip: each row at a fixed y. Scrolling moves the strip only as far
    // as it takes to keep the selected row in view, so the arrows can't run the selection
    // off the list.
    const H = { earlier: 35, new: 32, ctx: 28, space: 28 };
    const tops: number[] = [];
    let y = 0;
    rows.forEach((r) => { tops.push(y); y += H[r.kind] ?? 32; });
    const total = y;
    // A filter only removes rows from every space with the quiet ones open, so the list
    // keeps that height and typing doesn't resize the dialog.
    const tallest = this.rows("", true).reduce((sum, r) => sum + (H[r.kind] ?? 32), 0);
    const height = Math.min(LIST_MAX, this.listHeight ?? LIST_MAX);
    const overflows = total > height;
    const maxScroll = Math.max(0, total - height);
    this.scroll = Math.max(0, Math.min(this.scroll, maxScroll));
    const si = rows.indexOf(sel);
    if (si >= 0) {
      if (tops[si] < this.scroll) this.scroll = tops[si];
      if (tops[si] + (H[sel.kind] ?? 32) > this.scroll + height) this.scroll = tops[si] + (H[sel.kind] ?? 32) - height;
    }
    // Rows are always placed at their H offsets, even when they all fit, so a filter that makes the
    // list overflow or fit again doesn't move them by the difference between H and their content.
    const place = (el: Element, i: number) =>
      el.absolute().left(0).right(0).top(tops[i] - this.scroll).bottom(height - (tops[i] + (H[rows[i].kind] ?? 32) - this.scroll));
    const visible = (i: number) => tops[i] + (H[rows[i].kind] ?? 32) > this.scroll && tops[i] < this.scroll + height;

    const row = (r: Row): Element => {
      if (r.kind === "earlier") {
        return h_flex()
          .id("pk-earlier")
          .mt(6)
          .px(10)
          .py(6)
          .border_t(1)
          .border_color(t.border)
          .text_size(12)
          .text_color(t.dim)
          .cursor_pointer()
          .when(r === sel, (el) => el.bg(t.hover).text_color(t.foreground))
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => this.go(r, cx))
          .child(`earlier: ${r.count} quiet space${r.count > 1 ? "s" : ""} ${this.showEarlier ? "▴" : "▾"}`);
      }
      const on = r === sel;
      if (r.kind === "new" || r.kind === "space") {
        const label = r.kind === "new" ? "new tab" : r.machine ? `new space on ${r.machine}` : "new space";
        return h_flex()
          .id(r.kind === "new" ? "pk-new" : `pk-space-${r.machine ?? "here"}`)
          .mx(4)
          .when(r.kind === "new", (el) => el.mt(4))
          .px(10)
          .h(28)
          .items_center()
          .rounded(7)
          .gap(8)
          .text_color(t.muted)
          .cursor_pointer()
          .when(on, (el) => el.bg(t.hover))
          .hover((s) => s.bg(t.hover))
          .on_click(() => this.go(r))
          .child(div().w(12).child("+"))
          .child(label);
      }
      const who = r.mine.map((a) => a.program?.name ?? "agent").join(" · ");
      const here = r.w.active && r.ctx.active;
      return h_flex()
        .id(`pk-${r.ctx.id}`)
        .mx(4)
        .px(10)
        .h(28)
        .rounded(7)
        .gap(10)
        .items_center()
        .cursor_pointer()
        .when(on, (el) => el.bg(t.hover))
        .hover((s) => s.bg(t.hover))
        .on_click(() => this.go(r))
        .child(this.glyph(t, r.ctx.status))
        .child(
          h_flex().w(180).flex_none().gap(6).items_center()
            // Like the sidebar: a child steps in under its parent's name, with no mark of its own.
            .when(r.depth > 0, (el) => el.pl(22 * (r.depth - 1)).child(div().w(16).flex_none().text_color(t.dim).child("└")))
            .when(!r.depth, (el) => el.child(h_flex().size(16).flex_none().rounded(4).bg(spaceColor(t, r.w)).items_center().justify_center().text_size(9.5).font_bold().text_color("#ffffff").child(spaceAvatar(r.w.name))))
            .child(div().flex_1().truncate().text_size(12).text_color(t.dim).child(r.w.name)),
        )
        .child(div().flex_1().truncate().text_color(t.foreground).when(here, (d) => d.font_semibold()).child(r.label))
        .when(r.ctx.status === "blocked", (el) => el.child(div().text_size(11).text_color(t.blocked).child("needs you")))
        .when(r.ctx.status === "done", (el) => el.child(div().text_size(11).text_color(t.done).child("finished")))
        .child(div().text_size(11).text_color(t.dim).child(who + (r.team ? `  +${r.team}` : "")));
    };

    return v_flex()
      .id("picker")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .p(18)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .on_key_down((e, cx) => {
        const k = e.key;
        if (k === "escape") return this.close();
        if (k === "down") this.at = (this.at + 1) % pickable.length;
        else if (k === "up") this.at = (this.at + pickable.length - 1) % pickable.length;
        else if (k === "d" && e.modifiers.control) {
          if (sel?.kind === "ctx") {
            this.close();
            run("tab.close", { id: sel.ctx.id });
          }
        } else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(h_flex().items_center().child(div().flex_1().text_size(15).font_semibold().text_color(t.foreground).child("Go to…")).child(div().id("picker-esc").px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => this.close()).child("Esc")))
      .child(
        h_flex().h(36).flex_none().px(10).gap(8).items_center().rounded(9).border_1().border_color(t.accent).bg(t.background)
          .child(svg("mods/workspace-chrome/search.svg").size(15).text_color(t.dim))
          .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground)),
      )
      .child(
        v_flex()
          .id("pk-list")
          .on_size_change((size, cx) => {
            this.listHeight = size.height / (settings().zoom as number);
            cx.notify();
          })
          .h(Math.min(LIST_MAX, tallest))
          .min_h(0)
          .mb(6)
          .overflow_hidden()
          .when(overflows, (el) =>
            el.on_scroll_wheel((e, cx) => {
              this.scroll = Math.max(0, Math.min(this.scroll - e.delta.y, maxScroll));
              // The selection follows the wheel, so the next frame doesn't scroll back to it.
              while (this.at < pickable.length - 1 && tops[rows.indexOf(pickable[this.at])] < this.scroll) this.at++;
              while (this.at > 0 && tops[rows.indexOf(pickable[this.at])] + (H[pickable[this.at].kind] ?? 32) > this.scroll + height) this.at--;
              cx.notify();
            }))
          .children(rows.map((r, i) => (visible(i) ? place(row(r), i) : null)).filter(Boolean)),
      );
  }
}
