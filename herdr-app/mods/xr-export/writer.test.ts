import { expect, test } from "bun:test";
import { ExportWriter, KEYS, STALL_MS, snapshotText, utf8Length } from "./writer.js";
import type { Live } from "./writer.js";

function fakeHerdr(overrides: Record<string, unknown> = {}): Live {
  const values: Record<string, unknown> = {
    home: "/Users/u", theme: { background: "#000000" }, panes: [{ pane: "n1" }], spaces: [], terminals: [],
    agents: [], focused: null, settings: { zoom: 1 }, keys: [], layout: { id: "root" }, layoutOptions: {},
    machines: [{ name: null, layout: "ready" }], updates: { mode: "off" }, window: { visible: true },
    ...overrides,
  };
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, () => v])) as Live;
}

function fakeFiles(initial: string | null = null) {
  const state = {
    content: initial,
    writes: [] as string[],
    failNext: null as string | null,
    hang: false,
    clock: 0,
    logs: [] as string[],
  };
  const io = {
    readTextFile: async () => state.content,
    writeTextFile: (_path: string, text: string, expected: string | null) => {
      if (state.hang) return new Promise<null>(() => {});
      if (state.failNext) {
        const e = state.failNext;
        state.failNext = null;
        return Promise.reject(new Error(e));
      }
      if (state.content !== expected) return Promise.reject(new Error("The file changed outside Herdr."));
      state.content = text;
      state.writes.push(text);
      return Promise.resolve(null);
    },
    log: (m: string) => state.logs.push(m),
  };
  return { state, io };
}

const settle = () => new Promise((r) => setTimeout(r, 1));

async function pumpUntilIdle(w: ExportWriter, times = 6) {
  for (let i = 0; i < times; i++) {
    w.pump();
    await settle();
  }
}

function writer(initial: string | null = null) {
  const files = fakeFiles(initial);
  const w = new ExportWriter("/h/data/xr-export.json", files.io, () => files.state.clock);
  return { w, files };
}

test("writes only when the text changes", async () => {
  const { w, files } = writer();
  w.offer("a\n");
  await pumpUntilIdle(w);
  w.offer("a\n");
  await pumpUntilIdle(w);
  w.offer("b\n");
  await pumpUntilIdle(w);
  expect(files.state.writes).toEqual(["a\n", "b\n"]);
});

test("does not rewrite what is already on disk from an earlier run", async () => {
  const { w, files } = writer("a\n");
  w.offer("a\n");
  await pumpUntilIdle(w);
  expect(files.state.writes).toEqual([]);
});

test("re-reads and retries when the file changed underneath", async () => {
  const { w, files } = writer();
  w.offer("a\n");
  await pumpUntilIdle(w);
  files.state.content = "someone else\n";
  w.offer("b\n");
  await pumpUntilIdle(w);
  expect(files.state.content).toBe("b\n");
  expect(files.state.writes).toEqual(["a\n", "b\n"]);
});

test("a write that fails for another reason is not retried until the text changes", async () => {
  const { w, files } = writer();
  let attempts = 0;
  const write = files.io.writeTextFile;
  files.io.writeTextFile = (p, t, e) => {
    attempts++;
    return write(p, t, e);
  };
  await pumpUntilIdle(w);
  files.state.failNext = "Text file exceeds 1 MiB";
  w.offer("huge\n");
  await pumpUntilIdle(w, 10);
  expect(attempts).toBe(1);
  expect(files.state.logs.some((m) => m.includes("exceeds"))).toBe(true);
  w.offer("small\n");
  await pumpUntilIdle(w);
  expect(files.state.writes).toEqual(["small\n"]);
});

test("only the latest of several offers between pumps is written", async () => {
  const { w, files } = writer();
  await pumpUntilIdle(w);
  w.offer("1\n");
  w.offer("2\n");
  w.offer("3\n");
  await pumpUntilIdle(w);
  expect(files.state.writes).toEqual(["3\n"]);
});

test("a write that never settles is given up after the stall limit and the writer recovers", async () => {
  const { w, files } = writer();
  await pumpUntilIdle(w);
  files.state.hang = true;
  w.offer("a\n");
  await pumpUntilIdle(w);
  expect(files.state.writes).toEqual([]);
  files.state.clock += STALL_MS - 1;
  await pumpUntilIdle(w);
  expect(files.state.writes).toEqual([]);
  files.state.hang = false;
  files.state.clock += 1;
  await pumpUntilIdle(w);
  expect(files.state.writes).toEqual(["a\n"]);
  expect(files.state.logs.some((m) => m.includes("did not finish"))).toBe(true);
});

test("a late answer to an abandoned write is ignored", async () => {
  const { w, files } = writer();
  await pumpUntilIdle(w);
  let release!: () => void;
  const original = files.io.writeTextFile;
  files.io.writeTextFile = (_p, text) =>
    new Promise<null>((r) => {
      release = () => {
        files.state.content = text;
        r(null);
      };
    });
  w.offer("slow\n");
  await pumpUntilIdle(w);
  files.state.clock += STALL_MS;
  w.pump();
  release();
  files.io.writeTextFile = original;
  await settle();
  expect(w.onDisk).toBe(null);
  await pumpUntilIdle(w);
  expect(w.onDisk).toBe("slow\n");
});

test("the snapshot lists the herdr values in the spec's order on one line", () => {
  const text = snapshotText(fakeHerdr());
  expect(text.endsWith("\n")).toBe(true);
  expect(text.slice(0, -1).includes("\n")).toBe(false);
  expect(Object.keys(JSON.parse(text))).toEqual([
    "version", "home", "theme", "panes", "spaces", "terminals", "agents", "focused",
    "settings", "keys", "layout", "layoutOptions", "machines", "updates", "window",
  ]);
  expect(JSON.parse(text).version).toBe(1);
  expect(JSON.parse(text).dropped).toBe(undefined);
});

test("over the size limit, the largest values are left out and named in dropped", () => {
  const big = Array.from({ length: 50 }, (_, i) => ({ address: "t" + i, title: "x".repeat(40) }));
  const notes = { notes: "y".repeat(1500) };
  const full = snapshotText(fakeHerdr({ terminals: big, updates: notes }));
  const limit = utf8Length(full) - 100;
  const text = snapshotText(fakeHerdr({ terminals: big, updates: notes }), limit);
  const parsed = JSON.parse(text);
  expect(utf8Length(text)).toBeLessThanOrEqual(limit);
  expect(parsed.dropped).toEqual(["terminals"]);
  expect(parsed.terminals).toBe(undefined);
  expect(parsed.updates).toEqual(notes);
  const tighter = JSON.parse(snapshotText(fakeHerdr({ terminals: big, updates: notes }), 400));
  expect(tighter.dropped.slice(0, 2)).toEqual(["terminals", "updates"]);
});

test("utf8Length counts bytes as UTF-8 encodes them", () => {
  for (const s of ["abc", "ペイン", "é", "😀x", ""]) expect(utf8Length(s)).toBe(new TextEncoder().encode(s).length);
  expect(KEYS.length).toBe(14);
});
