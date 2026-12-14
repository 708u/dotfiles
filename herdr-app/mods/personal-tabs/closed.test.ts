import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PaneInfo, SpaceInfo, TabInfo } from "herdr";
import { argvOf, diff, parseStack, push, restoreOf, snapshot } from "./closed.js";
import type { Closed, Labels, PaneSnap, SpaceSnap, TabSnap } from "./closed.js";

const tab = (id: string, name = "1", named = false) => ({ id, name, named }) as TabInfo;
const space = (id: string, tabs: TabInfo[], extra: Partial<SpaceInfo> = {}) =>
  ({ id, name: "repo", named: false, machine: null, folder: "/home/repo", tabs, ...extra }) as SpaceInfo;
const pane = (p: string, t: string, terminal: string | null, cwd: string | null = "/home/repo") =>
  ({ pane: p, tab: t, terminal, cwd }) as PaneInfo;
const none = (): Labels | null => null;
const tabSnap = (name: string | null, panes: PaneSnap[]): TabSnap => ({ id: "t1", name, panes });

describe("snapshot", () => {
  test("keeps names only when someone gave them", () => {
    const s = snapshot([space("s1", [tab("t1"), tab("t2", "fix", true)], { name: "work", named: true })], [], none, []);
    expect(s[0].name).toBe("work");
    expect(s[0].tabs.map((t) => t.name)).toEqual([null, "fix"]);
  });

  test("reads the session labels of each terminal pane and skips mod panes", () => {
    const labels = (t: string): Labels | null => (t === "k1" ? { session: "abc", transcript: "/h/.claude/projects/x/abc.jsonl" } : null);
    const s = snapshot([space("s1", [tab("t1")])], [pane("p1", "t1", "k1"), pane("p2", "t1", null)], labels, []);
    expect(s[0].tabs[0].panes).toEqual([{ pane: "p1", cwd: "/home/repo", session: "abc", transcript: "/h/.claude/projects/x/abc.jsonl", sessionCwd: "/home/repo" }]);
  });

  test("keeps the session a pane last showed after its labels are cleared", () => {
    const first = snapshot([space("s1", [tab("t1")])], [pane("p1", "t1", "k1")], () => ({ session: "abc", transcript: "/tr" }), []);
    const next = snapshot([space("s1", [tab("t1")])], [pane("p1", "t1", "k1", null)], none, first);
    expect(next[0].tabs[0].panes[0]).toEqual({ pane: "p1", cwd: "/home/repo", session: "abc", transcript: "/tr", sessionCwd: "/home/repo" });
  });

  test("keeps the folder a session started in after the shell moves", () => {
    const first = snapshot([space("s1", [tab("t1")])], [pane("p1", "t1", "k1", "/repo")], () => ({ session: "abc", transcript: "/tr" }), []);
    const next = snapshot([space("s1", [tab("t1")])], [pane("p1", "t1", "k1", "/elsewhere")], none, first);
    expect(next[0].tabs[0].panes[0].cwd).toBe("/elsewhere");
    expect(next[0].tabs[0].panes[0].sessionCwd).toBe("/repo");
    expect(restoreOf(next[0].tabs[0], "/f").cwd).toBe("/repo");
  });

  test("takes the folder of a newer session", () => {
    const first = snapshot([space("s1", [tab("t1")])], [pane("p1", "t1", "k1", "/a")], () => ({ session: "old", transcript: "/old" }), []);
    const next = snapshot([space("s1", [tab("t1")])], [pane("p1", "t1", "k1", "/b")], () => ({ session: "new", transcript: "/new" }), first);
    expect(next[0].tabs[0].panes[0].sessionCwd).toBe("/b");
  });

  test("takes a newer session over the remembered one", () => {
    const first = snapshot([space("s1", [tab("t1")])], [pane("p1", "t1", "k1")], () => ({ session: "old", transcript: "/old" }), []);
    const next = snapshot([space("s1", [tab("t1")])], [pane("p1", "t1", "k1")], () => ({ session: "new", transcript: "/new" }), first);
    expect(next[0].tabs[0].panes[0].session).toBe("new");
    expect(next[0].tabs[0].panes[0].transcript).toBe("/new");
  });

  test("passes the space's machine to the label lookup", () => {
    const seen: (string | null)[] = [];
    snapshot([space("srv/s1", [tab("srv/t1")], { machine: "srv" })], [pane("srv/p1", "srv/t1", "k1")], (_t, m) => { seen.push(m); return null; }, []);
    expect(seen).toEqual(["srv"]);
  });
});

