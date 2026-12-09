import type { PaneInfo, SpaceInfo } from "herdr";
import type { GitInfo } from "./git.js";
import { localSpaceId, priorityRank } from "./labels.js";
import type { Priority } from "./labels.js";

export interface SpaceRow { w: SpaceInfo; i: number; g: GitInfo | null }
export interface PlacedRow extends SpaceRow { tree: number; kin: boolean }

// Where a space is now: its first terminal's live folder, else where it was made.
// `ps`: panes(), read once by the caller (each read copies every pane).
export function place(s: SpaceInfo, ps: PaneInfo[]): string {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}

export function spaceLocations(sp: SpaceInfo[], ps: PaneInfo[]) {
  const spaceByTab = new Map<string, string>();
  const cwdBySpace = new Map<string, string>();
  for (const s of sp) for (const tab of s.tabs ?? []) spaceByTab.set(tab.id, s.id);
  // Pane order decides the first live folder, even for a space with multiple tabs.
  for (const pane of ps) {
    const id = spaceByTab.get(pane.tab);
    if (id && pane.cwd && !cwdBySpace.has(id)) cwdBySpace.set(id, pane.cwd);
  }
  const locations = sp.map(s => {
    const machine = s.machine ?? null;
    const cwd = cwdBySpace.get(s.id) ?? s.folder;
    return { machine, cwd, key: JSON.stringify([machine, cwd]) };
  });
  return { spaceByTab, locations };
}

// Spaces in order, each worktree space moved under its main checkout's, and the parent each one got.
// `priorities`: space id -> its priority; `parentIds`: space id -> the local id of the space it was made from.
export function spaceTree(list: SpaceRow[], priorities: Record<string, Priority>, parentIds: Record<string, string>): { rows: PlacedRow[]; parents: Record<string, string> } {
  const prio = (id: string) => priorities[id] ?? null;
  const at = (machine: string | null, local: string) => JSON.stringify([machine ?? null, local]);
  const byLocal = new Map<string, SpaceRow>(list.map(r => [at(r.w.machine, localSpaceId(r.w)), r]));
  const mains = new Map<string, SpaceRow>(); // repo -> the first space on its main checkout
  for (const r of list) if (r.g && !r.g.linked && !mains.has(r.g.repo)) mains.set(r.g.repo, r);
  // A space sits under the space its terminals name with space.parent, else under its main checkout's.
  // One with a priority of its own leaves that group so it can sort by it.
  const parent = new Map<SpaceRow, SpaceRow | null>(list.map(r => {
    const named = parentIds[r.w.id];
    const p = (named && byLocal.get(at(r.w.machine, named))) || (r.g?.linked ? mains.get(r.g.repo) : null) || null;
    return [r, p && p !== r && (prio(r.w.id) === null || prio(r.w.id) === prio(p.w.id)) ? p : null];
  }));
  // Spaces that name each other in a loop have no top: the first of them in the list becomes one,
  // and a space under the loop stays under it.
  for (const r of list) {
    const path: SpaceRow[] = [];
    let p = r;
    while (p && !path.includes(p)) { path.push(p); p = parent.get(p); }
    if (!p) continue;
    const loop = path.slice(path.indexOf(p));
    parent.set(loop.reduce((a, b) => (list.indexOf(b) < list.indexOf(a) ? b : a)), null);
  }
  const parents: Record<string, string> = {};
  for (const r of list) if (parent.get(r)) parents[r.w.id] = parent.get(r).w.id;
  const kids = new Map<SpaceRow, SpaceRow[]>();
  for (const r of list) {
    const p = parent.get(r);
    if (!p) continue;
    if (!kids.has(p)) kids.set(p, []);
    kids.get(p).push(r);
  }
  const out: PlacedRow[] = [];
  // tree: how deep a space sits under its top; kin: it is a checkout of its parent's repo.
  const walk = (r: SpaceRow, tree: number): void => {
    const p = parent.get(r);
    out.push({ ...r, tree, kin: Boolean(p && r.g && p.g && r.g.repo === p.g.repo) });
    for (const k of kids.get(r) ?? []) walk(k, tree + 1);
  };
  for (const r of list) if (!parent.get(r)) walk(r, 0);
  // Each machine's checkouts (with their worktrees) by priority, P1 first and none last, keeping the
  // order within one priority. Each machine keeps its places in the list.
  const units: PlacedRow[][] = [];
  for (const r of out) {
    if (r.tree && units.length) units.at(-1).push(r);
    else units.push([r]);
  }
  const slots = new Map<string | null, number[]>();
  units.forEach((u, at) => {
    const m = u[0].w.machine ?? null;
    if (!slots.has(m)) slots.set(m, []);
    slots.get(m).push(at);
  });
  const sorted = units.slice();
  for (const at of slots.values()) {
    const mine = at.map(k => units[k]).sort((a, b) => priorityRank(prio(a[0].w.id)) - priorityRank(prio(b[0].w.id)));
    at.forEach((k, n) => { sorted[k] = mine[n]; });
  }
  return { rows: sorted.flat(), parents };
}
