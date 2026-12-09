import { describe, expect, test } from "bun:test";
import type { PaneInfo, Program, SpaceInfo, TabInfo } from "herdr";
import { claudeTokens, localSpaceId, priorityRank, spaceParent, spacePriority, spaceTerminals, spaceTopics, validPriority } from "./labels.js";
import type { CoreTerminal, Theme } from "./rows.js";

const tab = (id: string, extra: Partial<TabInfo> = {}) => ({ id, name: "1", named: false, active: true, ...extra }) as TabInfo;
const space = (id: string, extra: Partial<SpaceInfo> = {}) => ({ id, name: id, machine: null, folder: "", tabs: [], ...extra }) as SpaceInfo;
const pane = (terminal: string | null, tabId: string, extra: Partial<PaneInfo> = {}) =>
  ({ pane: "p-" + terminal, terminal, tab: tabId, title: "", name: null, cwd: null, focused: false, program: null, ...extra }) as PaneInfo;
const terminal = (address: string, labels: Record<string, string> = {}) => ({ address, labels }) as CoreTerminal;
const program = (key: string, name: string, extra: Partial<Program> = {}) => ({ key, name, shell: false, agent: false, ...extra }) as Program;

describe("priorities", () => {
  test("accepts only P1, P2 and P3", () => {
    expect(["P1", "P2", "P3"].map(validPriority)).toEqual(["P1", "P2", "P3"]);
    expect(["P4", "p1", "", "toString", 1, null].map(validPriority)).toEqual([null, null, null, null, null, null]);
  });

  test("ranks P1 first and no priority last", () => {
    expect(["P1", "P2", "P3", null].map(p => priorityRank(validPriority(p)))).toEqual([0, 1, 2, 3]);
  });
});

describe("localSpaceId", () => {
  test("drops the machine prefix of a remote space's id", () => {
    expect(localSpaceId(space("srv/s1", { machine: "srv" }))).toBe("s1");
    expect(localSpaceId(space("s1"))).toBe("s1");
  });
});

describe("spaceTerminals", () => {
  test("takes its panes' terminals, prefixed with the machine, and those labelled for it there", () => {
    const s = space("srv/s1", { machine: "srv", tabs: [tab("srv/t1")] });
    const ps = [pane("k1", "srv/t1"), pane("srv/k2", "srv/t1"), pane("k3", "srv/other"), pane(null, "srv/t1")];
    const all = [
      terminal("srv/k4", { "herdr.space": "s1" }),
      terminal("k5", { "herdr.space": "s1" }),
      terminal("other/k6", { "herdr.space": "s1" }),
      terminal("srv/k1", { "herdr.space": "s1" }),
    ];
    expect(spaceTerminals(s, ps, all)).toEqual(["srv/k1", "srv/k2", "srv/k4"]);
  });

  test("takes only this computer's labelled terminals for a local space", () => {
    const s = space("s1", { tabs: [tab("t1")] });
    const all = [terminal("k5", { "herdr.space": "s1" }), terminal("srv/k6", { "herdr.space": "s1" })];
    expect(spaceTerminals(s, [pane("k1", "t1")], all)).toEqual(["k1", "k5"]);
  });
});

describe("spacePriority and spaceParent", () => {
  const s = space("s1", { tabs: [tab("t1")] });
  const ps = [pane("k1", "t1"), pane("k2", "t1")];

  test("takes the highest valid priority among its terminals", () => {
    const all = [terminal("k1", { "space.priority": "P3" }), terminal("k2", { "space.priority": "P9" }),
      terminal("k3", { "herdr.space": "s1", "space.priority": "P2" })];
    expect(spacePriority(s, ps, all)).toBe("P2");
    expect(spacePriority(s, ps, [])).toBeNull();
  });

  test("takes the first parent its terminals name", () => {
    const all = [terminal("k1", { "space.parent": "" }), terminal("k2", { "space.parent": "main" }),
      terminal("k3", { "herdr.space": "s1", "space.parent": "other" })];
    expect(spaceParent(s, ps, all)).toBe("main");
    expect(spaceParent(s, ps, [])).toBeNull();
  });
});

