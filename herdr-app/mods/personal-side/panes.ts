import type { SpaceInfo } from "herdr";

// A space's panes across its tabs, and what its count's tooltip says; null with fewer than two,
// since a space with one pane has nothing split.
export function paneCount(s: Pick<SpaceInfo, "tabs">): { total: number; tooltip: string } | null {
  const tabs = s.tabs ?? [];
  const total = tabs.reduce((n, tab) => n + tab.panes, 0);
  if (total < 2) return null;
  const tooltip = tabs.length > 1 ? `${total} panes · tabs ${tabs.map(tab => tab.panes).join(" + ")}` : `${total} panes`;
  return { total, tooltip };
}
