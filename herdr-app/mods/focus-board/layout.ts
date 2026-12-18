// How the panel arranges its parts at a given width (in the px elements are written in).

export const SIDE_BY_SIDE = 720;
export const SIDEBAR_MIN = 180;
// The body keeps at least this much beside the sidebar.
export const BODY_MIN = 420;
// The grip between the sidebar and the body: wide enough to grab, drawn as a thin line.
export const HANDLE_WIDTH = 7;
// The shown topic's slot keeps one height whatever it holds, so what lies below never moves. A narrow
// body wraps the options onto more rows, so the stacked slot is taller.
export const SLOT_SIDE = 140;
export const SLOT_STACKED = 176;

export type Layout =
  // The topic list in a sidebar on the left; the shown question, the overview and cards on the right.
  | { kind: "side"; sidebar: number; body: number; slot: number }
  // Everything stacked.
  | { kind: "stacked"; slot: number };

// The sidebar's width: the one the person dragged to, else a share of the panel, always leaving the
// body its room. A saved width outside the range is only fitted for display, not changed.
export function sidebarWidth(saved: number | null, panel: number): number {
  const want = saved ?? Math.min(320, Math.max(240, Math.round(panel * 0.28)));
  const max = Math.max(SIDEBAR_MIN, panel - BODY_MIN - HANDLE_WIDTH);
  return Math.round(Math.min(max, Math.max(SIDEBAR_MIN, want)));
}

export function layoutFor(width: number, saved: number | null = null): Layout {
  if (width < SIDE_BY_SIDE) return { kind: "stacked", slot: SLOT_STACKED };
  const sidebar = sidebarWidth(saved, width);
  return { kind: "side", sidebar, body: width - sidebar - HANDLE_WIDTH, slot: SLOT_SIDE };
}

// The width a drag asks for. Pointer positions are window px, so the distance is divided by zoom.
export const draggedWidth = (start: number, fromX: number, toX: number, zoom: number) => start + (toX - fromX) / (zoom > 0 ? zoom : 1);

export function savedWidth(raw: string | null): number | null {
  const value = Number(raw);
  return raw !== null && raw !== "" && Number.isFinite(value) && value > 0 ? value : null;
}
