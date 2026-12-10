import { describe, expect, test } from "bun:test";
import { build, nextMove, reconcile, shapeOf, split } from "./even.js";
import type { Leaf, Shape } from "./even.js";

const leaf = (pane: string, cols: number, rows: number): Leaf => ({ pane, cols, rows });
const sizes = (...leaves: Leaf[]) => new Map(leaves.map((l) => [l.pane, l]));

// A split down, then B and C to its right: the layout the shape and sizes below describe.
const column: Shape = { axis: "x", a: { axis: "y", a: "A", b: "D" }, b: { axis: "x", a: "B", b: "C" } };

describe("reconcile", () => {
  test("keeps the shape when the panes are the same", () => {
    expect(reconcile(column, ["A", "D", "B", "C"])).toEqual(column);
  });

  test("a closed pane's neighbor takes its place", () => {
    expect(reconcile(column, ["A", "B", "C"])).toEqual({ axis: "x", a: "A", b: { axis: "x", a: "B", b: "C" } });
  });

  test("swapped panes trade places", () => {
    expect(reconcile(column, ["B", "D", "A", "C"])).toEqual({ axis: "x", a: { axis: "y", a: "B", b: "D" }, b: { axis: "x", a: "A", b: "C" } });
  });

  test("null for a pane the shape doesn't know", () => {
    expect(reconcile(column, ["A", "D", "B", "C", "E"])).toBeNull();
  });

  test("null without a shape", () => {
    expect(reconcile(null, ["A"])).toBeNull();
  });
});

describe("split", () => {
  test("the new pane goes after the split one", () => {
    expect(split({ axis: "x", a: "A", b: "B" }, "B", "y", "N")).toEqual({ axis: "x", a: "A", b: { axis: "y", a: "B", b: "N" } });
  });
});

describe("build", () => {
  test("the shape with sizes that fit it", () => {
    const tree = build(column, sizes(leaf("A", 159, 59), leaf("D", 159, 59), leaf("B", 90, 124), leaf("C", 67, 124)));
    expect(tree && shapeOf(tree)).toEqual(column);
  });

  test("a column of panes beside a single pane, with the rows its dividers take", () => {
    const stack: Shape = { axis: "x", a: "B", b: { axis: "y", a: "C", b: { axis: "y", a: "D", b: { axis: "y", a: "E", b: "F" } } } };
    const tree = build(stack, sizes(leaf("B", 105, 124), leaf("C", 105, 27), leaf("D", 105, 27), leaf("E", 105, 27), leaf("F", 105, 27)));
    expect(tree && shapeOf(tree)).toEqual(stack);
  });

  test("null when the sizes don't fit the shape", () => {
    expect(build({ axis: "x", a: "A", b: "B" }, sizes(leaf("A", 120, 40), leaf("B", 80, 124)))).toBeNull();
  });

  test("null when a pane has no size", () => {
    expect(build({ axis: "x", a: "A", b: "B" }, sizes(leaf("A", 120, 40)))).toBeNull();
  });
});

describe("nextMove", () => {
  const move = (s: Shape, ...leaves: Leaf[]) => nextMove(build(s, sizes(...leaves))!);
  const row: Shape = { axis: "x", a: "A", b: { axis: "x", a: "B", b: "C" } };

  test("nothing to do when the panes are within a cell of even", () => {
    expect(move(row, leaf("A", 105, 124), leaf("B", 104, 124), leaf("C", 106, 124))).toBeNull();
  });

  test("shrinks the first of three panes by growing its neighbor left", () => {
    expect(move(row, leaf("A", 159, 124), leaf("B", 78, 124), leaf("C", 78, 124))).toEqual({
      pane: "B", direction: "left", cells: 54, axis: "x",
    });
  });

  test("grows the smaller pane toward its neighbor", () => {
    expect(move(row, leaf("A", 105, 124), leaf("B", 140, 124), leaf("C", 70, 124))).toEqual({
      pane: "C", direction: "left", cells: 35, axis: "x",
    });
  });

  test("grows a pane right toward its larger neighbor", () => {
    expect(move(row, leaf("A", 105, 124), leaf("B", 70, 124), leaf("C", 140, 124))).toEqual({
      pane: "B", direction: "right", cells: 35, axis: "x",
    });
  });

  test("evens the rows of panes split down", () => {
    expect(move({ axis: "y", a: "A", b: "B" }, leaf("A", 200, 20), leaf("B", 200, 60))).toEqual({
      pane: "A", direction: "down", cells: 20, axis: "y",
    });
  });

  test("a column of two takes one share of the width", () => {
    expect(move(column, leaf("A", 159, 59), leaf("D", 159, 59), leaf("B", 90, 124), leaf("C", 67, 124))).toEqual({
      pane: "B", direction: "left", cells: 54, axis: "x",
    });
  });

  test("moves the dividers from the top of the tree down", () => {
    expect(move(column, leaf("A", 105, 59), leaf("D", 105, 59), leaf("B", 140, 124), leaf("C", 70, 124))).toEqual({
      pane: "C", direction: "left", cells: 35, axis: "x",
    });
  });

  test("evens a column once the columns are even", () => {
    expect(move(column, leaf("A", 105, 30), leaf("D", 105, 88), leaf("B", 105, 124), leaf("C", 105, 124))).toEqual({
      pane: "A", direction: "down", cells: 29, axis: "y",
    });
  });
});
