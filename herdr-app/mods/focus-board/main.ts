// The questions a Claude Code session is working through, as threads of cards it writes to a board file.
import { View, div, svg } from "gpui-kit";
import type { AsyncContext, Color, Context } from "gpui-kit";
import type { Props } from "gpui-shell";
import { v_flex, h_flex, ScrollHandle, InputState, Input } from "gpui-base";
import { spaces, panes, terminals, focused, agents, readTextFile, hc, theme, settings, window, props, checking, appHome } from "herdr";
import * as fs from "fs/promises";
import { parseBoard, unresolved, resolved, progress } from "./state.js";
import type { Board, Card, Overview, Role, Status, Thread } from "./state.js";
import { cleanSeenCounts, keepSeen, scrollTarget, unseen } from "./seen.js";
import type { Seen } from "./seen.js";
import { pickSource, sourceKey, boardKey, agentStatus } from "./source.js";
import type { Source } from "./source.js";
import { SAMPLE, SAMPLE_SHOWN, SAMPLE_ANSWERED, SAMPLE_CONFIRM } from "./sample.js";
import { livePending, pressOption } from "./choice.js";
import type { PendingChoice } from "./choice.js";
import { answeredThread, composeReply, replyBody, replyText, sendError } from "./reply.js";
import { HANDLE_WIDTH, OVERVIEW_GAP, bandCap, headCap, listCap, draggedHeight, draggedWidth, layoutFor, overviewCell, overviewOpen, overviewRows, savedWidth, sidebarWidth } from "./layout.js";
import type { Layout } from "./layout.js";
import { cleanSeen, livePick, overviewKey, overviewUpdated, pickThread, shownThread } from "./selection.js";
import type { ReplyTarget, SentReply } from "./reply.js";
import { chip, rich, visual } from "./visuals.js";
import type { Figure } from "./visuals.js";
import { staleFigures, svgHash, themeSvg } from "./svg.js";
import { withAlpha } from "./color.js";
import type { Colors } from "./visuals.js";

const DEFAULT_WIDTH = 368;
const DEFAULT_HEIGHT = 640;
// The overview band's row with its label and chevron.
const BAND_ROW = 30;
const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const KEPT_BOARDS = 40;
// The confirm row keeps its height before an option is picked, so the question doesn't grow when one is.
const CONFIRM_ROW = 32;
// image() reads files under the app's home, so figures are written there.
const FIGURES = "data/focus-board";
const KEPT_FIGURES = 60;

const ROLE_NAMES: Record<Role, string> = { fact: "Fact", idea: "Idea", decision: "Decision", question: "Question", risk: "Risk" };
const roleColor = (role: Role, t: Colors) => ({ fact: t.muted, idea: t.accent, decision: t.done, question: t.blocked, risk: t.ansi1 })[role];

// overview: the key of the overview as it was when the person last saw it open.
// cards: each topic's card count when it was last shown.
interface StoredReveals { at: number; cards?: Seen; overview?: string }

