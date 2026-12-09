import { describe, expect, test } from "bun:test";
import type { Status } from "herdr";
import { listRows } from "./rows.js";

const unit = (name: string, ...statuses: (Status | null)[]) => ({
  tabs: [{ name }],
  shown: statuses.map((status) => ({ status })),
});
const names = (rows: ReturnType<typeof listRows<{ name: string }, { status: Status | null }>>) =>
  rows.map((r) => (r.kind === "ctx" ? r.name : r.kind === "earlier" ? `earlier ${r.count}` : r.kind === "space" ? `space ${r.machine}` : r.kind));

describe("listRows", () => {
  test("lists spaces with an agent first, blocked ones ahead, otherwise in order", () => {
    const rows = listRows([unit("idle", "idle"), unit("blocked", null, "blocked"), unit("working", "working")], false, []);
    expect(names(rows)).toEqual(["blocked", "idle", "working", "new", "space null"]);
  });

  test("folds quiet spaces into earlier, counting each space shown", () => {
    const rows = listRows([unit("busy", "done"), unit("q1", null, null), unit("q2", null)], false, []);
    expect(names(rows)).toEqual(["busy", "earlier 3", "new", "space null"]);
  });

  test("lists quiet spaces after earlier when open", () => {
    const rows = listRows([unit("q1", null), unit("busy", "working")], true, []);
    expect(names(rows)).toEqual(["busy", "earlier 1", "q1", "new", "space null"]);
  });

  test("has no earlier row without quiet spaces", () => {
    expect(names(listRows([], true, []))).toEqual(["new", "space null"]);
  });

  test("ends with a new space row for each connected machine", () => {
    expect(names(listRows([], false, ["mini", "server"]))).toEqual(["new", "space null", "space mini", "space server"]);
  });
});
