import { describe, expect, test } from "bun:test";
import type { PaneInfo, SpaceInfo } from "herdr";
import { agentStatus, boardKey, pickSource, sourceKey } from "./source.js";

const space = (id: string, active: boolean, tabs: [string, boolean][], machine: string | null = null) =>
  ({ id, active, machine, tabs: tabs.map(([tab, on]) => ({ id: tab, active: on })) }) as unknown as SpaceInfo;
const pane = (tab: string, terminal: string | null) => ({ pane: `p-${terminal}`, tab, terminal }) as unknown as PaneInfo;
const term = (address: string, labels: Record<string, string> = {}) => ({ address, labels });
const board = (path: string, rev: string) => ({ "focus.path": path, "focus.rev": rev });

describe("pickSource", () => {
  const spaces = [space("s1", true, [["tab1", false], ["tab2", true]]), space("s2", false, [["tab3", true]])];
  const panes = [pane("tab1", "t1"), pane("tab2", "t2"), pane("tab2", "t3"), pane("tab3", "t4")];
  const terminals = [term("t1", board("/b/1.json", "300")), term("t2", board("/b/2.json", "100")), term("t3", board("/b/3.json", "200")), term("t4", board("/b/4.json", "999"))];
  const pick = (focusedTerminal: string | null, extra: Partial<Parameters<typeof pickSource>[0]> = {}) =>
    pickSource({ props: null, spaces, panes, terminals, focused: focusedTerminal ? { terminal: focusedTerminal } : null, ...extra });

  test("the focused terminal's board wins", () => {
    expect(pick("t1")?.path).toBe("/b/1.json");
  });

  test("then the newest board in the active tab", () => {
    expect(pick(null)?.path).toBe("/b/3.json");
    expect(pick("t4")?.path).toBe("/b/3.json");
  });

  test("then the newest board in the space", () => {
    expect(pick(null, { panes: [pane("tab1", "t1"), pane("tab3", "t4")] })?.path).toBe("/b/1.json");
  });

  test("nothing when no terminal in the space has a board", () => {
    expect(pick(null, { terminals: [term("t4", board("/b/4.json", "1"))] })).toBeNull();
    expect(pick(null, { spaces: [] })).toBeNull();
  });

  test("props name a file and ignore the labels", () => {
    expect(pick("t1", { props: { file: "/x.json", on: "vps" } })).toEqual({ machine: "vps", path: "/x.json", rev: "", terminal: null as string | null });
    expect(pick("t1", { props: { file: "/x.json" } })?.machine).toBeNull();
  });

  test("remote terminals are matched by their machine-qualified address", () => {
    const remote = pickSource({
      props: null,
      spaces: [space("vps/s1", true, [["vps/tab1", true]], "vps")],
      panes: [pane("vps/tab1", "t7")],
      terminals: [term("t7", board("/local.json", "1")), term("vps/t7", board("/home/me/b.json", "5"))],
      focused: { terminal: "t7" },
    });
    expect(remote).toEqual({ machine: "vps", path: "/home/me/b.json", rev: "5", terminal: "vps/t7" });
  });
});

describe("agentStatus", () => {
  const local = { machine: null as string | null, path: "/b.json", rev: "1", terminal: "t1" };
  const remote = { machine: "vps", path: "/b.json", rev: "1", terminal: "vps/t7" };
  const spaces = [{ id: "s1", machine: null as string | null }, { id: "vps/s2", machine: "vps" }];

  test("finds the owner's agent on this machine", () => {
    expect(agentStatus(local, [{ address: "t2", space: "s1", status: "idle" }, { address: "t1", space: "s1", status: "working" }], spaces)).toBe("working");
  });

  test("qualifies a remote agent by its space's machine", () => {
    expect(agentStatus(remote, [{ address: "t7", space: "vps/s2", status: "blocked" }], spaces)).toBe("blocked");
    expect(agentStatus(remote, [{ address: "vps/t7", space: "vps/s2", status: "working" }], spaces)).toBe("working");
    expect(agentStatus(remote, [{ address: "t7", space: "s1", status: "working" }], spaces)).toBeNull();
  });

  test("is null without an owner terminal or a matching agent", () => {
    expect(agentStatus(null, [], spaces)).toBeNull();
    expect(agentStatus({ ...local, terminal: null }, [{ address: "t1", space: "s1", status: "working" }], spaces)).toBeNull();
    expect(agentStatus(local, [], spaces)).toBeNull();
  });
});

describe("keys", () => {
  test("a new rev reloads; only a new path or machine is another board", () => {
    const a = { machine: null as string | null, path: "/a", rev: "1", terminal: "t1" };
    const b = { ...a, rev: "2" };
    expect(sourceKey(a)).not.toBe(sourceKey(b));
    expect(boardKey(a)).toBe(boardKey(b));
    expect(boardKey({ ...a, machine: "vps" })).not.toBe(boardKey(a));
    expect(sourceKey(null)).toBeNull();
  });
});
