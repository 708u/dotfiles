// The questions a Claude Code session is working through, as threads of cards it writes to a board file.
import { View, div, svg } from "gpui-kit";
import type { AsyncContext, Color, Context } from "gpui-kit";
import type { Props } from "gpui-shell";
import { v_flex, h_flex, ScrollHandle, InputState, Input } from "gpui-base";
import { spaces, panes, terminals, focused, agents, readTextFile, hc, theme, settings, window, props, checking, appHome, openOverlay, closeOverlay, shared, setShared } from "herdr";
import * as fs from "fs/promises";
import { parseBoard, unresolved, resolved, current, progress } from "./state.js";
import type { Board, Card, Overview, Role, Status, Thread } from "./state.js";
import { sync, syncAll, next, unread, cleanReveals } from "./reveal.js";
import type { Reveals } from "./reveal.js";
import { pickSource, sourceKey, boardKey, agentStatus } from "./source.js";
import type { Source } from "./source.js";
import { SAMPLE, SAMPLE_SHOWN, SAMPLE_ANSWERED, SAMPLE_CONFIRM } from "./sample.js";
import { livePending, pressOption } from "./choice.js";
import type { PendingChoice } from "./choice.js";
import { answeredThread, combineAnswer, latestSent, replyBody, replyText, sendError, sentFromShared } from "./reply.js";
import { answerHeight, answerProps, placeAnswer } from "./popup.js";
import type { AnswerProps } from "./popup.js";
import type { ReplyTarget, SentReply } from "./reply.js";
import { chip, visual } from "./visuals.js";
import type { Figure } from "./visuals.js";
import { staleFigures, svgHash, themeSvg } from "./svg.js";
import { mix, withAlpha } from "./color.js";
import type { Colors } from "./visuals.js";

const DEFAULT_WIDTH = 368;
const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const KEPT_BOARDS = 40;
// What the answer popup sent, for the panel to show the question as answered.
const SHARED_SENT = "focus-board.sent";
// How much of a question's status color its card takes on, over the raised surface.
const BANNER_TINT = 0.16;
// image() reads files under the app's home, so figures are written there.
const FIGURES = "data/focus-board";
const KEPT_FIGURES = 60;

const ROLE_NAMES: Record<Role, string> = { fact: "Fact", idea: "Idea", decision: "Decision", question: "Question", risk: "Risk" };
const roleColor = (role: Role, t: Colors) => ({ fact: t.muted, idea: t.accent, decision: t.done, question: t.blocked, risk: t.ansi1 })[role];

