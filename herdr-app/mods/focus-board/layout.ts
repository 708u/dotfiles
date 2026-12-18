// How the panel arranges its parts at a given width (in the px elements are written in).

export const WIDE = 1040;
export const MEDIUM = 560;
// The band's least height, so a short list still leaves room for the question beside it.
export const BAND_MIN_HEIGHT = 176;

export type Layout =
  // Two columns: the list and the overview on the left, the shown question and its cards on the right.
  | { kind: "wide"; left: number; right: number }
  // The list and the shown question side by side in a band, the overview and cards below.
  | { kind: "medium"; list: number; side: number }
  // Everything stacked.
  | { kind: "narrow" };

export function layoutFor(width: number): Layout {
  if (width >= WIDE) {
    const left = Math.max(600, Math.round(width * 0.56));
    return { kind: "wide", left, right: width - left - 1 };
  }
  if (width >= MEDIUM) {
    const list = Math.min(420, Math.max(260, Math.round(width * 0.44)));
    return { kind: "medium", list, side: width - list - 1 };
  }
  return { kind: "narrow" };
}
