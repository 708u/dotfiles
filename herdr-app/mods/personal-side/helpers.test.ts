import { describe, expect, test } from "bun:test";
import type { Status } from "herdr";
import { helperTrees } from "./helpers.js";
import type { Helper } from "./helpers.js";
import type { CoreTerminal } from "./rows.js";

const terminal = (address: string, parent: string, status: string, state = "live") => ({ address, parent, status, state }) as CoreTerminal;

describe("helperTrees", () => {
  const all = [
    terminal("h1", "agent", "working"),
    terminal("h2", "agent", "done"),
    terminal("h3", "agent", "idle", "exited"),
    terminal("h1a", "h1", "idle"),
    terminal("h2a", "h2", "error"),
  ];
  const shape = (trees: Map<string, Helper[]>, agent: string) => trees.get(agent).map(h => [h.terminal.address, h.status, h.lines.join("")]);

  test("lists live helpers depth first, with the lines that join them to the agent", () => {
    const trees = helperTrees(all, new Map(), ["agent", "lone"]);
    expect(shape(trees, "agent")).toEqual([
      ["h1", "working", "├"],
      ["h1a", "idle", "│└"],
      ["h2", "idle", "└"],
      ["h2a", "blocked", "└"],
    ]);
    expect(trees.get("agent")[3].lines).toEqual(["", "└"]);
    expect(trees.get("lone")).toEqual([]);
  });

  test("takes the status the Agents list shows over the core's", () => {
    const trees = helperTrees(all, new Map<string, Status>([["h2", "blocked"]]), ["agent"]);
    expect(shape(trees, "agent")[2]).toEqual(["h2", "blocked", "└"]);
  });
});
