export interface LayoutNode {
  id?: string;
  hidden?: boolean;
  size?: { px?: number; weight?: number };
  children?: LayoutNode[];
  active?: string;
  traffic_lights?: [number, number];
}

export function findNode(node: LayoutNode, id: string): LayoutNode {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found: LayoutNode = findNode(child, id);
    if (found) return found;
  }
  return null;
}
