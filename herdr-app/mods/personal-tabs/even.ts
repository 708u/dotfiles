// A tab's split tree as the splits made it, with its panes' sizes in cells, and the
// divider moves that give each pane an equal share of the tab.

export type Axis = "x" | "y";

export interface Leaf {
  pane: string;
  cols: number;
  rows: number;
}

// axis "x": a is left of b; "y": a is above b.
export type Tree = { leaf: Leaf } | { axis: Axis; a: Tree; b: Tree };

// A tree by pane id, without sizes, as it is stored between splits.
export type Shape = string | { axis: Axis; a: Shape; b: Shape };

export interface Move {
  pane: string;
  direction: "left" | "right" | "up" | "down";
  cells: number;
  axis: Axis;
}

const isLeaf = (t: Tree): t is { leaf: Leaf } => "leaf" in t;

const across = (axis: Axis): Axis => (axis === "x" ? "y" : "x");

// Cells of the panes alone: the dividers and pane headers between them are left out.
export function extent(t: Tree, axis: Axis): number {
  if (isLeaf(t)) return axis === "x" ? t.leaf.cols : t.leaf.rows;
  const a = extent(t.a, axis), b = extent(t.b, axis);
  return t.axis === axis ? a + b : Math.max(a, b);
}

// How many panes the subtree lines up along the axis, which is its share there.
export function span(t: Tree, axis: Axis): number {
  if (isLeaf(t)) return 1;
  const a = span(t.a, axis), b = span(t.b, axis);
  return t.axis === axis ? a + b : Math.max(a, b);
}

// Cells each divider and the pane header after it take, which extent leaves out.
const GAP: Record<Axis, number> = { x: 2, y: 5 };

function dividers(t: Tree, axis: Axis): number {
  if (isLeaf(t)) return 0;
  const a = dividers(t.a, axis), b = dividers(t.b, axis);
  return t.axis === axis ? a + b + 1 : Math.max(a, b);
}

// A column of many panes beside a single one loses a GAP per divider, so it is added back before comparing.
const length = (t: Tree, axis: Axis) => extent(t, axis) + dividers(t, axis) * GAP[axis];

const fits = (a: number, b: number) => Math.abs(a - b) <= Math.max(3, Math.max(a, b) * 0.1);

// Subtrees side by side are as tall as each other.
const join = (axis: Axis, a: Tree, b: Tree): Tree | null =>
  fits(length(a, across(axis)), length(b, across(axis))) ? { axis, a, b } : null;

export function panesOf(s: Shape): string[] {
  return typeof s === "string" ? [s] : [...panesOf(s.a), ...panesOf(s.b)];
}

export function shapeOf(t: Tree): Shape {
  return isLeaf(t) ? t.leaf.pane : { axis: t.axis, a: shapeOf(t.a), b: shapeOf(t.b) };
}

// The stored shape for the tab's panes now: closed panes leave it and their neighbor takes
// the room, and swapped panes trade places, so the panes fill it in depth-first order.
// Null when the tab has a pane the shape doesn't know.
export function reconcile(s: Shape | null, panes: string[]): Shape | null {
  const keep = new Set(panes);
  const prune = (u: Shape): Shape | null => {
    if (typeof u === "string") return keep.has(u) ? u : null;
    const a = prune(u.a), b = prune(u.b);
    return a && b ? { axis: u.axis, a, b } : a ?? b;
  };
  const kept = s && prune(s);
  if (!kept || panesOf(kept).length !== panes.length) return null;
  let i = 0;
  const fill = (u: Shape): Shape => (typeof u === "string" ? panes[i++] : { axis: u.axis, a: fill(u.a), b: fill(u.b) });
  return fill(kept);
}

export function split(s: Shape, pane: string, axis: Axis, added: string): Shape {
  if (typeof s === "string") return s === pane ? { axis, a: s, b: added } : s;
  return { axis: s.axis, a: split(s.a, pane, axis, added), b: split(s.b, pane, axis, added) };
}

// The shape with the panes' sizes, or null when a pane has none or the sizes can't be that layout.
export function build(s: Shape, sizes: Map<string, Leaf>): Tree | null {
  if (typeof s === "string") {
    const leaf = sizes.get(s);
    return leaf ? { leaf } : null;
  }
  const a = build(s.a, sizes), b = build(s.b, sizes);
  return a && b ? join(s.axis, a, b) : null;
}

// The pane of t on its far (end) or near side along the axis: its nearest border that way is the divider beside t.
function edge(t: Tree, axis: Axis, end: boolean): Leaf {
  if (isLeaf(t)) return t.leaf;
  return edge(t.axis === axis && end ? t.b : t.a, axis, end);
}

// The first divider from the top of the tree that is more than a cell off, moved by growing
// the pane beside it, since pane.resize grows a pane toward the direction it is given.
export function nextMove(tree: Tree): Move | null {
  const queue: Tree[] = [tree];
  for (let t = queue.shift(); t; t = queue.shift()) {
    if (isLeaf(t)) continue;
    const sa = span(t.a, t.axis), sb = span(t.b, t.axis);
    const ea = extent(t.a, t.axis), eb = extent(t.b, t.axis);
    const delta = Math.round(((ea + eb) * sa) / (sa + sb)) - ea;
    if (Math.abs(delta) > 1) {
      const [grow, shrink] = t.axis === "x" ? (["right", "left"] as const) : (["down", "up"] as const);
      return delta > 0
        ? { pane: edge(t.a, t.axis, true).pane, direction: grow, cells: delta, axis: t.axis }
        : { pane: edge(t.b, t.axis, false).pane, direction: shrink, cells: -delta, axis: t.axis };
    }
    queue.push(t.a, t.b);
  }
  return null;
}