describe("spaceTopics", () => {
  const claude = program("claude", "Claude Code", { agent: true });
  const shell = program("shell", "zsh", { shell: true });
  const topic = (t: TabInfo, ps: PaneInfo[]) => spaceTopics([space("s1", { tabs: [tab("other", { active: false, named: true, name: "x" }), t] })], ps).s1;

  test("prefers the pane's name, then a name someone gave the tab, then the title", () => {
    const title = { title: "✳ Fix the flaky test", program: claude };
    expect(topic(tab("t1", { named: true, name: "review" }), [pane("k1", "t1", { ...title, name: "pairing" })])).toBe("pairing");
    expect(topic(tab("t1", { named: true, name: "review" }), [pane("k1", "t1", title)])).toBe("review");
    expect(topic(tab("t1"), [pane("k1", "t1", title)])).toBe("Fix the flaky test");
  });

  test("skips a title that only names the program, a path or user@host", () => {
    for (const title of ["Claude Code", "claude", "k1", "~/src/dotfiles", "/tmp", "me@host: ~"]) {
      expect(topic(tab("t1", { name: "work" }), [pane("k1", "t1", { title, program: claude })])).toBe("work");
    }
  });

  test("gives no topic for a tab known only by its position", () => {
    expect(spaceTopics([space("s1", { tabs: [tab("t1", { name: "2" })] })], [pane("k1", "t1", { title: "~" })])).toEqual({});
  });

  test("reads the tab's agent pane, else its focused pane, else its first terminal", () => {
    const focusedShell = pane("k1", "t1", { title: "vim notes", program: shell, focused: true });
    const agent = pane("k2", "t1", { title: "✳ Agent work", program: claude });
    expect(topic(tab("t1"), [focusedShell, agent])).toBe("Agent work");
    expect(topic(tab("t1"), [pane(null, "t1", { title: "a mod" }), pane("k1", "t1", { title: "first" }),
      pane("k2", "t1", { title: "second", focused: true })])).toBe("second");
    expect(topic(tab("t1"), [pane(null, "t1", { title: "a mod" }), pane("k1", "t1", { title: "first" })])).toBe("first");
  });
});

describe("claudeTokens", () => {
  const t = { muted: "#111111", dim: "#222222" } as Theme;
  const texts = (labels: Record<string, string>) => claudeTokens(t, labels).map(token => token.text);

  test("lists model, effort, context, subagents and branch, with only the branch able to shrink", () => {
    expect(claudeTokens(t, { "cc.branch": "feat/x", "cc.subagents": "2", "cc.ctx": "42", "cc.effort": "high", "cc.model": "Opus 4.5" })).toEqual([
      { text: "Opus 4.5", color: "#c678dd", fixed: true },
      { text: "high", color: "#e5c07b", fixed: true },
      { text: "ctx 42%", color: "#e5c07b", fixed: true },
      { text: "subagents 2", color: "#61afef", fixed: true },
      { text: "feat/x", color: "#222222" },
    ]);
  });

  test("drops what is missing or not a number", () => {
    expect(texts({})).toEqual([]);
    expect(texts({ "cc.ctx": "", "cc.subagents": "0", "cc.branch": "" })).toEqual([]);
    expect(texts({ "cc.ctx": "n/a", "cc.subagents": "x" })).toEqual([]);
    expect(texts({ "cc.ctx": "0" })).toEqual(["ctx 0%"]);
  });

  test("colors an unknown model or effort with the theme", () => {
    expect(claudeTokens(t, { "cc.model": "gpt", "cc.effort": "low" }).map(token => token.color)).toEqual(["#111111", "#222222"]);
  });

  test("turns the context yellow above 30 % and red above 50 %", () => {
    expect(["30", "31", "50", "51"].map(ctx => claudeTokens(t, { "cc.ctx": ctx })[0].color)).toEqual(["#98c379", "#e5c07b", "#e5c07b", "#e06c75"]);
  });
});
