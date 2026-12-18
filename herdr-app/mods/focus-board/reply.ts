// What the panel types into the board owner's terminal. The prefix tells Claude which question or
// card the person is answering, since the terminal receives it as an ordinary message.
import { CONTROL, THREAD_ID } from "./state.js";

export interface ReplyTarget { thread: string; card: number | null }

// One line of plain text, so the terminal submits it as a single message and reads none of it as keys.
// Null when there is nothing to send or the thread id could carry more than a name.
export function replyText(target: ReplyTarget, body: string): string | null {
  if (!THREAD_ID.test(target.thread)) return null;
  const text = body.replace(/\s*[\r\n\t]+\s*/g, " ").replace(new RegExp(CONTROL.source, "g"), "").trim();
  if (!text) return null;
  const card = Number.isInteger(target.card) && target.card > 0 ? ` card=${target.card}` : "";
  return `[focus-board thread=${target.thread}${card}] ${text}`;
}

// One answer from the options picked, in the board's order, and what the person typed after them.
export function combineAnswer(options: string[], picked: ReadonlySet<string>, typed: string): string | null {
  const parts = options.filter(o => picked.has(o));
  if (typed.trim()) parts.push(typed.trim());
  return parts.length ? parts.join(" / ") : null;
}

export function sendError(stderr: string | null | undefined): string {
  return (stderr ?? "").split("\n").map(line => line.trim()).find(Boolean) ?? "Could not send";
}