interface StoredReveals { at: number; threads: Reveals }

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
  declare source: Source | null;
  declare input: InputState;
  declare inputFocused: boolean;
  declare draft: string;
  declare replyTo: { thread: string; card: number; title: string } | null;
  declare sending: boolean;
  declare sent: SentReply | null;
  declare answered: string | null;
  declare sendFailure: string | null;
  declare answers: { options: InputState; alone: InputState };
  declare answerFocused: boolean;
  declare answerDraft: string;
  declare answerFor: string | null;
  declare chosen: Set<string>;
  declare pending: PendingChoice | null;
  declare popup: AnswerProps | null;
  declare popupMode: boolean;
  // Window px, from the last press: the panel's left edge, and the pressed row's bottom and pointer.
  declare panelLeft: number | null;
  declare pressAt: { bottom: number | null; y: number } | null;
  declare handle: ReturnType<AsyncContext["focus_handle"]>;
  declare figures: Map<string, "writing" | "ready" | "failed">;

  init(_props: Props | undefined, cx: AsyncContext) {
    this.board = null; this.shown = null; this.wanted = null; this.lastText = undefined;
    this.reading = false; this.error = null; this.reveals = {}; this.picked = null; this.lastShown = null; this.width = null;
    this.scroll = ScrollHandle.new();
    this.resolvedOpen = localStorage.getItem("resolved.open") === "true";
    this.source = null; this.inputFocused = false; this.draft = ""; this.replyTo = null;
    this.sending = false; this.sent = null; this.sendFailure = null; this.answered = null;
    this.input = InputState.new({ placeholder: "Reply about this question…" });
    this.input.on("change", (_e, cx) => { this.draft = this.input.value(); this.sendFailure = null; cx.notify(); });
    this.input.on("submit", (_e, cx) => this.submitDraft(cx));
    this.input.on("focus", (_e, cx) => { this.inputFocused = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.inputFocused = false; cx.notify(); });
    // A placeholder is fixed when the state is made, so each wording gets its own state.
    this.answerFocused = false; this.answerDraft = ""; this.answerFor = null; this.chosen = new Set(); this.pending = null;
    this.figures = new Map();
    this.answers = { options: this.answerState("Or type your answer…"), alone: this.answerState("Type your answer…") };
    this.handle = cx.focus_handle();
    this.panelLeft = null; this.pressAt = null;
    // An answer popup holds one question from its props and reads no board file.
    this.popupMode = props()?.answer !== undefined;
    this.popup = this.popupMode ? answerProps(props().answer) : null;
    if (this.popupMode) {
      const p = this.popup;
      if (!p) return;
      this.shown = p.board; this.picked = p.thread.id; this.answerFor = p.thread.id;
      this.board = { title: "", rev: p.rev, overview: null, threads: [p.thread] };
      this.source = { machine: null, path: "", rev: String(p.rev), terminal: p.terminal };
      // Typing can start at once; Esc still closes the popup through the frame's key handler.
      if (!checking()) {
        const input = this.answerInput(p.thread);
        input.focus();
        cx.timer.after(300, () => input.focus());
      }
      return;
    }
    if (checking()) {
      // Every card but the last open, so a check builds each visual and the Next button.
      this.board = SAMPLE;
      this.reveals = Object.fromEntries(SAMPLE.threads.map(th => [th.id, { revealed: Math.max(0, th.cards.length - 1), known: th.cards.length }]));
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

  answerState(placeholder: string) {
    const state = InputState.new({ placeholder });
    state.on("change", (_e, cx) => { this.answerDraft = state.value(); this.sendFailure = null; cx.notify(); });
    state.on("submit", (_e, cx) => this.submitAnswer(cx));
    state.on("focus", (_e, cx) => { this.answerFocused = true; cx.notify(); });
    state.on("blur", (_e, cx) => { this.answerFocused = false; cx.notify(); });
    return state;
  }

  async close() {
    this.input.release();
    this.answers.options.release();
    this.answers.alone.release();
  }

  answerInput(thread: Thread) {
    return thread.options.length ? this.answers.options : this.answers.alone;
  }

  // An answer belongs to the question it was typed for, so it goes when that question stops waiting.
  syncAnswer(thread: Thread | null) {
    const waiting = thread?.status === "waiting" ? thread.id : null;
    if (waiting === this.answerFor) return;
    this.answerFor = waiting;
    this.chosen = new Set();
    this.pending = null;
    if (!this.answerDraft) return;
    this.answers.options.set_value("");
    this.answers.alone.set_value("");
    this.answerDraft = "";
  }

  submitAnswer(cx: Context) {
    const thread = this.shownThread();
    if (thread?.status !== "waiting") return;
    const state = this.answerInput(thread);
    const body = thread.multiple ? combineAnswer(thread.options, this.chosen, state.value()) : state.value();
    if (body === null) return;
    this.send({ thread: thread.id, card: null }, body, cx, () => {
      state.set_value("");
      this.answerDraft = "";
      this.chosen = new Set();
    });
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
        if (this.sent && this.sent.rev !== next.rev) this.sent = null;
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

  shownThread(): Thread | null {
    const board = this.board;
    if (!board) return null;
    return board.threads.find(th => th.id === this.picked) ?? current(board);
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
        this.sent = { thread: target.thread, body: replyBody(body), rev: this.board?.rev ?? 0, at: Date.now() };
        if (this.popupMode) {
          setShared(SHARED_SENT, { board: this.shown, ...this.sent });
          closeOverlay(props().overlay);
        }
      } catch {
        if (board === this.shown) this.sendFailure = sendError(null);
      } finally {
        this.sending = false;
        cx.notify();
      }
    });
  }

  submitDraft(cx: Context) {
    const thread = this.shownThread();
    if (!thread) return;
    const re = this.replyTo?.thread === thread.id ? this.replyTo : null;
    this.send({ thread: thread.id, card: re?.card ?? null }, this.input.value(), cx, () => {
      this.input.set_value("");
      this.draft = "";
      this.replyTo = null;
    });
  }

  pick(thread: Thread, cx: Context) {
    this.picked = thread.status === "active" || thread.id === current(this.board)?.id ? null : thread.id;
    cx.notify();
  }

  // Pressing the row opens the answer; the chip only says so.
  answerChip(th: Thread, t: Colors) {
    return h_flex().id(`answer-${th.id}`).h(18).px(6).flex_none().items_center().rounded(5)
      .bg(withAlpha(t.blocked, "26")).text_color(t.blocked).text_size(10.5).font_semibold().cursor_pointer()
      .hover(s => s.bg(withAlpha(t.blocked, "40"))).tooltip("Answer here")
      .child("Needs you");
  }

  answerable(th: Thread) {
    return th.status === "waiting" && th.id !== this.answered && this.canReply();
  }

  // A waiting question shows in the body as before, and its answer also opens where the pointer
  // already is, over the panel, so nothing below moves.
  pressRow(th: Thread, cx: Context) {
    this.pick(th, cx);
    if (this.answerable(th)) this.openAnswer(th);
  }

  openAnswer(th: Thread) {
    const terminal = this.source?.terminal;
    if (checking() || !this.board || !this.shown || !terminal) return;
    const zoom = (settings().zoom as number) || 1;
    const { at, width } = placeAnswer(this.width, zoom, this.panelLeft, this.pressAt?.bottom ?? null, this.pressAt?.y ?? null);
    openOverlay({
      mod: "focus-board", kind: "popup", at, frame: "none", width, height: answerHeight(th, width),
      props: { answer: {
        board: this.shown, rev: this.board.rev, terminal,
        thread: { id: th.id, title: th.title, outcome: th.outcome, options: th.options, confirm: th.confirm, multiple: th.multiple },
      } },
    });
  }

  // The question's card, filling the popup that holds it.
  answerFrame(thread: Thread, t: Colors, answerable = true) {
    return this.banner(thread, t, answerable).id(`answer-popup-${thread.id}`).size_full().overflow_y_scrollbar()
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key !== "escape" || !this.popupMode) return;
        closeOverlay(props().overlay);
        cx.stop_propagation();
      });
  }

  popupView() {
    const t = theme() as Colors;
    const thread = this.board?.threads[0];
    this.pending = livePending(this.pending, this.board);
    if (!thread) return div().size_full().p(12).rounded(8).border_1().border_color(t.border).bg(t.raised).text_size(12.5).text_color(t.dim).child("This question can't be answered here");
    return this.answerFrame(thread, t);
  }

  threadRow(th: Thread, shown: Thread, t: Colors) {
    const selected = th.id === shown?.id;
    const count = selected ? 0 : unread(this.reveals[th.id], th.cards.length);
    const outcome = th.outcome && (th.status === "done" || th.status === "waiting" || th.status === "dropped") ? th.outcome : null;
    const ink = th.status === "done" ? t.muted : th.status === "dropped" ? t.dim : t.foreground;
    const answered = th.id === this.answered;
    return v_flex().id(`thread-${th.id}`).px(8).py(3).rounded(7).flex_none().cursor_pointer()
      .when(selected, el => el.bg(t.selected)).hover(s => s.bg(t.hover))
      // A click has no position, so the press records where the row ends.
      .on_mouse_down("left", e => {
        const top = e.local_position ? e.position.y - e.local_position.y : null;
        this.pressAt = { bottom: top !== null && e.bounds ? top + e.bounds.height : null, y: e.position.y };
      })
      .on_click((_e, cx) => this.pressRow(th, cx))
      .child(h_flex().h(22).gap(7).items_center()
        .child(answered ? spinner(t) : statusMark(th.status, t))
        .child(div().id(`thread-title-${th.id}`).flex_1().min_w(0).truncate().text_color(ink).tooltip(th.title)
          .when(th.status === "dropped", el => el.line_through()).child(th.title))
        .when(th.status === "waiting", el => el.child(answered ? chip("Answered", t.working) : this.answerable(th) ? this.answerChip(th, t) : chip("Needs you", t.blocked)))
        .when(count > 0, el => el.child(div().id(`thread-unread-${th.id}`).flex_none().text_size(11.5).text_color(t.accent).tooltip(`${count} unread`).child(String(count)))))
      .when(Boolean(outcome), el => el.child(div().id(`thread-outcome-${th.id}`).pl(21).pb(2).truncate().text_size(11.5).text_color(t.muted)
        .tooltip(outcome).child(`→ ${outcome}`)));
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
      .when(Boolean(c.note), el => el.child(div().text_size(12.5).text_color(t.muted).child(c.note)))
      // The open card's padding and border take 26 px from the body's width.
      .when(Boolean(c.visual), el => el.child(visual(c.visual, { t, width, room: width - 28 - 26, font: settings().font_family as string, key: `${thread.id}-${index}`, figure })));
  }

  // answerable: false leaves out the answer field, whose input state can be shown only once.
  banner(thread: Thread, t: Colors, answerable = true) {
    const look = ({ waiting: ["Needs you", t.blocked], done: ["Resolved", t.done], dropped: ["Dropped", t.dim] } as Partial<Record<Status, [string, Color]>>)[thread.status];
    if (!look || !thread.outcome) return null;
    // Answered here, before Claude has written to the board: no second answer is offered meanwhile.
    if (thread.id === this.answered) {
      return v_flex().p(10).gap(3).flex_none().rounded(8).border_1().border_color(t.working).bg(mix(t.raised, t.working, BANNER_TINT))
        .child(div().text_size(10.5).font_semibold().text_color(t.working).child("Answered · waiting for Claude"))
        .child(div().text_size(13).child(thread.outcome))
        .child(div().pt(2).text_size(12.5).text_color(t.muted).child(`You: ${this.sent.body}`));
    }
    const [label, status] = look;
    // The whole card takes the color of what it waits for: a picked option to confirm turns it to the warning color.
    const color = thread.status === "waiting" && this.pending?.thread === thread.id ? t.ansi3 : status;
    return v_flex().p(10).gap(3).flex_none().rounded(8).border_1().border_color(color).bg(mix(t.raised, color, BANNER_TINT))
      .child(div().text_size(10.5).font_semibold().text_color(color).child(label))
      .child(div().text_size(13).child(thread.outcome))
      .when(thread.status === "waiting" && thread.options.length > 0 && this.canReply(), el => el.child(h_flex().flex_wrap().gap(6).pt(4)
        .children(thread.options.map((option, i) => {
          const twoStep = !thread.multiple && thread.confirm.includes(option);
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
          return h_flex().id(`option-${thread.id}-${i}`).gap(6).items_center().px(10).py(4).rounded(7).border_1().text_size(12.5)
            .when(twoStep, b => b.border_dashed().tooltip("Asks before sending").child(mark))
            .when(thread.multiple, b => b.child(box))
            .border_color(twoStep ? t.ansi3 : t.input).bg(fill)
            .when(on, b => b.font_medium())
            .when(this.sending, b => b.opacity(0.5))
            .when(!this.sending, b => b.cursor_pointer().hover(s => s.bg(hover)))
            .on_click((_e, cx) => thread.multiple ? this.toggleOption(option, cx) : this.pressOption(thread, option, cx))
            .child(label);
        }))))
      .when(this.pending?.thread === thread.id && this.canReply(), el => el.child(h_flex().gap(8).pt(2).items_center()
        .child(div().id(`confirm-send-${thread.id}`).h(28).px(12).flex().items_center().min_w(0).rounded(7).bg(t.solid).text_color(t.solid_foreground)
          .text_size(12.5).font_medium().truncate()
          .when(this.sending, b => b.opacity(0.5))
          .when(!this.sending, b => b.cursor_pointer().hover(s => s.opacity(0.88)))
          .on_click((_e, cx) => this.confirmPending(cx))
          .child(this.sending ? "Sending…" : `Send「${this.pending.option}」`))
        .child(div().id(`confirm-cancel-${thread.id}`).h(28).px(6).flex().flex_none().items_center().rounded(7).text_size(12.5).text_color(t.muted)
          .cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => { this.pending = null; cx.notify(); })
          .child("Cancel"))))
      .when(thread.status === "waiting" && thread.multiple && this.canReply(), el => el.child(div().text_size(11.5).text_color(t.muted).child("Select any, then Send")))
      .when(thread.status === "waiting" && this.canReply() && answerable, el => el.child(this.answer(thread, t)));
  }

  // Shown where each reply was sent from: at the bottom composer and under a waiting question's answer.
  sendStatus(where: string, t: Colors) {
    if (this.sendFailure) return div().id(`${where}-send-error`).truncate().text_size(11.5).text_color(t.ansi1).tooltip(this.sendFailure).child(this.sendFailure);
    // An answered question says so in its own banner.
    return this.sent && this.sent.thread !== this.answered ? div().text_size(11.5).text_color(t.dim).child("Sent · waiting for Claude") : null;
  }

  answer(thread: Thread, t: Colors) {
    const picked = thread.multiple && thread.options.some(o => this.chosen.has(o));
    const ready = (this.answerDraft.trim() !== "" || picked) && !this.sending;
    const status = this.sendStatus("focus-answer", t);
    const state = this.answerInput(thread);
    return v_flex().gap(4).pt(4)
      .child(h_flex().gap(6).items_center()
        .child(h_flex().id("focus-answer-input").flex_1().min_w(0).h(32).px(10).items_center().rounded(8).border_1()
          .border_color(this.answerFocused ? t.accent : t.input).bg(t.background).cursor_text()
          .on_click(() => state.focus())
          .child(Input.new(state).flex_1().min_w(0).h_full().text_size(12.5).text_color(t.foreground)))
        .child(h_flex().id("focus-answer-send").h(32).px(12).flex_none().items_center().rounded(8)
          .bg(ready ? t.solid : t.raised).text_color(ready ? t.solid_foreground : t.dim).text_size(12.5).font_medium()
          .when(ready, el => el.cursor_pointer().hover(s => s.opacity(0.88)))
          .on_click((_e, cx) => this.submitAnswer(cx))
          .child(this.sending ? "Sending…" : "Send")))
      .when(Boolean(status), el => el.child(status));
  }

  composer(thread: Thread, t: Colors) {
    const re = this.replyTo;
    const ready = this.draft.trim() !== "" && !this.sending;
    const status = this.sendStatus("focus", t);
    return v_flex().flex_none().px(10).pt(8).pb(10).gap(6).border_t(1).border_color(t.border)
      .when(Boolean(status), el => el.child(status))
      .when(!re, el => el.child(div().id("focus-reply-thread").h(20).flex().items_center().truncate().text_size(11.5).text_color(t.muted)
        .tooltip(thread.title).child(`Reply to: ${thread.title}`)))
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

  // The same overview leads the body whichever question is shown.
  overview(o: Overview, t: Colors, width: number, figure: Figure) {
    const font = settings().font_family as string;
    return v_flex().gap(10).pb(12).flex_none().border_b_1().border_color(t.border)
      .child(div().text_size(10.5).font_semibold().text_color(t.dim).child("Overview"))
      .child(div().text_size(14).text_color(t.foreground).child(o.text))
      .children(o.visuals.map((v, i) => visual(v, { t, width, room: width - 28, font, key: `overview:${i}`, figure })));
  }

  body(board: Board, thread: Thread | null, t: Colors, width: number, figure: Figure) {
    const count = thread?.cards.length ?? 0;
    const reveal = thread ? this.reveals[thread.id] ?? sync(undefined, count) : null;
    const open = Math.min(reveal?.revealed ?? 0, count), left = count - open;
    const banner = thread ? this.banner(thread, t) : null;
    // scroll_to_item counts direct children, and the overview and banner come before the cards.
    const first = (board.overview ? 1 : 0) + (banner ? 1 : 0);
    const last = this.lastShown;
    if (thread && last?.thread === thread.id && open > last.revealed && open > 0) this.scroll.scroll_to_item(first + open - 1);
    this.lastShown = thread ? { thread: thread.id, revealed: open } : null;
    return v_flex().id("focus-cards").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll).px(14).py(12).gap(10)
      .when(Boolean(board.overview), el => el.child(this.overview(board.overview, t, width, figure)))
      .when(Boolean(banner), el => el.child(banner))
      // A check renders once, so the other waiting questions' banners are added for it to build too.
      // The confirm question is built as the answer popup draws it.
      .when(checking(), el => el.children(board.threads.filter(th => th.status === "waiting" && th.id !== thread?.id)
        .map(th => th.id === SAMPLE_CONFIRM ? this.answerFrame(th, t, false) : this.banner(th, t, false))))
      .children(thread ? thread.cards.slice(0, open).map((c, i) => this.card(c, i, i === open - 1, thread, t, width, figure)) : [])
      .when(Boolean(thread) && count === 0 && !banner && !board.overview, el => el.child(div().text_size(12.5).text_color(t.dim).child("No cards yet")))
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
    const answered = !active && waiting && waiting.id === this.answered;
    const [label, color] = active ? ["Now", t.working] : answered ? ["Answered · Claude is working", t.working] : waiting ? ["Needs you", t.blocked] : ["Now", t.dim];
    return v_flex().px(14).pt(6).pb(10).gap(2).flex_none().border_b_1().border_color(t.border)
      .child(h_flex().h(18).gap(6).items_center()
        .child(div().text_size(10.5).font_semibold().text_color(color).child(label))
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
    if (this.popupMode) return this.popupView();
    this.refresh(cx);
    const t = theme() as Colors;
    const bare = props()?.bare === true;
    const width = (this.width ?? DEFAULT_WIDTH * ((settings().zoom as number) || 1)) / ((settings().zoom as number) || 1);
    const board = this.board;
    if (board && this.picked && !board.threads.some(th => th.id === this.picked)) this.picked = null;
    const auto = board ? current(board) : null;
    const shown = this.shownThread();
    if (this.replyTo && this.replyTo.thread !== shown?.id) this.replyTo = null;
    this.syncAnswer(shown);
    const { done, total } = board ? progress(board) : { done: 0, total: 0 };
    this.sent = latestSent(this.sent, sentFromShared(shared(SHARED_SENT), this.shown, board?.rev ?? null));
    this.answered = answeredThread(this.sent, board);
    this.pending = livePending(this.pending, board);
    const figure: Figure = source => this.figure(source, t, cx);
    const status = checking() ? "working" : agentStatus(this.source, agents(), spaces());
    return v_flex().id("focus-root").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      // Every press passes through here, which tells where the panel starts in the window.
      .on_mouse_down("left", e => { if (e.local_position) this.panelLeft = e.position.x - e.local_position.x; })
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
        .when(status === "working", el => el.child(h_flex().flex_none().gap(4).items_center().text_size(11.5).text_color(t.working)
          .child(div().text_size(13).frames(SPINNER, 80)).child("Working")))
        .when(status === "blocked", el => el.child(h_flex().flex_none().gap(5).items_center().text_size(11.5).text_color(t.blocked)
          .child(div().size(6).rounded_full().bg(t.blocked)).child("Blocked in terminal")))
        .when(total > 0, el => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(`${done} of ${total} resolved`))))
      .when(Boolean(this.error), el => el.child(div().id("focus-error").flex_none().px(14).py(4).truncate().text_size(11.5).text_color(t.ansi1)
        .tooltip(this.error).child(this.error)))
      .when(Boolean(board), el => el
        .child(this.header(board, !this.picked || this.picked === auto?.id, t))
        .when(board.threads.length > 0, el => el.child(this.threads(board, shown, t)))
        .when(Boolean(shown) || Boolean(board.overview), el => el.child(this.body(board, shown, t, width, figure)))
        .when(Boolean(shown) && this.canReply(), el => el.child(this.composer(shown, t))))
      .when(!board && !this.shown, el => el.child(v_flex().p(14).gap(4).text_size(12.5)
        .child(div().text_color(t.muted).child("The questions this conversation is working through show here, one card at a time."))
        .child(div().text_color(t.dim).child("Ask Claude to run /focus-board in this space to start a board."))))
      .when(!board && Boolean(this.shown) && !this.error, el => el.child(div().p(14).text_size(12).text_color(t.dim).child("Loading board…")));
  }
}
