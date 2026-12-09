import { describe, expect, test } from "bun:test";
import { findNode } from "./layout-node.js";
import type { LayoutNode } from "./layout-node.js";

const root: LayoutNode = {
  id: "root",
  children: [
    { id: "left", children: [{ id: "panel", hidden: true }] },
    { id: "right", children: [{ id: "panel" }] },
  ],
};

describe("findNode", () => {
  test("returns the root when it has the id", () => {
    expect(findNode(root, "root")).toBe(root);
  });

  test("finds a nested node, the first in depth-first order", () => {
    expect(findNode(root, "panel")).toBe(root.children[0].children[0]);
  });

  test("returns null when no node has the id", () => {
    expect(findNode(root, "sidebar")).toBeNull();
  });

  test("returns null without a layout", () => {
    expect(findNode(null, "sidebar")).toBeNull();
  });
});
