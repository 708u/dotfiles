import { describe, expect, test } from "bun:test";
import { spaceTree, teamSize } from "./tree.js";

const sp = (...ids: string[]) => ids.map((id) => ({ id }));
const ids = (list: { id: string }[]) => list.map((w) => w.id);
// One row per space, named after it, unless the space is listed as empty.
const groups = (spaces: { id: string }[], empty: string[] = []) =>
  new Map(spaces.map((w) => [w.id, empty.includes(w.id) ? [] : [{ space: w.id }]]));
const layout = (units: { tabs: { space: string; depth: number }[]; shown: { id: string }[] }[]) =>
  units.map((u) => u.tabs.map((t) => `${t.space}:${t.depth}`));

describe("spaceTree ancestors", () => {
  test("lists parents nearest first", () => {
    const spaces = sp("root", "mid", "leaf");
    const tree = spaceTree(spaces, { leaf: "mid", mid: "root" });
    expect(ids(tree.ancestors(spaces[2]))).toEqual(["mid", "root"]);
    expect(tree.ancestors(spaces[0])).toEqual([]);
  });

  test("ignores a parent that is missing or the space itself", () => {
    const spaces = sp("a", "b");
    const tree = spaceTree(spaces, { a: "gone", b: "b" });
    expect(tree.ancestors(spaces[0])).toEqual([]);
    expect(tree.ancestors(spaces[1])).toEqual([]);
  });

  test("stops at a loop of parents", () => {
    const spaces = sp("a", "b", "c");
    const tree = spaceTree(spaces, { a: "b", b: "c", c: "a" });
    expect(ids(tree.ancestors(spaces[0]))).toEqual(["b", "c"]);
  });

  test("stops where a parent loop does not come back to the space", () => {
    const spaces = sp("x", "a", "b");
    const tree = spaceTree(spaces, { x: "a", a: "b", b: "a" });
    expect(ids(tree.ancestors(spaces[0]))).toEqual(["a", "b"]);
  });
});

describe("spaceTree units", () => {
  test("puts children right after their parent, indented one step per level", () => {
    const spaces = sp("leaf", "other", "root", "mid");
    const tree = spaceTree(spaces, { leaf: "mid", mid: "root" });
    expect(layout(tree.units(groups(spaces)))).toEqual([["other:0"], ["root:0", "mid:1", "leaf:2"]]);
  });

  test("keeps siblings in space order", () => {
    const spaces = sp("b", "root", "a");
    const tree = spaceTree(spaces, { a: "root", b: "root" });
    expect(layout(tree.units(groups(spaces)))).toEqual([["root:0", "b:1", "a:1"]]);
  });

  test("does not indent a child under a parent with no rows", () => {
    const spaces = sp("root", "child");
    const tree = spaceTree(spaces, { child: "root" });
    const units = tree.units(groups(spaces, ["root"]));
    expect(layout(units)).toEqual([["child:0"]]);
    expect(ids(units[0].shown)).toEqual(["child"]);
  });

  test("drops units without rows", () => {
    const spaces = sp("a", "b");
    const tree = spaceTree(spaces, {});
    expect(layout(tree.units(groups(spaces, ["a"])))).toEqual([["b:0"]]);
  });

  test("lists spaces caught in a loop of parents once, under the first of them", () => {
    const spaces = sp("a", "b", "top");
    const tree = spaceTree(spaces, { a: "b", b: "a" });
    expect(layout(tree.units(groups(spaces)))).toEqual([["top:0"], ["a:0", "b:1"]]);
  });
});

describe("teamSize", () => {
  test("counts terminals started under the given ones at any depth", () => {
    const live = [
      { address: "a1", parent: "a" },
      { address: "a2", parent: "a1" },
      { address: "b1", parent: "b" },
      { address: "x", parent: null },
    ];
    expect(teamSize(live, ["a"])).toBe(2);
    expect(teamSize(live, ["a", "b"])).toBe(3);
    expect(teamSize(live, ["x"])).toBe(0);
    expect(teamSize(live, [])).toBe(0);
  });

  test("does not count one of the given terminals started under another", () => {
    const live = [
      { address: "a2", parent: "a1" },
      { address: "h", parent: "a2" },
    ];
    expect(teamSize(live, ["a1", "a2"])).toBe(1);
  });

  test("counts each terminal once when parents form a loop", () => {
    const live = [
      { address: "b", parent: "a" },
      { address: "c", parent: "b" },
      { address: "a", parent: "c" },
    ];
    expect(teamSize(live, ["a"])).toBe(2);
  });
});
