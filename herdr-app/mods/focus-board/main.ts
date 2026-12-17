// The questions a Claude Code session is working through, as threads of cards it writes to a board file.
import { View, div, svg } from "gpui-kit";
import type { AsyncContext, Color, Context } from "gpui-kit";
import type { Props } from "gpui-shell";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { spaces, panes, terminals, focused, readTextFile, theme, settings, window, props, checking } from "herdr";
import { parseBoard, unresolved, resolved, current, progress } from "./state.js";
import type { Board, Card, Role, Status, Thread } from "./state.js";
import { sync, syncAll, next, unread, cleanReveals } from "./reveal.js";
import type { Reveals } from "./reveal.js";
import { pickSource, sourceKey, boardKey } from "./source.js";
import type { Source } from "./source.js";
import { SAMPLE } from "./sample.js";
import { chip, visual } from "./visuals.js";
import { withAlpha } from "./color.js";
import type { Colors } from "./visuals.js";

const DEFAULT_WIDTH = 368;
const KEPT_BOARDS = 40;

const ROLE_NAMES: Record<Role, string> = { fact: "Fact", idea: "Idea", decision: "Decision", question: "Question", risk: "Risk" };
const roleColor = (role: Role, t: Colors) => ({ fact: t.muted, idea: t.accent, decision: t.done, question: t.blocked, risk: t.ansi1 })[role];

interface StoredReveals { at: number; threads: Reveals }

