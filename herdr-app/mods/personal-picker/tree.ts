// A space's parent is kept by id in shared "space.parents"; one naming a missing space or the
// space itself is ignored.
export function spaceTree<S extends { id: string }>(sp: S[], parents: Record<string, string>) {
  const ids = new Set(sp.map((w) => w.id));
  const parentOf = (w: S) => (ids.has(parents[w.id]) && parents[w.id] !== w.id ? parents[w.id] : null);
  const byId = new Map(sp.map((w) => [w.id, w]));
  const ancestors = (w: S) => {
    const out: S[] = [];
    for (let p = parentOf(w); p && !out.some((a) => a.id === p) && p !== w.id; p = parentOf(byId.get(p))) out.push(byId.get(p));
    return out;
  };
  // A space and the spaces under it (as the sidebar nests them) stay together, children right
  // after their parent; a child is indented only under a parent that has rows here.
  const units = <T>(groups: Map<string, T[]>) => {
    const kids = new Map<string, S[]>();
    for (const w of sp) {
      const p = ancestors(w).length ? parentOf(w) : null;
      if (p) kids.set(p, [...(kids.get(p) ?? []), w]);
    }
    const visited = new Set<string>();
    // Tops first; a space only reachable through a loop of parents becomes a top of its own.
    const tops = [...sp.filter((w) => !ancestors(w).length), ...sp.filter((w) => ancestors(w).length)];
    return tops.map((top) => {
      const tabs: (T & { depth: number })[] = [];
      const shown: S[] = [];
      const walk = (w: S, depth: number) => {
        if (visited.has(w.id)) return;
        visited.add(w.id);
        const mine = groups.get(w.id);
        for (const c of mine) tabs.push({ ...c, depth });
        if (mine.length) shown.push(w);
        for (const k of kids.get(w.id) ?? []) walk(k, depth + (mine.length ? 1 : 0));
      };
      walk(top, 0);
      return { tabs, shown };
    }).filter((u) => u.tabs.length);
  };
  return { ancestors, units };
}

// How many terminals were started under these, at any depth, each counted once. One of addrs
// started under another is not counted, and a loop of parents ends the walk.
export function teamSize(live: { address?: string; parent?: string | null; [key: string]: unknown }[], addrs: string[]) {
  const seen = new Set(addrs);
  let n = 0;
  const walk = (a: string) => {
    for (const k of live) {
      if (k.parent !== a || seen.has(k.address)) continue;
      seen.add(k.address);
      n++;
      walk(k.address);
    }
  };
  addrs.forEach(walk);
  return n;
}
