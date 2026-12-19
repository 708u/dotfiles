// How many cards each topic had when the person last showed it, so the list counts the cards added since.

export type Seen = Record<string, number>;

// A topic never shown counts all its cards.
export const unseen = (seen: number | undefined, count: number) => Math.max(0, count - (seen ?? 0));

// Topics no longer on the board are forgotten.
export function keepSeen(previous: Seen, threads: { id: string }[]): Seen {
  const out: Seen = {};
  for (const t of threads) if (previous[t.id] !== undefined) out[t.id] = previous[t.id];
  return out;
}

// What localStorage gave back, keeping only counts. An entry in another shape reads as nothing seen.
export function cleanSeenCounts(value: unknown): Seen {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const out: Seen = {};
  for (const [id, n] of Object.entries(value as Record<string, unknown>)) {
    if (Number.isInteger(n) && (n as number) >= 0) out[id] = n as number;
  }
  return out;
}

// Where the cards area scrolls for a topic: its first card when the topic was just switched to, the first
// card added while it was shown, else nowhere. last: the topic shown before and its card count then.
export function scrollTarget(last: { thread: string; count: number } | null, thread: string, count: number): number | null {
  if (count === 0) return null;
  if (last?.thread !== thread) return 0;
  return count > last.count ? last.count : null;
}