// Board key -> what was opened. Read fresh each time: copies of this mod share the store.
function storedReveals(): Record<string, StoredReveals> {
  try {
    const value = JSON.parse(localStorage.getItem("reveals") ?? "{}") as Record<string, StoredReveals>;
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}

function statusMark(status: Status, t: Colors) {
  const [glyph, color] = ({
    active: ["●", t.working], waiting: ["◆", t.blocked], open: ["○", t.idle ?? t.dim], done: ["✓", t.done], dropped: ["×", t.dim],
  } as Record<Status, [string, Color]>)[status];
  return div().w(14).flex_none().text_center().text_size(12).text_color(color).child(glyph);
}

export default class Focus extends View {
  declare board: Board | null;
  declare shown: string | null;
  declare wanted: string | null;
  declare lastText: string | null | undefined;
  declare reading: boolean;
  declare error: string | null;
  declare reveals: Reveals;
  declare picked: string | null;
  declare lastShown: { thread: string; revealed: number } | null;
  declare resolvedOpen: boolean;
  declare width: number | null;
  declare scroll: ScrollHandle;

  init(_props: Props | undefined, cx: AsyncContext) {
    this.board = null; this.shown = null; this.wanted = null; this.lastText = undefined;
    this.reading = false; this.error = null; this.reveals = {}; this.picked = null; this.lastShown = null; this.width = null;
    this.scroll = ScrollHandle.new();
    this.resolvedOpen = localStorage.getItem("resolved.open") === "true";
    if (checking()) {
      // Every card but the last open, so a check builds each visual and the Next button.
      this.board = SAMPLE;
      this.reveals = Object.fromEntries(SAMPLE.threads.map(th => [th.id, { revealed: Math.max(0, th.cards.length - 1), known: th.cards.length }]));
      return;
    }
    // Render runs when the labels change, but nothing promises that for a hidden panel or a layout-named file.
    cx.timer.every(3000, cx => this.refresh(cx, true));
  }

  refresh(cx: Context, tick = false) {
    if (checking()) return;
    const source = pickSource({ props: props(), spaces: spaces(), panes: panes(), terminals: terminals() as unknown as { address: string; labels?: Record<string, string> }[], focused: focused() });
    const board = boardKey(source);
    if (board !== this.shown) {
      this.shown = board; this.board = null; this.error = null; this.wanted = null; this.lastText = undefined;
      this.picked = null; this.lastShown = null;
      this.reveals = board ? cleanReveals(storedReveals()[board]?.threads) : {};
    }
    if (!source || this.reading || window()?.visible === false) return;
    // A layout-named file has no label to announce a write, and a failed read is tried again.
    const due = sourceKey(source) !== this.wanted || (tick && (!source.terminal || this.error !== null));
    if (due) this.load(source, cx);
  }

  load(source: Source, cx: Context) {
    const board = boardKey(source);
    this.wanted = sourceKey(source);
    this.reading = true;
    cx.spawn(async cx => {
      try {
        const text = await readTextFile(source.path, { on: source.machine });
        if (board !== this.shown || text === this.lastText) return;
        this.lastText = text;
        if (text === null) { this.error = `No board at ${source.path}`; return; }
        const next = parseBoard(text);
        if (!next) { this.error = this.board ? "Cannot read the board · showing the last one that loaded" : "Cannot read the board"; return; }
        this.board = next;
        this.error = null;
        this.saveReveals(syncAll(this.reveals, next.threads));
      } catch (e) {
        if (board === this.shown) this.error = String(e);
      } finally {
        this.reading = false;
        cx.notify();
      }
    });
  }

  saveReveals(reveals: Reveals) {
    this.reveals = reveals;
    if (checking() || !this.shown) return;
    const all = { ...storedReveals(), [this.shown]: { at: Date.now(), threads: reveals } };
    const kept = Object.entries(all).sort(([, a], [, b]) => (b?.at ?? 0) - (a?.at ?? 0)).slice(0, KEPT_BOARDS);
    localStorage.setItem("reveals", JSON.stringify(Object.fromEntries(kept)));
  }

  reveal(thread: Thread, cx: Context) {
    const count = thread.cards.length;
    this.saveReveals({ ...this.reveals, [thread.id]: next(this.reveals[thread.id] ?? sync(undefined, count), count) });
    cx.notify();
  }

  pick(thread: Thread, cx: Context) {
    this.picked = thread.status === "active" || thread.id === current(this.board)?.id ? null : thread.id;
    cx.notify();
  }

  threadRow(th: Thread, shown: Thread, t: Colors) {
    const selected = th.id === shown?.id;
    const count = selected ? 0 : unread(this.reveals[th.id], th.cards.length);
    const outcome = th.outcome && (th.status === "done" || th.status === "waiting" || th.status === "dropped") ? th.outcome : null;
    const ink = th.status === "done" ? t.muted : th.status === "dropped" ? t.dim : t.foreground;
    return v_flex().id(`thread-${th.id}`).px(8).py(3).rounded(7).flex_none().cursor_pointer()
      .when(selected, el => el.bg(t.selected)).hover(s => s.bg(t.hover))
      .on_click((_e, cx) => this.pick(th, cx))
      .child(h_flex().h(22).gap(7).items_center()
        .child(statusMark(th.status, t))
        .child(div().id(`thread-title-${th.id}`).flex_1().min_w(0).truncate().text_color(ink).tooltip(th.title)
          .when(th.status === "dropped", el => el.line_through()).child(th.title))
        .when(th.status === "waiting", el => el.child(chip("Needs you", t.blocked)))
        .when(count > 0, el => el.child(div().id(`thread-unread-${th.id}`).flex_none().text_size(11.5).text_color(t.accent).tooltip(`${count} unread`).child(String(count)))))
      .when(Boolean(outcome), el => el.child(div().id(`thread-outcome-${th.id}`).pl(21).pb(2).truncate().text_size(11.5).text_color(t.muted)
        .tooltip(outcome).child(`→ ${outcome}`)));
  }

  card(c: Card, index: number, last: boolean, thread: Thread, t: Colors, width: number) {
    const color = roleColor(c.role, t);
    return v_flex().gap(6).flex_none()
      .when(last, el => el.p(12).rounded(8).border_1().border_color(t.border).bg(t.raised))
      .when(!last, el => el.px(2).pb(10).border_b_1().border_color(t.border))
      .child(h_flex().gap(8).items_start()
        .child(chip(ROLE_NAMES[c.role], color).mt(1))
        .child(div().flex_1().min_w(0).text_size(14).font_semibold().child(c.title)))
      .when(Boolean(c.note), el => el.child(div().text_size(12.5).text_color(t.muted).child(c.note)))
      .when(Boolean(c.visual), el => el.child(visual(c.visual, { t, width, font: settings().font_family as string, key: `${thread.id}-${index}` })));
  }

  banner(thread: Thread, t: Colors) {
    const look = ({ waiting: ["Needs you", t.blocked], done: ["Resolved", t.done], dropped: ["Dropped", t.dim] } as Partial<Record<Status, [string, Color]>>)[thread.status];
    if (!look || !thread.outcome) return null;
    const [label, color] = look;
    return v_flex().p(10).gap(3).flex_none().rounded(8).border_1().border_color(color).bg(withAlpha(color, "14"))
      .child(div().text_size(10.5).font_semibold().text_color(color).child(label))
      .child(div().text_size(13).child(thread.outcome));
  }

  cards(thread: Thread, t: Colors, width: number) {
    const count = thread.cards.length;
    const reveal = this.reveals[thread.id] ?? sync(undefined, count);
    const open = Math.min(reveal.revealed, count), left = count - open;
    const banner = this.banner(thread, t);
    const first = banner ? 1 : 0;
    const last = this.lastShown;
    if (last?.thread === thread.id && open > last.revealed && open > 0) this.scroll.scroll_to_item(first + open - 1);
    this.lastShown = { thread: thread.id, revealed: open };
    return v_flex().id("focus-cards").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll).px(14).py(12).gap(10)
      .when(Boolean(banner), el => el.child(banner))
      .children(thread.cards.slice(0, open).map((c, i) => this.card(c, i, i === open - 1, thread, t, width)))
      .when(count === 0, el => el.child(div().text_size(12.5).text_color(t.dim).child("No cards yet")))
      .when(left > 0, el => el.child(h_flex().id("focus-next").h(30).flex_none().px(12).items_center().justify_center().rounded(7)
        .border_1().border_color(t.border).text_size(12.5).text_color(t.muted).cursor_pointer()
        .hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => this.reveal(thread, cx))
        .child(`Next (${left} more)`)));
  }

  header(board: Board, following: boolean, t: Colors) {
    const active = board.threads.find(th => th.status === "active");
    const waiting = board.threads.find(th => th.status === "waiting");
    const now = active ?? waiting;
    return v_flex().px(14).pt(6).pb(10).gap(2).flex_none().border_b_1().border_color(t.border)
      .child(h_flex().h(18).gap(6).items_center()
        .child(div().text_size(10.5).font_semibold().text_color(active ? t.working : waiting ? t.blocked : t.dim).child(active || !waiting ? "Now" : "Needs you"))
        .child(div().flex_1())
        .when(!following, el => el.child(div().id("back-to-now").h(18).px(6).flex().items_center().rounded(5).text_size(11).text_color(t.accent)
          .cursor_pointer().hover(s => s.bg(t.hover)).on_click((_e, cx) => { this.picked = null; cx.notify(); }).child("Back to now"))))
      .child(div().text_size(15.5).font_semibold().text_color(now ? t.foreground : t.muted).child(now?.title ?? "Nothing in focus"));
  }

  threads(board: Board, shown: Thread, t: Colors) {
    const done = resolved(board);
    return v_flex().px(6).py(6).gap(1).flex_none().border_b_1().border_color(t.border)
      .children(unresolved(board).map(th => this.threadRow(th, shown, t)))
      .when(done.length > 0, el => el.child(h_flex().id("resolved-toggle").h(26).px(8).gap(7).flex_none().items_center().rounded(7)
        .text_size(11.5).text_color(t.muted).cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_e, cx) => {
          this.resolvedOpen = !this.resolvedOpen;
          if (!checking()) localStorage.setItem("resolved.open", String(this.resolvedOpen));
          cx.notify();
        })
        .child(div().font_medium().child("Resolved"))
        .child(div().text_color(t.dim).child(String(done.length)))
        .child(div().flex_1())
        .child(svg(`mods/workspace-chrome/chevron-${this.resolvedOpen ? "down" : "right"}.svg`).size(13).text_color(t.dim))))
      .when(done.length > 0 && this.resolvedOpen, el => el.child(v_flex().id("resolved-list").max_h(168).overflow_y_scrollbar().gap(1)
        .children(done.map(th => this.threadRow(th, shown, t)))));
  }

  render(cx: Context) {
    this.refresh(cx);
    const t = theme() as Colors;
    const bare = props()?.bare === true;
    const width = (this.width ?? DEFAULT_WIDTH * ((settings().zoom as number) || 1)) / ((settings().zoom as number) || 1);
    const board = this.board;
    if (board && this.picked && !board.threads.some(th => th.id === this.picked)) this.picked = null;
    const auto = board ? current(board) : null;
    const shown = board?.threads.find(th => th.id === this.picked) ?? auto;
    const { done, total } = board ? progress(board) : { done: 0, total: 0 };
    return v_flex().id("focus-root").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .on_size_change((size, cx) => {
        if (size.width === this.width) return;
        this.width = size.width;
        cx.notify();
      })
      .when(!bare, el => el.rounded(10).bg(t.background).border_1().border_color(t.border))
      .child(h_flex().h(bare ? 32 : 42).flex_none().px(14).gap(8).items_center()
        .when(bare, el => el.text_size(12.5))
        .when(!bare || Boolean(board), el => el.border_b(1).border_color(t.border))
        .child((bare ? div().font_medium() : div().font_semibold()).child("Focus"))
        .child(div().id("focus-topic").flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).when(Boolean(board?.title), el => el.tooltip(board.title)).child(board?.title ?? ""))
        .when(total > 0, el => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(`${done} of ${total} resolved`))))
      .when(Boolean(this.error), el => el.child(div().id("focus-error").flex_none().px(14).py(4).truncate().text_size(11.5).text_color(t.ansi1)
        .tooltip(this.error).child(this.error)))
      .when(Boolean(board), el => el
        .child(this.header(board, !this.picked || this.picked === auto?.id, t))
        .when(board.threads.length > 0, el => el.child(this.threads(board, shown, t)))
        .when(Boolean(shown), el => el.child(this.cards(shown, t, width))))
      .when(!board && !this.shown, el => el.child(v_flex().p(14).gap(4).text_size(12.5)
        .child(div().text_color(t.muted).child("The questions this conversation is working through show here, one card at a time."))
        .child(div().text_color(t.dim).child("Ask Claude to run /focus-board in this space to start a board."))))
      .when(!board && Boolean(this.shown) && !this.error, el => el.child(div().p(14).text_size(12).text_color(t.dim).child("Loading board…")));
  }
}
