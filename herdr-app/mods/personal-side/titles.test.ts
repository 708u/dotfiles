import { describe, expect, test } from "bun:test";
import type { AgentInfo, PaneInfo, Program, SpaceInfo, TabInfo } from "herdr";
import { age, labelsFor } from "./titles.js";

const tab = (id: string, extra: Partial<TabInfo> = {}) => ({ id, name: "1", named: false, active: true, ...extra }) as TabInfo;
const space = (id: string, extra: Partial<SpaceInfo> = {}) => ({ id, name: id, machine: null, folder: "", tabs: [], ...extra }) as SpaceInfo;
const pane = (terminal: string | null, tabId: string, extra: Partial<PaneInfo> = {}) =>
  ({ pane: "p-" + terminal, terminal, tab: tabId, title: "", name: null, cwd: null, focused: false, program: null, ...extra }) as PaneInfo;
const claude = { key: "claude", name: "Claude Code", agent: true } as Program;
const agent = (address: string, tabId: string, extra: Partial<AgentInfo> = {}) =>
  ({ address, tab: tabId, space_name: "dotfiles", title: "", program: claude, ...extra }) as AgentInfo;
const labels = (list: AgentInfo[], ps: PaneInfo[], tabs: TabInfo[]) =>
  Object.fromEntries([...labelsFor(list, ps, [space("s1", { tabs })])].map(([address, l]) => [address, [l.label, l.detail]]));

describe("labelsFor", () => {
  const working = { title: "✳ Fix the flaky test", program: claude };

  test("uses a name someone gave the tab, unless it is the program's name", () => {
    expect(labels([agent("a", "t1")], [pane("k1", "t1", working)], [tab("t1", { named: true, name: "review" })]))
      .toEqual({ a: ["review", "review"] });
    expect(labels([agent("a", "t1")], [pane("k1", "t1", working)], [tab("t1", { named: true, name: "Claude Code" })]))
      .toEqual({ a: ["Fix the flaky test", "Fix the flaky test"] });
  });

  test("uses the cleaned title of a tab nobody named", () => {
    expect(labels([agent("a", "t1")], [pane("k1", "t1", working)], [tab("t1", { name: "2" })]))
      .toEqual({ a: ["Fix the flaky test", "Fix the flaky test"] });
  });

  test("gives a tab known by its position no detail, unless two in a space would look alike", () => {
    const path = { title: "~/src", program: claude };
    expect(labels([agent("a", "t1")], [pane("k1", "t1", path)], [tab("t1", { name: "1" })])).toEqual({ a: ["1", null] });
    expect(labels([agent("a", "t1"), agent("b", "t2")], [pane("k1", "t1", path), pane("k2", "t2", path)],
      [tab("t1", { name: "1" }), tab("t2", { name: "2" })])).toEqual({ a: ["1", "1"], b: ["2", "2"] });
  });

  test("labels each of several agents in one tab by its own title", () => {
    const list = [agent("a", "t1", { title: "✳ Task A" }), agent("b", "t1", { title: "✳ Task B" })];
    expect(labels(list, [pane("k1", "t1", working)], [tab("t1", { named: true, name: "work" })]))
      .toEqual({ a: ["Task A", "Task A"], b: ["Task B", "Task B"] });
  });

  test("falls back to the agent's title, then its program, without a tab", () => {
    expect(labels([agent("a", "gone", { title: "raw title" }), agent("b", "gone")], [], [])).toEqual({
      a: ["raw title", "raw title"],
      b: ["Claude Code", "Claude Code"],
    });
  });
});

describe("age", () => {
  test("shows minutes under an hour, hours under a day, then days", () => {
    const minute = 60000;
    expect([minute - 1, minute, 59 * minute, 60 * minute, 24 * 60 * minute - 1, 24 * 60 * minute].map(age))
      .toEqual(["<1m", "1m", "59m", "1h", "23h", "1d"]);
  });
});
