import { describe, expect, test } from "bun:test";
import type { PaneInfo, SpaceInfo, TabInfo } from "herdr";
import type { GitInfo } from "./git.js";
import type { Priority } from "./labels.js";
import { place, spaceLocations, spaceTree } from "./tree.js";
import type { PlacedRow, SpaceRow } from "./tree.js";

const tab = (id: string, extra: Partial<TabInfo> = {}) => ({ id, name: "1", named: false, active: true, ...extra }) as TabInfo;
const space = (id: string, extra: Partial<SpaceInfo> = {}) => ({ id, name: id, machine: null, folder: "", tabs: [], ...extra }) as SpaceInfo;
const pane = (terminal: string | null, tabId: string, extra: Partial<PaneInfo> = {}) =>
  ({ pane: "p-" + terminal, terminal, tab: tabId, title: "", name: null, cwd: null, focused: false, program: null, ...extra }) as PaneInfo;

describe("place and spaceLocations", () => {
  const s1 = space("s1", { folder: "/made", tabs: [tab("t1"), tab("t2")] });
  const s2 = space("srv/s2", { machine: "srv", folder: "/home", tabs: [tab("srv/t3")] });
  const ps = [pane("k1", "t2", { cwd: "/second" }), pane("k2", "t1", { cwd: "/first" }), pane("k3", "srv/t3")];

  test("take the first live folder in pane order, else where the space was made", () => {
    expect(place(s1, ps)).toBe("/second");
    expect(place(s2, ps)).toBe("/home");
    const { spaceByTab, locations } = spaceLocations([s1, s2], ps);
    expect(locations).toEqual([
      { machine: null, cwd: "/second", key: JSON.stringify([null, "/second"]) },
      { machine: "srv", cwd: "/home", key: JSON.stringify(["srv", "/home"]) },
    ]);
    expect([...spaceByTab]).toEqual([["t1", "s1"], ["t2", "s1"], ["srv/t3", "srv/s2"]]);
  });
});

describe("spaceTree", () => {
  const git = (repo: string, linked = false) => ({ name: repo, branch: "main", ahead: 0, behind: 0, repo, linked }) as GitInfo;
  const row = (id: string, g: GitInfo | null = null, machine: string | null = null): SpaceRow =>
    ({ w: space(id, { machine }), i: 0, g });
  const shape = (rows: PlacedRow[]) => rows.map(r => [r.w.id, r.tree]);
  const tree = (list: SpaceRow[], priorities: Record<string, Priority> = {}, parentIds: Record<string, string> = {}) =>
    spaceTree(list, priorities, parentIds);

  test("puts a worktree under the first space on its repo's main checkout", () => {
    const { rows, parents } = tree([row("main", git("A")), row("other"), row("main2", git("A")), row("wt", git("A", true))]);
    expect(shape(rows)).toEqual([["main", 0], ["wt", 1], ["other", 0], ["main2", 0]]);
    expect(rows[1].kin).toBe(true);
    expect(parents).toEqual({ wt: "main" });
  });

  test("puts a space under the one its terminals name, before its main checkout", () => {
    const { rows, parents } = tree([row("a", git("A")), row("b", git("B")), row("c", git("A", true)), row("d", null)],
      {}, { c: "b", d: "c" });
    expect(shape(rows)).toEqual([["a", 0], ["b", 0], ["c", 1], ["d", 2]]);
    expect(rows.map(r => r.kin)).toEqual([false, false, false, false]);
    expect(parents).toEqual({ c: "b", d: "c" });
  });

  test("looks the named parent up on the space's own machine", () => {
    const { parents } = tree([row("x"), row("srv/x", null, "srv"), row("srv/y", null, "srv")], {}, { "srv/y": "x" });
    expect(parents).toEqual({ "srv/y": "srv/x" });
  });

  test("lets a space with a priority other than its parent's leave the group", () => {
    const list = [row("main", git("A")), row("wt1", git("A", true)), row("wt2", git("A", true))];
    expect(shape(tree(list, { wt1: "P1" }).rows)).toEqual([["wt1", 0], ["main", 0], ["wt2", 1]]);
    expect(shape(tree(list, { main: "P2", wt1: "P2" }).rows)).toEqual([["main", 0], ["wt1", 1], ["wt2", 1]]);
  });

  test("sorts each machine's groups by priority within the places that machine had", () => {
    const list = [row("l1"), row("r1", null, "srv"), row("l2"), row("r2", null, "srv"), row("l3"), row("l3wt", null)];
    const { rows } = tree(list, { l2: "P1", r2: "P2", l3: "P3" }, { l3wt: "l3" });
    expect(shape(rows)).toEqual([["l2", 0], ["r2", 0], ["l3", 0], ["l3wt", 1], ["r1", 0], ["l1", 0]]);
  });

  test("keeps the order of groups with the same priority", () => {
    const { rows } = tree([row("a"), row("b"), row("c")], { b: "P1" });
    expect(shape(rows)).toEqual([["b", 0], ["a", 0], ["c", 0]]);
  });

  test("makes the first of spaces that name each other in a loop a top", () => {
    const { rows, parents } = tree([row("a"), row("b")], {}, { a: "b", b: "a" });
    expect(shape(rows)).toEqual([["a", 0], ["b", 1]]);
    expect(parents).toEqual({ b: "a" });
    expect(tree([row("a")], {}, { a: "a" }).parents).toEqual({});
  });

  test("keeps a space under a loop under it, whatever the order of the list", () => {
    const named = { r: "a", a: "b", b: "a" };
    const before = tree([row("r"), row("a"), row("b")], {}, named);
    expect(before.parents).toEqual({ r: "a", b: "a" });
    expect(shape(before.rows)).toEqual([["a", 0], ["r", 1], ["b", 1]]);
    expect(tree([row("a"), row("b"), row("r")], {}, named).parents).toEqual({ r: "a", b: "a" });
  });
});
