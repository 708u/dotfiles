// How the panel arranges its parts at a given width (in the px elements are written in).

export const SIDE_BY_SIDE = 720;

export type Layout =
  // The topic list in a sidebar on the left; the shown question, the overview and cards on the right.
  | { kind: "side"; sidebar: number; body: number }
  // Everything stacked.
  | { kind: "stacked" };

export function layoutFor(width: number): Layout {
  if (width < SIDE_BY_SIDE) return { kind: "stacked" };
  const sidebar = Math.min(320, Math.max(240, Math.round(width * 0.28)));
  return { kind: "side", sidebar, body: width - sidebar - 1 };
}
