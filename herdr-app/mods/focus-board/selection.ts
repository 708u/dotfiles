// Which topic the panel shows, and whether the overview changed since the person last saw it.
import { current } from "./state.js";
import type { Board, Overview, Thread } from "./state.js";
import { svgHash } from "./svg.js";

// A pick of a topic no longer on the board is dropped, so the default shows instead.
export function livePick(pick: string | null, board: Board | null): string | null {
  return pick && board?.threads.some(th => th.id === pick) ? pick : null;
}

// Without a pick: the topic in progress.
export function shownThread(board: Board | null, pick: string | null): Thread | null {
  if (!board) return null;
  return board.threads.find(th => th.id === livePick(pick, board)) ?? current(board);
}

// Picking the topic the default would show leaves no pick, so the panel follows the topic in progress again.
export function pickThread(board: Board, thread: Thread): string | null {
  return thread.status === "active" || thread.id === current(board)?.id ? null : thread.id;
}

export const overviewKey = (overview: Overview) => svgHash(JSON.stringify([overview.text, overview.visuals]));

// seen: the key of the overview as it was when the person last saw it open, or null on a board never seen.
export function overviewUpdated(overview: Overview | null, seen: string | null): boolean {
  return Boolean(overview) && seen !== overviewKey(overview);
}

export const cleanSeen = (value: unknown): string | null => typeof value === "string" && value ? value : null;
