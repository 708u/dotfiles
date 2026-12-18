// The answer popup a "Needs you" chip opens: one question, answered without moving to the panel's body.
import { CONTROL, THREAD_ID } from "./state.js";
import type { Thread } from "./state.js";

export const POPUP_WIDTH = 360;
// The gap between the panel's edges and the answer laid over it.
export const POPUP_MARGIN = 8;

export interface Placement { at: "pointer" | { x: number; y: number }; width: number }

// Where the answer opens: across the panel, just under the pressed row. Event positions, the panel's
// size and `at` are window px; the width is in the px elements are written in, so it is divided by zoom.
// Without the panel's left edge or the row's position it opens at the pointer, still panel-wide.
export function placeAnswer(panelWidth: number | null, zoom: number, panelLeft: number | null, rowBottom: number | null, pointerY: number | null): Placement {
  const scale = zoom > 0 ? zoom : 1;
  const width = panelWidth ? Math.max(200, Math.round(panelWidth / scale - 2 * POPUP_MARGIN)) : POPUP_WIDTH;
  const y = rowBottom ?? (pointerY === null ? null : pointerY + 12 * scale);
  if (panelLeft === null || y === null) return { at: "pointer", width };
  return { at: { x: panelLeft + POPUP_MARGIN * scale, y }, width };
}

export interface AnswerProps { board: string; rev: number; terminal: string; thread: Thread }

const strings = (value: unknown) => Array.isArray(value) && value.every(v => typeof v === "string") ? value as string[] : null;

// The popup's props, checked again: they are typed into a terminal when sent.
export function answerProps(value: unknown): AnswerProps | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>, th = v.thread as Record<string, unknown> | null;
  if (typeof v.board !== "string" || !Number.isFinite(v.rev) || typeof v.terminal !== "string" || !v.terminal) return null;
  if (typeof th !== "object" || th === null || typeof th.id !== "string" || !THREAD_ID.test(th.id)) return null;
  const options = strings(th.options ?? []), confirm = strings(th.confirm ?? []);
  if (typeof th.title !== "string" || typeof th.outcome !== "string" || !th.outcome || !options || !confirm) return null;
  const offered = options.filter(o => o && !CONTROL.test(o));
  return {
    board: v.board,
    rev: v.rev as number,
    terminal: v.terminal,
    thread: {
      id: th.id, title: th.title, status: "waiting", outcome: th.outcome, options: offered,
      multiple: th.multiple === true && offered.length > 0, confirm: confirm.filter(c => offered.includes(c)), cards: [],
    },
  };
}

// Display width in em-like units: East Asian wide characters take a whole one, others about half.
function units(text: string): number {
  let w = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0);
    w += (c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe4f) || (c >= 0xff00 && c <= 0xff60) || (c >= 0xffe0 && c <= 0xffe6) ? 1 : 0.55;
  }
  return w;
}

// A popup's height is fixed when it opens, so it is estimated from what it will hold, with room for
// the rows that appear later (the confirm row, an error or "Sent").
export function answerHeight(thread: Thread, width = POPUP_WIDTH): number {
  const inner = width - 22;
  const lines = (text: string, size: number) => Math.max(1, Math.ceil(units(text) * size / inner));
  let height = 22 + 16 + 3 + lines(thread.outcome ?? "", 13) * 18;
  if (thread.options.length) {
    let rows = 1, used = 0;
    for (const option of thread.options) {
      const mark = thread.multiple || thread.confirm.includes(option) ? 21 : 0;
      const button = Math.min(inner, units(option) * 12.5 + 22 + mark);
      if (used && used + 6 + button > inner) { rows++; used = button; } else used += (used ? 6 : 0) + button;
    }
    height += 3 + 4 + rows * 26 + (rows - 1) * 6;
    if (thread.multiple) height += 3 + 17;
    if (!thread.multiple && thread.confirm.length) height += 3 + 30;
  }
  height += 3 + 4 + 32 + 4 + 17;
  return Math.min(560, Math.max(140, Math.ceil(height)));
}