describe("restoreOf", () => {
  test("prefers the pane that ran a session", () => {
    const r = restoreOf(tabSnap(null, [
      { pane: "p1", cwd: "/a", session: null, transcript: null, sessionCwd: null },
      { pane: "p2", cwd: "/b", session: "abc", transcript: "/tr", sessionCwd: "/b" },
    ]), "/home/repo");
    expect(r).toEqual({ name: null, cwd: "/b", session: "abc", transcript: "/tr" });
  });

  test("falls back to the first folder, then the space's folder", () => {
    expect(restoreOf(tabSnap("x", [{ pane: "p1", cwd: "/a", session: null, transcript: null, sessionCwd: null }]), "/f").cwd).toBe("/a");
    expect(restoreOf(tabSnap("x", []), "/f").cwd).toBe("/f");
    expect(restoreOf(tabSnap("x", []), "").cwd).toBeNull();
  });
});

describe("diff", () => {
  const snap = (spaces: [string, string[]][], machine: string | null = null): SpaceSnap[] =>
    spaces.map(([id, tabs]): SpaceSnap => ({ id, name: null, machine, folder: "/f", tabs: tabs.map((t): TabSnap => ({ id: t, name: null, panes: [] })) }));
  const ready = () => true;

  test("reports a closed tab of a space that is still open", () => {
    const { closed } = diff(snap([["s1", ["t1", "t2"]]]), snap([["s1", ["t1"]]]), ready);
    expect(closed).toEqual([{ kind: "tab", space: "s1", machine: null, tab: { name: null, cwd: "/f", session: null, transcript: null } }]);
  });

  test("reports a closed space once, with all its tabs", () => {
    const { closed } = diff(snap([["s1", ["t1", "t2"]], ["s2", ["t3"]]]), snap([["s2", ["t3"]]]), ready);
    expect(closed).toHaveLength(1);
    expect(closed[0]).toMatchObject({ kind: "space", machine: null, folder: "/f" });
    expect(closed[0].kind === "space" && closed[0].tabs).toHaveLength(2);
  });

  test("carries over the spaces of a machine that is not ready", () => {
    const prev = snap([["srv/s1", ["srv/t1"]]], "srv");
    const { closed, kept } = diff(prev, [], (m) => m !== "srv");
    expect(closed).toEqual([]);
    expect(kept).toEqual(prev);
  });

  test("reports nothing when nothing closed", () => {
    expect(diff(snap([["s1", ["t1"]]]), snap([["s1", ["t1", "t2"]]]), ready).closed).toEqual([]);
  });
});

describe("stack", () => {
  test("keeps the latest twenty", () => {
    const entry = (i: number): Closed => ({ kind: "tab", space: "s" + i, machine: null, tab: { name: null, cwd: null, session: null, transcript: null } });
    const stack = push(Array.from({ length: 19 }, (_, i) => entry(i)), [entry(19), entry(20)]);
    expect(stack).toHaveLength(20);
    expect(stack[0]).toEqual(entry(1));
    expect(stack[19]).toEqual(entry(20));
  });

  test("reads a broken or missing value as empty", () => {
    expect(parseStack(null)).toEqual([]);
    expect(parseStack("{")).toEqual([]);
    expect(parseStack("{}")).toEqual([]);
  });
});

describe("argvOf", () => {
  let home: string;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "personal-tabs-resume-"));
    mkdirSync(join(home, "bin"));
    // Reports the account and arguments it was started with instead of starting Claude Code.
    writeFileSync(join(home, "bin", "claude"), '#!/bin/sh\nprintf "%s|%s" "$CLAUDE_CONFIG_DIR" "$*"\n');
    chmodSync(join(home, "bin", "claude"), 0o755);
  });

  afterEach(() => rmSync(home, { recursive: true, force: true }));

  function startedWith(transcript: string | null, env: Record<string, string> = {}): string {
    const argv = argvOf({ name: null, cwd: null, session: "abc", transcript })!;
    const base: Record<string, string | undefined> = { ...process.env, HOME: home, PATH: home + "/bin:" + process.env.PATH, ...env };
    if (!("CLAUDE_CONFIG_DIR" in env)) delete base.CLAUDE_CONFIG_DIR;
    return Bun.spawnSync(argv, { env: base }).stdout.toString();
  }

  test("starts nothing without a session", () => {
    expect(argvOf({ name: null, cwd: null, session: null, transcript: null })).toBeNull();
  });

  test("resumes the default account without CLAUDE_CONFIG_DIR", () => {
    expect(startedWith(home + "/.claude/projects/-a/abc.jsonl", { CLAUDE_CONFIG_DIR: "/other" })).toBe("|--resume abc");
  });

  test("resumes another account with its config folder", () => {
    expect(startedWith(home + "/.claude-account2/projects/-a/abc.jsonl")).toBe(home + "/.claude-account2|--resume abc");
  });

  test("uses the account claude-account chose when there is no transcript", () => {
    mkdirSync(join(home, ".local", "state"), { recursive: true });
    writeFileSync(join(home, ".local", "state", "claude-account"), ".claude-account2\n");
    expect(startedWith(null)).toBe(home + "/.claude-account2|--resume abc");
  });
});
