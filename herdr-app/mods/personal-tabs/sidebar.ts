import { layout, layoutOptions, run, setShared, shared, window } from "herdr";

export interface LayoutNode {
  id?: string;
  hidden?: boolean;
  size?: { px?: number; weight?: number };
  children?: LayoutNode[];
  active?: string;
  traffic_lights?: [number, number];
}

export const SIDEBAR = { id: "sidebar" };
// Room for 40 columns of the UI font (a column is half a CJK
// character, 6.5 px at 13 px) and the lists' padding.
export const DEFAULT_SIDEBAR_WIDTH = 292;
export const expanded = (width: unknown): width is number => typeof width === "number" && width >= 160;
export const railWidth = () => window()?.platform === "macos" ? 76 : 44;
export const sidebarMode = () => layoutOptions().sidebar_button === "hide" ? "hide" : "rail";
export const sidebarWidthKey = (name: unknown = shared("layout")) => JSON.stringify(["sidebar.width", name]);
export const resizeSidebar = (px: number) => run("layout.resize", { ...SIDEBAR, px });
// A hidden sidebar leaves the sheet at the window's edge, so a margin takes its place.
// Both changes go out together: one resize for the terminals, not two.
const MARGIN = { id: "sheet-left-margin" };
export const hideSidebar = () => { run("layout.hide", SIDEBAR); run("layout.show", MARGIN); };
export const showSidebar = () => { run("layout.show", SIDEBAR); run("layout.hide", MARGIN); };

export function rememberWidth(root: LayoutNode, sidebar: LayoutNode) {
  if (!sidebar || (!sidebar.hidden && expanded(sidebar.size?.px))) return;
  const key = sidebarWidthKey();
  if (expanded(shared(key))) return;
  // Not the source layout's width: this layout's default is wider than the shipped one.
  const inherited = [
    sidebar.size?.px,
    shared("sidebar.width"),
  ].find(expanded);
  if (inherited !== undefined) setShared(key, inherited);
}

export function findNode(node: LayoutNode, id: string): LayoutNode {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found: LayoutNode = findNode(child, id);
    if (found) return found;
  }
  return null;
}

export function toggleSidebar() {
  const root = layout() as LayoutNode;
  const sidebar = findNode(root, SIDEBAR.id);
  if (!sidebar) return;
  const width = sidebar.size?.px ?? DEFAULT_SIDEBAR_WIDTH;
  if (sidebar.hidden || !expanded(width)) {
    rememberWidth(root, sidebar);
    const remembered = shared(sidebarWidthKey());
    resizeSidebar(expanded(width) ? width : expanded(remembered) ? remembered : DEFAULT_SIDEBAR_WIDTH);
    if (sidebar.hidden) showSidebar();
    return;
  }
  setShared(sidebarWidthKey(), width);
  if (sidebarMode() === "hide") hideSidebar();
  else resizeSidebar(railWidth());
}
