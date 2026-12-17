// Cards open one at a time, so a reply that adds several doesn't ask the person to read them all at once.

export interface Reveal { revealed: number; known: number }
export type Reveals = Record<string, Reveal>;

export function sync(previous: Reveal | undefined, count: number): Reveal {
  if (!previous) return { revealed: Math.min(1, count), known: count };
  if (count > previous.known) {
    // Only someone who had read everything gets the new card opened for them.
    const caughtUp = previous.revealed === previous.known;
    return { revealed: Math.min(count, previous.revealed + (caughtUp ? 1 : 0)), known: count };
  }
  if (count < previous.known) return { revealed: Math.min(previous.revealed, count), known: count };
  return previous;
}

export function next(reveal: Reveal, count: number): Reveal {
  return { ...reveal, revealed: Math.min(count, reveal.revealed + 1) };
}

export const unread = (reveal: Reveal | undefined, count: number) => Math.max(0, count - (reveal?.revealed ?? 0));

// Threads no longer on the board are forgotten.
export function syncAll(previous: Reveals, threads: { id: string; cards: unknown[] }[]): Reveals {
  const out: Reveals = {};
  for (const t of threads) out[t.id] = sync(previous[t.id], t.cards.length);
  return out;
}

// What localStorage gave back, keeping only well-formed entries.
export function cleanReveals(value: unknown): Reveals {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const out: Reveals = {};
  for (const [id, r] of Object.entries(value as Record<string, Reveal>)) {
    if (Number.isInteger(r?.revealed) && Number.isInteger(r?.known)) out[id] = { revealed: r.revealed, known: r.known };
  }
  return out;
}
