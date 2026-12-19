// What the panel types into the board owner's terminal. The prefix tells Claude which question or
// card the person is answering, since the terminal receives it as an ordinary message.
import { CONTROL, THREAD_ID } from "./state.js";

export interface ReplyTarget { thread: string; card: number | null }

// One line of plain text, so the terminal submits it as a single message and reads none of it as keys.
// Null when there is nothing to send or the thread id could carry more than a name.
export function replyText(target: ReplyTarget, body: string): string | null {
  if (!THREAD_ID.test(target.thread)) return null;
  const text = replyBody(body);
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

// The body as the terminal receives it, without the prefix.
export function replyBody(body: string): string {
  return body.replace(/\s*[\r\n\t]+\s*/g, " ").replace(new RegExp(CONTROL.source, "g"), "").trim();
}

// What the composer sends: a reply to the card picked, else an answer that joins the picks of a
// multiple-choice question with what was typed, else what was typed. Null when there is nothing to send.
export function composeReply(
  thread: { id: string; status: string; options: string[]; multiple: boolean },
  card: number | null,
  chosen: ReadonlySet<string>,
  typed: string,
): { target: ReplyTarget; body: string } | null {
  const body = card === null && thread.status === "waiting" && thread.multiple ? combineAnswer(thread.options, chosen, typed) : typed.trim() ? typed : null;
  return body === null ? null : { target: { thread: thread.id, card }, body };
}

export interface SentReply { thread: string; body: string; rev: number }

// The waiting question the person has answered and Claude hasn't taken up yet: the board is still at
// the revision the answer was sent against.
export function answeredThread(sent: SentReply | null, board: { rev: number; threads: { id: string; status: string }[] } | null): string | null {
  if (!sent || !board || board.rev !== sent.rev) return null;
  return board.threads.some(t => t.id === sent.thread && t.status === "waiting") ? sent.thread : null;
}

export function sendError(stderr: string | null | undefined): string {
  return (stderr ?? "").split("\n").map(line => line.trim()).find(Boolean) ?? "Could not send";
}
