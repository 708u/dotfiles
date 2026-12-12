import { expect, test } from "bun:test";
import { PUMP_MS, startExport } from "./exporter.js";
import type { ExportDeps } from "./exporter.js";
import type { Live } from "./writer.js";

// Records where each file call starts: Herdr ties a host call to the view running when it is made.
function setup(checking = false) {
  const state = {
    focusedPane: "n1",
    files: new Map<string, string>(),
    scope: "none",
    calls: [] as string[],
    timers: [] as { ms: number; tick: () => void }[],
  };
  const live: Live = {
    home: () => "/Users/u",
    theme: () => ({ background: "#000000" }),
    panes: () => [{ pane: "n1" }],
    spaces: () => [],
    terminals: () => [],
    agents: () => [],
    focused: () => ({ pane: state.focusedPane }),
    settings: () => ({ zoom: 1 }),
    keys: () => [],
    layout: () => ({ id: "root" }),
    layoutOptions: () => ({}),
    machines: () => [],
    updates: () => ({ mode: "off" }),
    window: () => ({ visible: true }),
  };
  const deps: ExportDeps = {
    live,
    appHome: () => "/h",
    checking: () => checking,
    readTextFile: async (path) => {
      state.calls.push("read@" + state.scope);
      return state.files.get(path) ?? null;
    },
    writeTextFile: async (path, text, expected) => {
      state.calls.push("write@" + state.scope);
      if ((state.files.get(path) ?? null) !== expected) throw new Error("stale");
      state.files.set(path, text);
      return null;
    },
    log: () => {},
    every: (ms, tick) => {
      state.timers.push({ ms, tick });
    },
  };
  const exporter = startExport(deps);
  const tick = async (n = 1) => {
    for (let i = 0; i < n; i++) {
      state.scope = "timer";
      state.timers[0]!.tick();
      state.scope = "none";
      await settle();
    }
  };
  const render = () => {
    state.scope = "render";
    exporter!.render();
    state.scope = "none";
  };
  const written = () => JSON.parse(state.files.get("/h/data/xr-export.json") ?? "null");
  return { state, exporter, tick, render, written };
}

const settle = () => new Promise((r) => setTimeout(r, 2));

test("file calls start only inside the view's own timer, never from render", async () => {
  const { state, tick, render, written } = setup();
  expect(state.timers.map((t) => t.ms)).toEqual([PUMP_MS]);
  render();
  await settle();
  expect(state.calls).toEqual([]);
  await tick(3);
  expect(written().focused).toEqual({ pane: "n1" });
  expect(state.calls.length).toBeGreaterThan(0);
  expect(state.calls.every((c) => c.endsWith("@timer"))).toBe(true);
});

test("the timer picks up changes that arrive without a render", async () => {
  const { state, tick, render, written } = setup();
  render();
  await tick(3);
  state.focusedPane = "n2";
  await tick(6);
  expect(written().focused).toEqual({ pane: "n2" });
});

test("nothing is written or scheduled during herdr-app check", async () => {
  const { state, exporter } = setup(true);
  expect(exporter).toBe(null);
  await settle();
  expect(state.files.size).toBe(0);
  expect(state.timers.length).toBe(0);
});
