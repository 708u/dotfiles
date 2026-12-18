// How the panel arranges its parts at a given width (in the px elements are written in).

export const SIDE_BY_SIDE = 720;
export const SIDEBAR_MIN = 180;
// The body keeps at least this much beside the sidebar.
export const BODY_MIN = 420;
// The grip between the sidebar and the body: wide enough to grab, drawn as a thin line.
export const HANDLE_WIDTH = 7;

export type Layout =
  // The topic list in a sidebar on the left; the shown question, the overview and cards on the right.
  | { kind: "side"; sidebar: number; body: number }
  // Everything stacked.
  | { kind: "stacked" };

// The sidebar's width: the one the person dragged to, else a share of the panel, always leaving the
// body its room. A saved width outside the range is only fitted for display, not changed.
export function sidebarWidth(saved: number | null, panel: number): number {
  const want = saved ?? Math.min(320, Math.max(240, Math.round(panel * 0.28)));
  const max = Math.max(SIDEBAR_MIN, panel - BODY_MIN - HANDLE_WIDTH);
  return Math.round(Math.min(max, Math.max(SIDEBAR_MIN, want)));
}

export function layoutFor(width: number, saved: number | null = null): Layout {
  if (width < SIDE_BY_SIDE) return { kind: "stacked" };
  const sidebar = sidebarWidth(saved, width);
  return { kind: "side", sidebar, body: width - sidebar - HANDLE_WIDTH };
}

// The width a drag asks for. Pointer positions are window px, so the distance is divided by zoom.
export const draggedWidth = (start: number, fromX: number, toX: number, zoom: number) => start + (toX - fromX) / (zoom > 0 ? zoom : 1);

export function savedWidth(raw: string | null): number | null {
  const value = Number(raw);
  return raw !== null && raw !== "" && Number.isFinite(value) && value > 0 ? value : null;
}
