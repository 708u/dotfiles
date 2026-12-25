// How the panel arranges its parts at a given width (in the px elements are written in).

export const SIDE_BY_SIDE = 720;
export const SIDEBAR_MIN = 180;
// The body keeps at least this much beside the sidebar.
export const BODY_MIN = 420;
// The grip between the sidebar and the body: wide enough to grab, drawn as a thin line.
export const HANDLE_WIDTH = 7;

// Unless the person drags it, the open overview band takes at most this share of the panel's height.
export const OVERVIEW_SHARE = 0.4;
// The open band keeps at least its row, a line of text and its grip.
export const BAND_MIN = 64;
// The bar and the topics under the band keep at least this much: a few list rows, a head and the reply field.
export const BELOW_MIN = 280;
export const OVERVIEW_GAP = 10;

export type Layout =
  // The list in a sidebar on the left; what is picked from it on the right.
  | { kind: "side"; sidebar: number; body: number }
  // The list above what is picked from it.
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

// Whether the overview band is open: what the person last chose in this arrangement, else open side by
// side, where it has room, and closed when stacked.
export function overviewOpen(saved: string | null, kind: Layout["kind"]): boolean {
  if (saved === "true" || saved === "false") return saved === "true";
  return kind === "side";
}

// Side by side, the band's visuals run in rows of at most this many, so each keeps a readable width.
export const OVERVIEW_PER_ROW = 3;
export function overviewRows<T>(visuals: T[], kind: Layout["kind"]): T[][] {
  const per = kind === "side" ? OVERVIEW_PER_ROW : 1;
  return Array.from({ length: Math.ceil(visuals.length / per) }, (_, i) => visuals.slice(i * per, (i + 1) * per));
}

// The width each of n visuals in one row of the band gets: side by side they share it, stacked each takes it.
export function overviewCell(inner: number, n: number, kind: Layout["kind"]): number {
  if (kind === "stacked" || n <= 1) return inner;
  return Math.max(0, (inner - OVERVIEW_GAP * (n - 1)) / n);
}

// The most the open band grows to: the height the person dragged to, else a share of the panel, always
// leaving the topics below their room. The band is only as tall as its content up to this. A saved height
// outside the range is only fitted for display, not changed.
export function bandCap(saved: number | null, panel: number): number {
  const want = saved ?? Math.round(panel * OVERVIEW_SHARE);
  const max = Math.max(BAND_MIN, panel - BELOW_MIN);
  return Math.round(Math.min(max, Math.max(BAND_MIN, want)));
}

// The height a drag asks for. Pointer positions are window px, so the distance is divided by zoom.
export const draggedHeight = (start: number, fromY: number, toY: number, zoom: number) => start + (toY - fromY) / (zoom > 0 ? zoom : 1);

// The head of the topic shown takes at most this share of the panel's height, and at least HEAD_MIN.
export const HEAD_SHARE = 0.35;
export const HEAD_MIN = 120;

export const headCap = (panel: number) => Math.max(HEAD_MIN, Math.round(panel * HEAD_SHARE));

// Stacked, the unresolved topics take at most this share of the panel's height and scroll inside it, so
// the cards and the reply field below keep their room.
export const LIST_SHARE = 0.35;
export const LIST_MIN = 200;

export const listCap = (panel: number) => Math.max(LIST_MIN, Math.round(panel * LIST_SHARE));

// A table's columns keep at least this much; one with more than fit is wider than its room and scrolls sideways.
export const TABLE_COLUMN_MIN = 60;

export const tableWidth = (room: number, columns: number) => Math.max(room, columns * TABLE_COLUMN_MIN);

// How wide text is, in half-width characters: a full-width character counts 2.
const WIDE = /[\u{1100}-\u{115f}\u{2e80}-\u{303e}\u{3041}-\u{33ff}\u{3400}-\u{4dbf}\u{4e00}-\u{9fff}\u{a000}-\u{a4cf}\u{ac00}-\u{d7a3}\u{f900}-\u{faff}\u{fe30}-\u{fe4f}\u{ff00}-\u{ff60}\u{ffe0}-\u{ffe6}]/u;
export const textUnits = (text: string) => [...text].reduce((sum, c) => sum + (WIDE.test(c) ? 2 : 1), 0);

// A flow lies across only when every node keeps FLOW_NODE_MIN beside its connectors; a connector's label
// wraps within FLOW_EDGE_MAX. Below that, or below FLOW_ACROSS, it runs down.
export const FLOW_ACROSS = 520;
export const FLOW_NODE_MIN = 72;
export const FLOW_EDGE_MAX = 96;
// One unit of the connectors' text in px, and what a connector adds besides its label: the arrow and the gaps.
const UNIT_PX = 6;
const CONNECTOR_PX = 26;

export function flowAcross(width: number, nodes: number, edges: string[]): boolean {
  const connectors = edges.reduce((sum, e) => sum + Math.min(FLOW_EDGE_MAX, textUnits(e) * UNIT_PX) + CONNECTOR_PX, 0);
  return width >= Math.max(FLOW_ACROSS, nodes * FLOW_NODE_MIN + connectors);
}

// Compared options sit side by side only when each keeps COMPARE_MIN.
export const COMPARE_MIN = 160;
export const compareAcross = (width: number, options: number) => options >= 2 && width >= options * COMPARE_MIN;