// Figure hash -> when a copy last drew it, so the cleanup keeps the ones still in use.
function usedFigures(): Record<string, number> {
  try {
    const value = JSON.parse(localStorage.getItem("figures.used") ?? "{}") as Record<string, number>;
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}

// Board key -> what was opened. Read fresh each time: copies of this mod share the store.
function storedReveals(): Record<string, StoredReveals> {
  try {
    const value = JSON.parse(localStorage.getItem("reveals") ?? "{}") as Record<string, StoredReveals>;
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}

const spinner = (t: Colors) => div().w(14).flex_none().text_center().text_size(13).text_color(t.working).frames(SPINNER, 80);

// What each mark at the start of a topic row stands for, now that the row carries no chip.
const MARK_NAMES: Record<Status, string> = { active: "Now", waiting: "Needs you", open: "Open", done: "Resolved", dropped: "Dropped" };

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
  declare seen: Seen;
  declare picked: string | null;
  declare overviewSeen: string | null;
  // What the person chose for the overview band in each arrangement, as saved.
  declare overviewSaved: Record<Layout["kind"], string | null>;
  // The band height the person dragged to in each arrangement, the drag in progress (window px where it
  // started), and the band's drawn height in window px, where a drag starts from.
  declare bandSaved: Record<Layout["kind"], number | null>;
  declare bandDrag: { kind: Layout["kind"]; fromY: number; start: number; before: number | null } | null;
  declare bandDrawn: number | null;
  declare bandHover: boolean;
  declare lastShown: { thread: string; count: number } | null;
  declare resolvedOpen: boolean;
  declare width: number | null;
  declare height: number | null;
  declare scroll: ScrollHandle;
  declare source: Source | null;
  declare input: InputState;
  declare inputFocused: boolean;
  declare draft: string;
  declare replyTo: { thread: string; card: number; title: string } | null;
  declare sending: boolean;
  declare sent: SentReply | null;
  declare answered: string | null;
  declare sendFailure: string | null;
  declare answerFor: string | null;
  declare chosen: Set<string>;
  declare pending: PendingChoice | null;
  declare figures: Map<string, "writing" | "ready" | "failed">;
  // The sidebar width the person dragged to, and the drag in progress (window px where it started).
  declare sidebarSaved: number | null;
  declare drag: { fromX: number; start: number; before: number | null } | null;
  declare handleHover: boolean;

  init(_props: Props | undefined, cx: AsyncContext) {
    this.board = null; this.shown = null; this.wanted = null; this.lastText = undefined;
    this.reading = false; this.error = null; this.seen = {}; this.picked = null; this.overviewSeen = null; this.lastShown = null; this.width = null; this.height = null;
    this.overviewSaved = { side: localStorage.getItem("overview.open.side"), stacked: localStorage.getItem("overview.open.stacked") };
    this.bandSaved = { side: savedWidth(localStorage.getItem("overview.height.side")), stacked: savedWidth(localStorage.getItem("overview.height.stacked")) };
    this.bandDrag = null; this.bandDrawn = null; this.bandHover = false;
    this.scroll = ScrollHandle.new();
    this.resolvedOpen = localStorage.getItem("resolved.open") === "true";
    this.source = null; this.inputFocused = false; this.draft = ""; this.replyTo = null;
    this.sending = false; this.sent = null; this.sendFailure = null; this.answered = null;
    this.input = InputState.new({ placeholder: "Reply about this question…" });
    this.input.on("change", (_e, cx) => { this.draft = this.input.value(); this.sendFailure = null; cx.notify(); });
    this.input.on("submit", (_e, cx) => this.submitDraft(cx));
    this.input.on("focus", (_e, cx) => { this.inputFocused = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.inputFocused = false; cx.notify(); });
    this.answerFor = null; this.chosen = new Set(); this.pending = null;
    this.figures = new Map();
    this.sidebarSaved = savedWidth(localStorage.getItem("sidebar.width")); this.drag = null; this.handleHover = false;
    if (checking()) {
      // Nothing seen, so a check builds the unread counts in the list.
      this.board = SAMPLE;
      this.picked = SAMPLE_SHOWN;
      const card = SAMPLE.threads.find(th => th.id === SAMPLE_SHOWN).cards[0];
      this.replyTo = { thread: SAMPLE_SHOWN, card: card.id, title: card.title };
      // One option picked, so the check builds both looks of a multiple-choice button.
      this.answerFor = SAMPLE_SHOWN;
      this.chosen = new Set(SAMPLE.threads.find(th => th.id === SAMPLE_SHOWN).options.slice(0, 1));
      this.sent = { thread: SAMPLE_ANSWERED, body: "よい", rev: SAMPLE.rev };
      this.pending = { thread: SAMPLE_CONFIRM, option: SAMPLE.threads.find(th => th.id === SAMPLE_CONFIRM).confirm[0], rev: SAMPLE.rev };
      return;
    }
    // Render runs when the labels change, but nothing promises that for a hidden panel or a layout-named file.
    cx.timer.every(3000, cx => this.refresh(cx, true));
    cx.spawn(async () => {
      try {
        const dir = `${appHome()}/${FIGURES}`;
        if (!(await fs.exists(dir))) return;
        const used = usedFigures();
        const stale = staleFigures(await fs.readdir(dir), used, KEPT_FIGURES);
        for (const name of stale) {
          await fs.unlink(`${dir}/${name}`);
          delete used[name.slice(4, -4)];
        }
        if (stale.length) localStorage.setItem("figures.used", JSON.stringify(used));
      } catch {}
    });
  }

  // The figure in this theme, as a file image() can draw. The name comes from the themed content, so
  // a theme change draws a new file and an unchanged figure is never written twice.
  figure(source: string, t: Colors, cx: Context): string | null | "failed" {
    const themed = themeSvg(source, t);
    const hash = svgHash(themed);
    const path = `${FIGURES}/svg-${hash}.svg`;
    if (checking()) return path;
    const state = this.figures.get(hash);
    if (state === "ready") return path;
    if (state === "failed") return "failed";
    if (state === "writing") return null;
    this.figures.set(hash, "writing");
    cx.spawn(async cx => {
      try {
        const file = `${appHome()}/${path}`;
        if (!(await fs.exists(file))) {
          await fs.mkdir(`${appHome()}/${FIGURES}`, { recursive: true });
          await fs.writeFile(file, themed);
        }
        this.figures.set(hash, "ready");
        localStorage.setItem("figures.used", JSON.stringify({ ...usedFigures(), [hash]: Date.now() }));
      } catch {
        this.figures.set(hash, "failed");
      } finally {
        cx.notify();
      }
    });
    return null;
  }

  async close() {
    this.input.release();
  }

  // Picks belong to the question they were made for, so they go when that question stops waiting.
  syncAnswer(thread: Thread | null) {
    const waiting = thread?.status === "waiting" ? thread.id : null;
    if (waiting === this.answerFor) return;
    this.answerFor = waiting;
    this.chosen = new Set();
    this.pending = null;
  }

  pressOption(thread: Thread, option: string, cx: Context) {
    if (this.sending) return;
    const { pending, send } = pressOption(this.pending, thread, option, this.board?.rev ?? 0);
    this.pending = pending;
    if (send) this.send({ thread: thread.id, card: null }, send, cx);
    else cx.notify();
  }

  confirmPending(cx: Context) {
    const pending = this.pending;
    if (!pending || this.sending) return;
    this.send({ thread: pending.thread, card: null }, pending.option, cx, () => { this.pending = null; });
  }

  toggleOption(option: string, cx: Context) {
    if (this.sending) return;
    const next = new Set(this.chosen);
    if (!next.delete(option)) next.add(option);
    this.chosen = next;
    cx.notify();
  }

  refresh(cx: Context, tick = false) {
    if (checking()) return;
    const source = pickSource({ props: props(), spaces: spaces(), panes: panes(), terminals: terminals() as unknown as { address: string; labels?: Record<string, string> }[], focused: focused() });
    this.source = source;
    const board = boardKey(source);
    if (board !== this.shown) {
      this.shown = board; this.board = null; this.error = null; this.wanted = null; this.lastText = undefined;
      this.picked = null; this.lastShown = null; this.replyTo = null; this.sent = null; this.sendFailure = null;
      const stored = board ? storedReveals()[board] : undefined;
      this.seen = cleanSeenCounts(stored?.cards);
      this.overviewSeen = cleanSeen(stored?.overview);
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
        if (this.sent && this.sent.rev !== next.rev) this.sent = null;
        this.saveSeen(keepSeen(this.seen, next.threads));
      } catch (e) {
        if (board === this.shown) this.error = String(e);
      } finally {
        this.reading = false;
        cx.notify();
      }
    });
  }

  saveSeen(seen: Seen) {
    this.seen = seen;
    if (checking() || !this.shown) return;
    const entry: StoredReveals = { at: Date.now(), cards: seen, overview: this.overviewSeen ?? undefined };
    const all = { ...storedReveals(), [this.shown]: entry };
    const kept = Object.entries(all).sort(([, a], [, b]) => (b?.at ?? 0) - (a?.at ?? 0)).slice(0, KEPT_BOARDS);
    localStorage.setItem("reveals", JSON.stringify(Object.fromEntries(kept)));
  }

  panelHeight() {
    const zoom = (settings().zoom as number) || 1;
    return (this.height ?? DEFAULT_HEIGHT * zoom) / zoom;
  }

  shownThread(): Thread | null {
    return shownThread(this.board, this.picked);
  }

  // The open band marks the overview read, so the closed band flags it again only once it changes.
  seeOverview(overview: Overview) {
    const key = overviewKey(overview);
    if (key === this.overviewSeen) return;
    this.overviewSeen = key;
    this.saveSeen(this.seen);
  }

  canReply() {
    return checking() || Boolean(this.source?.terminal);
  }

  // Typed into the terminal of the session that owns the board, as if the person wrote it there.
  send(target: ReplyTarget, body: string, cx: Context, onSent?: () => void) {
    const text = replyText(target, body);
    const terminal = this.source?.terminal;
    if (!text || !terminal || this.sending || checking()) return;
    const board = this.shown;
    this.sending = true;
    this.sendFailure = null;
    this.sent = null;
    cx.notify();
    cx.spawn(async cx => {
      try {
        const result = await hc(["send", terminal, text]);
        if (board !== this.shown) return;
        if (result.code !== 0) { this.sendFailure = sendError(result.stderr); return; }
        onSent?.();
        this.sendFailure = null;
        this.sent = { thread: target.thread, body: replyBody(body), rev: this.board?.rev ?? 0 };
      } catch {
        if (board === this.shown) this.sendFailure = sendError(null);
      } finally {
        this.sending = false;
        cx.notify();
      }
    });
  }

  composed(thread: Thread, typed: string) {
    const re = this.replyTo?.thread === thread.id ? this.replyTo : null;
    return composeReply(thread, re?.card ?? null, this.chosen, typed);
  }

  submitDraft(cx: Context) {
    const thread = this.shownThread();
    const reply = thread ? this.composed(thread, this.input.value()) : null;
    if (!reply) return;
    this.send(reply.target, reply.body, cx, () => {
      this.input.set_value("");
      this.draft = "";
      this.replyTo = null;
      if (reply.target.card === null) this.chosen = new Set();
    });
  }

  pick(thread: Thread, cx: Context) {
    this.picked = pickThread(this.board, thread);
    cx.notify();
  }

  threadRow(th: Thread, selected: boolean, t: Colors) {
    const count = selected ? 0 : unseen(this.seen[th.id], th.cards.length);
    const outcome = th.outcome && (th.status === "done" || th.status === "waiting" || th.status === "dropped") ? th.outcome : null;
    const ink = th.status === "done" ? t.muted : th.status === "dropped" ? t.dim : t.foreground;
    const answered = th.id === this.answered;
    return v_flex().id(`thread-${th.id}`).px(8).py(3).rounded(7).flex_none().cursor_pointer()
      .when(selected, el => el.bg(t.selected)).hover(s => s.bg(t.hover))
      .on_click((_e, cx) => this.pick(th, cx))
      .child(h_flex().h(22).gap(7).items_center()
        .child((answered ? spinner(t) : statusMark(th.status, t)).id(`thread-mark-${th.id}`)
          .tooltip(answered ? "Answered · waiting for Claude" : MARK_NAMES[th.status]))
        .child(div().id(`thread-title-${th.id}`).flex_1().min_w(0).truncate().text_color(ink).tooltip(th.title)
          .when(th.status === "dropped", el => el.line_through()).child(th.title))
        .when(count > 0, el => el.child(div().id(`thread-unread-${th.id}`).flex_none().text_size(11.5).text_color(t.accent).tooltip(`${count} unread`).child(String(count)))))
      // Wraps to at most two lines, so a long outcome doesn't stretch the list. No style cuts text by lines,
      // so the height is capped instead; the whole outcome is in the tooltip and the head.
      .when(Boolean(outcome), el => el.child(div().id(`thread-outcome-${th.id}`).ml(21).mb(2).max_h(32).overflow_hidden()
        .text_size(11.5).line_height("16px").text_color(t.muted).tooltip(outcome).child(outcome)));
  }

  card(c: Card, index: number, last: boolean, thread: Thread, t: Colors, width: number, figure: Figure) {
    const color = roleColor(c.role, t);
    return v_flex().gap(6).flex_none()
      .when(last, el => el.p(12).rounded(8).border_1().border_color(t.border).bg(t.raised))
      .when(!last, el => el.px(2).pb(10).border_b_1().border_color(t.border))
      .child(h_flex().gap(8).items_start()
        .child(chip(ROLE_NAMES[c.role], color).mt(1))
        .child(div().flex_1().min_w(0).text_size(14).font_semibold().child(c.title))
        .when(this.canReply() && c.id !== null, el => el.child(div().id(`reply-${thread.id}-${index}`).h(18).px(5).mt(1).flex_none().flex().items_center()
          .rounded(5).text_size(11).text_color(this.replyTo?.card === c.id ? t.accent : t.dim).cursor_pointer()
          .hover(s => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => {
            this.replyTo = { thread: thread.id, card: c.id, title: c.title };
            this.input.focus();
            cx.notify();
          })
          .child("Reply"))))
      .when(Boolean(c.note), el => el.child(rich(c.note, `note-${thread.id}-${index}`).text_size(12.5).text_color(t.muted)))
      // The open card's padding and border take 26 px from the body's width.
      .when(Boolean(c.visual), el => el.child(visual(c.visual, { t, width, room: width - 28 - 26, font: settings().font_family as string, key: `${thread.id}-${index}`, figure })));
  }

  // What a waiting topic asks, in a frame of its status color: the options to answer with, or the
  // answer already sent, before Claude has written to the board.
  ask(thread: Thread, t: Colors) {
    if (thread.id === this.answered) {
      return v_flex().id(`ask-${thread.id}`).mt(6).p(10).gap(3).flex_none().rounded(8).border_1().border_color(t.working).bg(t.raised)
        .when(Boolean(thread.outcome), el => el.child(div().text_size(13).child(thread.outcome)))
        .child(div().text_size(12.5).text_color(t.muted).child(`You: ${this.sent.body}`));
    }
    const choices = thread.options.length > 0 && this.canReply();
    if (!thread.outcome && !choices) return null;
    const pending = this.pending?.thread === thread.id ? this.pending : null;
    // The frame takes the color of what the question waits for: a picked option to confirm turns it to the warning color.
    const color = pending ? t.ansi3 : t.blocked;
    return v_flex().id(`ask-${thread.id}`).mt(6).p(10).gap(3).flex_none().rounded(8).border_1().border_color(color).bg(t.raised)
      .when(Boolean(thread.outcome), el => el.child(div().text_size(13).child(thread.outcome)))
      .when(choices, el => el.child(h_flex().flex_wrap().gap(6).pt(4)
        .children(thread.options.map((option, i) => {
          const twoStep = !thread.multiple && thread.confirm.includes(option);
          const recommended = option === thread.recommended;
          const on = thread.multiple ? this.chosen.has(option) : this.pending?.thread === thread.id && this.pending.option === option;
          // A multiple-choice option shows its pick in the checkbox instead.
          const label = `${on && !thread.multiple ? "✓ " : ""}${option}`;
          // A checkbox, empty or holding a "✓", so a pick doesn't rely on color.
          const box = div().size(14).flex_none().flex().items_center().justify_center().rounded(3).border_1()
            .when(on, b => b.border_color(t.accent).bg(t.accent).text_color(t.accent_foreground).text_size(10.5).font_semibold().child("✓"))
            .when(!on, b => b.border_color(t.muted));
          // The mark carries a "!" so the two-step options don't stand out by color alone.
          const mark = div().size(15).flex_none().flex().items_center().justify_center().rounded_full()
            .bg(withAlpha(t.ansi3, "33")).text_color(t.ansi3).text_size(11).font_semibold().child("!");
          // A two-step option takes the warning color and a dashed frame, so the whole button reads differently.
          const fill = twoStep ? withAlpha(t.ansi3, on ? "33" : "14") : on ? t.selected : t.background;
          const hover = twoStep ? withAlpha(t.ansi3, on ? "33" : "26") : t.hover;
          return h_flex().id(`option-${thread.id}-${i}`).max_w_full().gap(6).items_center().px(10).py(4).rounded(7).border_1().text_size(12.5)
            .when(twoStep, b => b.border_dashed().tooltip("Asks before sending").child(mark))
            .when(thread.multiple, b => b.child(box))
            // The suggested option has an accent frame and a tag, so it doesn't stand out by color alone. A
            // two-step option keeps its warning frame and gets the tag only.
            .when(recommended, b => b.child(chip("Recommended", t.accent)))
            .border_color(twoStep ? t.ansi3 : recommended ? t.accent : t.input).bg(fill)
            .when(on, b => b.font_medium())
            .when(this.sending, b => b.opacity(0.5))
            .when(!this.sending, b => b.cursor_pointer().hover(s => s.bg(hover)))
            .on_click((_e, cx) => thread.multiple ? this.toggleOption(option, cx) : this.pressOption(thread, option, cx))
            // A long option wraps inside the button instead of running past the box.
            .child(div().min_w(0).child(label));
        }))))
      // The row is there before a pick too, so picking an option doesn't make the head taller.
      .when(choices && !thread.multiple && thread.confirm.length > 0, el => el.child(div().pt(4).child(this.confirmRow(thread, t, pending))));
  }

  // The picked topic above its cards: its status, its title, and what it asks or how it ended.
  // cap: the most height the head takes; a long question and its options scroll inside it, so the cards
  // and the reply field below keep their room.
  head(thread: Thread, t: Colors, cap: number | null = null) {
    const [label, color] = thread.id === this.answered ? ["Answered · waiting for Claude", t.working] : ({
      active: ["Now", t.working], open: ["Open", t.dim], waiting: ["Needs you", t.blocked], done: ["Resolved", t.done], dropped: ["Dropped", t.dim],
    } as Record<Status, [string, Color]>)[thread.status];
    const ended = (thread.status === "done" || thread.status === "dropped") && Boolean(thread.outcome);
    const ask = thread.status === "waiting" ? this.ask(thread, t) : null;
    const body = v_flex().id(`head-body-${thread.id}`).px(14).pt(10).pb(12).gap(2)
      .when(cap !== null, el => el.max_h(cap).overflow_y_scrollbar())
      .child(div().text_size(10.5).font_semibold().text_color(color).child(label))
      .child(div().text_size(15.5).font_semibold().child(thread.title))
      .when(Boolean(ask), el => el.child(ask))
      .when(ended, el => el.child(div().pt(2).text_size(13).text_color(t.muted).child(thread.outcome)));
    // The cap goes on an inner element: a scrolling element sized by a parent of fixed height fills it, while
    // one inside a parent of content height is only as tall as its content.
    return v_flex().id(`head-${thread.id}`).flex_none().border_b_1().border_color(t.border).child(body);
  }

  sendStatus(t: Colors) {
    if (this.sendFailure) return div().id("focus-send-error").truncate().text_size(11.5).text_color(t.ansi1).tooltip(this.sendFailure).child(this.sendFailure);
    // An answered question says so in its head.
    return this.sent && this.sent.thread !== this.answered ? div().text_size(11.5).text_color(t.dim).child("Sent · waiting for Claude") : null;
  }

  // Send and Cancel for the option picked; before a pick, which options take a second press.
  confirmRow(thread: Thread, t: Colors, pending: PendingChoice | null) {
    if (!pending) {
      return h_flex().id(`confirm-hint-${thread.id}`).h(CONFIRM_ROW).flex_none().items_center().text_size(11.5).text_color(t.dim)
        .child("Options marked ! ask before sending");
    }
    return h_flex().h(CONFIRM_ROW).flex_none().gap(8).items_center()
      .child(div().id(`confirm-send-${thread.id}`).h(CONFIRM_ROW).px(12).flex().items_center().min_w(0).rounded(8).bg(t.solid).text_color(t.solid_foreground)
        .text_size(12.5).font_medium().truncate()
        .when(this.sending, b => b.opacity(0.5))
        .when(!this.sending, b => b.cursor_pointer().hover(s => s.opacity(0.88)))
        .on_click((_e, cx) => this.confirmPending(cx))
        .child(this.sending ? "Sending…" : `Send「${pending.option}」`))
      .child(div().id(`confirm-cancel-${thread.id}`).h(CONFIRM_ROW).px(8).flex().flex_none().items_center().rounded(8).text_size(12.5).text_color(t.muted)
        .cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => { this.pending = null; cx.notify(); })
        .child("Cancel"));
  }

  composer(thread: Thread, t: Colors) {
    const re = this.replyTo;
    const ready = !this.sending && this.composed(thread, this.draft) !== null;
    const status = this.sendStatus(t);
    return v_flex().flex_none().px(10).pt(8).pb(10).gap(6).border_t(1).border_color(t.border)
      .when(Boolean(status), el => el.child(status))
      .when(Boolean(re), el => el.child(h_flex().h(20).gap(6).items_center().text_size(11.5).text_color(t.muted)
        .child(div().id("focus-reply-to").flex_1().min_w(0).truncate().tooltip(re.title).child(`Re: #${re.card} ${re.title}`))
        .child(div().id("focus-reply-clear").flex_none().px(4).rounded(4).text_color(t.dim).cursor_pointer()
          .hover(s => s.bg(t.hover).text_color(t.foreground)).tooltip("Reply to the question instead")
          .on_click((_e, cx) => { this.replyTo = null; cx.notify(); }).child("×"))))
      .child(h_flex().gap(6).items_center()
        // The input draws only its text, so the frame around it is what shows where to type.
        .child(h_flex().id("focus-input").flex_1().min_w(0).h(34).px(10).items_center().rounded(8).border_1()
          .border_color(this.inputFocused ? t.accent : t.input).bg(t.raised).cursor_text()
          .on_click(() => this.input.focus())
          .child(Input.new(this.input).flex_1().min_w(0).h_full().text_size(12.5).text_color(t.foreground)))
        .child(h_flex().id("focus-send").h(34).px(12).flex_none().items_center().rounded(8)
          .bg(ready ? t.solid : t.raised).text_color(ready ? t.solid_foreground : t.dim).text_size(12.5).font_medium()
          .when(ready, el => el.cursor_pointer().hover(s => s.opacity(0.88)))
          .on_click((_e, cx) => this.submitDraft(cx))
          .child(this.sending ? "Sending…" : "Send")));
  }

  toggleOverview(kind: Layout["kind"], cx: Context) {
    const open = !overviewOpen(this.overviewSaved[kind], kind);
    this.overviewSaved = { ...this.overviewSaved, [kind]: String(open) };
    if (!checking()) localStorage.setItem(`overview.open.${kind}`, String(open));
    cx.notify();
  }

  // The overview of the whole conversation across the panel, above the topics. Open, it shows the text and
  // the visuals, scrolling inside a height of its own so the topics below keep their room; closed, one row.
  // live: false builds it for a check only, where clicks and drags do nothing.
  band(o: Overview, t: Colors, width: number, height: number, kind: Layout["kind"], open: boolean, figure: Figure, live: boolean) {
    const updated = !open && overviewUpdated(o, this.overviewSeen);
    const chevron = svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(13).flex_none().text_color(t.dim);
    const row = h_flex().id(`overview-toggle-${kind}`).h(BAND_ROW).px(14).gap(8).flex_none().items_center().cursor_pointer().hover(s => s.bg(t.hover))
      .when(live, el => el.on_click((_e, cx) => this.toggleOverview(kind, cx)))
      .child(div().flex_none().text_size(10.5).font_semibold().text_color(t.dim).child("Overview"))
      // Beside the label, apart from the topics' marks at the start of their rows.
      .when(updated, el => el.child(div().id(`overview-updated-${kind}`).size(14).flex_none().flex().items_center().justify_center().tooltip("Updated")
        .child(div().size(6).rounded_full().bg(t.accent))))
      .when(!open, el => el.child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.muted).child(o.text.replace(/\s*\n\s*/g, " "))))
      .when(open, el => el.child(div().flex_1()))
      .child(chevron);
    const band = v_flex().id(`focus-overview-${kind}`).flex_none().child(row);
    if (!open) return band.border_b_1().border_color(t.border);
    const cap = bandCap(this.bandSaved[kind], height);
    const font = settings().font_family as string;
    const inner = Math.max(0, width - 28);
    const visuals = overviewRows(o.visuals, kind).map((row, r) => {
      const cell = overviewCell(inner, row.length, kind);
      return h_flex().items_start().gap(OVERVIEW_GAP).children(row.map((v, i) => div().flex_1().min_w(0)
        .child(visual(v, { t, width: cell, room: cell, font, key: `overview:${r}-${i}`, figure }))));
    });
    return band
      .when(live, el => this.bandDragging(el, kind, height))
      .child(v_flex().id(`overview-body-${kind}`).max_h(Math.max(0, cap - BAND_ROW - HANDLE_WIDTH)).overflow_y_scrollbar()
        .px(14).pb(12).gap(10)
        .child(rich(o.text, "overview-text").text_size(14).text_color(t.foreground))
        .when(visuals.length > 0, el => el.child(v_flex().gap(OVERVIEW_GAP).children(visuals))))
      .child(this.bandGrip(kind, t, live));
  }

  // The drag follows the pointer anywhere in the window until the button is let go, like the sidebar's.
  // The band's drawn height is where a drag starts, so the first move already changes it even when the
  // content is shorter than the cap.
  bandDragging(el: ReturnType<typeof v_flex>, kind: Layout["kind"], height: number) {
    return el
      .on_size_change((size, cx) => {
        if (size.height === this.bandDrawn) return;
        this.bandDrawn = size.height;
        cx.notify();
      })
      .on_window_mouse_move((e, cx) => {
        const drag = this.bandDrag;
        if (!drag || drag.kind !== kind) return;
        // Released outside the window: the drag is cancelled.
        if (e.pressed_button !== "left") {
          this.bandSaved = { ...this.bandSaved, [kind]: drag.before };
          this.bandDrag = null;
        } else {
          this.bandSaved = { ...this.bandSaved, [kind]: bandCap(draggedHeight(drag.start, drag.fromY, e.position.y, (settings().zoom as number) || 1), height) };
        }
        cx.notify();
      })
      .on_window_mouse_up("left", (_e, cx) => {
        if (this.bandDrag?.kind !== kind) return;
        this.bandDrag = null;
        const saved = this.bandSaved[kind];
        if (saved !== null && !checking()) localStorage.setItem(`overview.height.${kind}`, String(saved));
        cx.notify();
      });
  }

  bandGrip(kind: Layout["kind"], t: Colors, live: boolean) {
    const lit = this.bandDrag?.kind === kind || (live && this.bandHover);
    return v_flex().id(`overview-handle-${kind}`).h(HANDLE_WIDTH).flex_none().justify_center().items_stretch().cursor_row_resize()
      .tooltip("Drag to resize · double-click to reset")
      .when(live, el => el
        .on_hover((over, cx) => { this.bandHover = over; cx.notify(); })
        .on_mouse_down("left", (e, cx) => {
          cx.stop_propagation();
          if (e.click_count >= 2) {
            this.bandDrag = null;
            this.bandSaved = { ...this.bandSaved, [kind]: null };
            if (!checking()) localStorage.removeItem(`overview.height.${kind}`);
          } else {
            const zoom = (settings().zoom as number) || 1;
            const start = this.bandDrawn !== null ? this.bandDrawn / zoom : bandCap(this.bandSaved[kind], (this.height ?? DEFAULT_HEIGHT * zoom) / zoom);
            this.bandDrag = { kind, fromY: e.position.y, start, before: this.bandSaved[kind] };
          }
          cx.notify();
        }))
      .child(div().h(1).bg(lit ? t.accent : t.border));
  }

  // The scrolling area: the topic's cards. live: the layout on screen, which owns the scroll handle; the
  // others are built only by a check.
  cardsArea(thread: Thread, t: Colors, width: number, figure: Figure, live: boolean) {
    const count = thread.cards.length;
    if (live) {
      const target = scrollTarget(this.lastShown, thread.id, count);
      if (target !== null) this.scroll.scroll_to_item(target);
      this.lastShown = { thread: thread.id, count };
    }
    return v_flex().id("focus-cards").flex_1().min_h(0).overflow_y_scrollbar().when(live, el => el.track_scroll(this.scroll)).px(14).py(12).gap(10)
      .children(thread.cards.map((c, i) => this.card(c, i, i === count - 1, thread, t, width, figure)))
      .when(count === 0, el => el.child(div().text_size(12.5).text_color(t.dim).child("No cards yet")));
  }

  // What is picked from the list. live: false builds it without the input state, which can be shown
  // only once, for a check to try the other arrangements.
  content(thread: Thread | null, t: Colors, width: number, figure: Figure, live: boolean) {
    const column = v_flex().flex_1().min_w(0).min_h(0);
    if (!thread) return column.child(div().p(14).text_size(12.5).text_color(t.dim).child("Nothing in focus"));
    const composer = live && this.canReply() ? this.composer(thread, t) : null;
    // The topic stays above the scrolling area, and the reply field below it.
    return column
      .child(this.head(thread, t, headCap(this.panelHeight())))
      .child(this.cardsArea(thread, t, width, figure, live))
      .when(Boolean(composer), el => el.child(composer));
  }

  // The topics under the overview band, arranged for the width.
  arrangement(board: Board, shown: Thread | null, t: Colors, width: number, figure: Figure, live: boolean) {
    const layout = layoutFor(width, this.sidebarSaved);
    const column = this.content(shown, t, layout.kind === "side" ? layout.body : width, figure, live);
    const listed = board.threads.length > 0;
    if (layout.kind === "side") {
      const lit = Boolean(this.drag) || this.handleHover;
      return h_flex().flex_1().min_h(0).items_stretch()
        // Once a drag starts it follows the pointer anywhere in the window, until the button is let go.
        .when(live, el => el
          .on_window_mouse_move((e, cx) => {
            const drag = this.drag;
            if (!drag) return;
            // Released outside the window: the drag is cancelled.
            if (e.pressed_button !== "left") {
              this.sidebarSaved = drag.before;
              this.drag = null;
            } else {
              this.sidebarSaved = sidebarWidth(draggedWidth(drag.start, drag.fromX, e.position.x, (settings().zoom as number) || 1), width);
            }
            cx.notify();
          })
          .on_window_mouse_up("left", (_e, cx) => {
            if (!this.drag) return;
            this.drag = null;
            if (this.sidebarSaved !== null && !checking()) localStorage.setItem("sidebar.width", String(this.sidebarSaved));
            cx.notify();
          }))
        // The sidebar scrolls as a whole, so the resolved topics need no scrolling area of their own.
        .child(v_flex().id("focus-sidebar").w(layout.sidebar).flex_none().min_h(0).overflow_y_scrollbar()
          .when(listed, el => el.child(this.threads(board, shown, t, false, false))))
        .child(h_flex().id("sidebar-handle").w(HANDLE_WIDTH).flex_none().justify_center().items_stretch().cursor_col_resize()
          .tooltip("Drag to resize · double-click to reset")
          .on_hover((over, cx) => { this.handleHover = over; cx.notify(); })
          .on_mouse_down("left", (e, cx) => {
            cx.stop_propagation();
            if (e.click_count >= 2) {
              this.drag = null;
              this.sidebarSaved = null;
              if (!checking()) localStorage.removeItem("sidebar.width");
            } else {
              this.drag = { fromX: e.position.x, start: layout.sidebar, before: this.sidebarSaved };
            }
            cx.notify();
          })
          .child(div().w(1).bg(lit ? t.accent : t.border)))
        .child(column);
    }
    return v_flex().flex_1().min_h(0)
      .when(listed, el => el.child(this.threads(board, shown, t, true, true)))
      .child(column);
  }

  // divided: a line under the list, where nothing else separates it from what follows.
  // capped: the unresolved and the resolved topics each scroll on their own, when nothing around the list scrolls.
  threads(board: Board, shown: Thread | null, t: Colors, divided: boolean, capped: boolean) {
    const done = resolved(board);
    const selected = shown?.id ?? null;
    return v_flex().px(6).py(6).gap(1).flex_none().when(divided, el => el.border_b_1().border_color(t.border))
      .child(v_flex().id("unresolved-list").gap(1)
        .when(capped, el => el.max_h(listCap(this.panelHeight())).overflow_y_scrollbar())
        .children(unresolved(board).map(th => this.threadRow(th, th.id === selected, t))))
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
      .when(done.length > 0 && this.resolvedOpen, el => el.child(v_flex().id("resolved-list").gap(1)
        .when(capped, el => el.max_h(168).overflow_y_scrollbar())
        .children(done.map(th => this.threadRow(th, th.id === selected, t)))));
  }

  render(cx: Context) {
    this.refresh(cx);
    const t = theme() as Colors;
    const bare = props()?.bare === true;
    const zoom = (settings().zoom as number) || 1;
    const width = (this.width ?? DEFAULT_WIDTH * zoom) / zoom;
    const height = this.panelHeight();
    const board = this.board;
    this.picked = livePick(this.picked, board);
    const thread = shownThread(board, this.picked);
    if (this.replyTo && this.replyTo.thread !== thread?.id) this.replyTo = null;
    this.syncAnswer(thread);
    // The topic on screen has every card seen.
    if (thread && this.seen[thread.id] !== thread.cards.length) this.saveSeen({ ...this.seen, [thread.id]: thread.cards.length });
    const kind = layoutFor(width, this.sidebarSaved).kind;
    const bandOpen = overviewOpen(this.overviewSaved[kind], kind);
    if (board?.overview && bandOpen) this.seeOverview(board.overview);
    const { done, total } = board ? progress(board) : { done: 0, total: 0 };
    this.answered = answeredThread(this.sent, board);
    this.pending = livePending(this.pending, board);
    const figure: Figure = source => this.figure(source, t, cx);
    const status = checking() ? "working" : agentStatus(this.source, agents(), spaces());
    return v_flex().id("focus-root").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .on_size_change((size, cx) => {
        if (size.width === this.width && size.height === this.height) return;
        this.width = size.width;
        this.height = size.height;
        cx.notify();
      })
      .when(!bare, el => el.rounded(10).bg(t.background).border_1().border_color(t.border))
      .child(h_flex().h(bare ? 32 : 42).flex_none().px(14).gap(8).items_center()
        .when(bare, el => el.text_size(12.5))
        .when(!bare || Boolean(board), el => el.border_b(1).border_color(t.border))
        .child((bare ? div().font_medium() : div().font_semibold()).child("Focus"))
        .child(div().id("focus-topic").flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).when(Boolean(board?.title), el => el.tooltip(board.title)).child(board?.title ?? ""))
        .when(status === "working", el => el.child(h_flex().flex_none().gap(4).items_center().text_size(11.5).text_color(t.working)
          .child(div().text_size(13).frames(SPINNER, 80)).child("Working")))
        .when(status === "blocked", el => el.child(h_flex().flex_none().gap(5).items_center().text_size(11.5).text_color(t.blocked)
          .child(div().size(6).rounded_full().bg(t.blocked)).child("Blocked in terminal")))
        .when(total > 0, el => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(`${done} of ${total} resolved`))))
      .when(Boolean(this.error), el => el.child(div().id("focus-error").flex_none().px(14).py(4).truncate().text_size(11.5).text_color(t.ansi1)
        .tooltip(this.error).child(this.error)))
      .when(Boolean(board), el => el
        .when(Boolean(board.overview), el => el.child(this.band(board.overview, t, width, height, kind, bandOpen, figure, true)))
        // A board of only an overview shows the band alone.
        .when(board.threads.length > 0 || !board.overview, el => el.child(this.arrangement(board, thread, t, width, figure, true)))
        // A check renders once at the default width, showing one topic: the side-by-side arrangement, the
        // overview band open and closed in both, and the other topics' heads are added so that it builds them too.
        .when(checking(), el => el
          .child(div().id("check-side").child(this.arrangement(board, thread, t, 1000, figure, false)))
          .when(Boolean(board.overview), el => el.child(div().id("check-bands")
            .children((["side", "stacked"] as const).flatMap(k => [true, false].map(open => div().id(`check-band-${k}-${open}`)
              .child(this.band(board.overview, t, k === "side" ? 1000 : width, height, k, open, figure, false)))))))
          .children(board.threads.filter(th => th.id !== thread?.id).map(th => div().id(`check-head-${th.id}`).child(this.head(th, t))))
          // The picked option's thread shows Send and Cancel, so its row before a pick is added.
          .children(board.threads.filter(th => th.id === this.pending?.thread).map(th => div().id(`check-confirm-${th.id}`).child(this.confirmRow(th, t, null))))))
      .when(!board && !this.shown, el => el.child(v_flex().p(14).gap(4).text_size(12.5)
        .child(div().text_color(t.muted).child("The questions this conversation is working through show here, one card at a time."))
        .child(div().text_color(t.dim).child("Ask Claude to run /focus-board in this space to start a board."))))
      .when(!board && Boolean(this.shown) && !this.error, el => el.child(div().p(14).text_size(12).text_color(t.dim).child("Loading board…")));
  }
}
