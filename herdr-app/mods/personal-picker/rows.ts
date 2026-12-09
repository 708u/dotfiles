import type { Status } from "herdr";

export type ListRow<T> =
  | ({ kind: "ctx" } & T)
  | { kind: "earlier"; count: number }
  | { kind: "new" }
  | { kind: "space"; machine: string | null };

// Spaces with something that needs you come first, blocked ones ahead; quiet spaces (no agent
// running) fold into "earlier", listed when open. Last rows: new work.
export function listRows<T, S extends { status: Status | null }>(units: { tabs: T[]; shown: S[] }[], open: boolean, machines: string[]): ListRow<T>[] {
  const busy = units.filter((u) => u.shown.some((w) => w.status));
  const quiet = units.filter((u) => !u.shown.some((w) => w.status));
  const blocked = (u: { shown: S[] }) => (u.shown.some((w) => w.status === "blocked") as unknown as number);
  busy.sort((a, b) => blocked(b) - blocked(a));
  const out: ListRow<T>[] = [];
  const add = (u: { tabs: T[] }) => {
    for (const c of u.tabs) out.push({ kind: "ctx", ...c });
  };
  busy.forEach(add);
  if (quiet.length) {
    out.push({ kind: "earlier", count: quiet.reduce((n, u) => n + u.shown.length, 0) });
    if (open) quiet.forEach(add);
  }
  out.push({ kind: "new" });
  out.push({ kind: "space", machine: null });
  for (const m of machines) out.push({ kind: "space", machine: m });
  return out;
}
