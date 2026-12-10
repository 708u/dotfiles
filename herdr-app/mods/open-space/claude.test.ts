import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CLAUDE_SCRIPT } from "./claude.js";

let home: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "open-space-claude-"));
  mkdirSync(join(home, "bin"));
  // Reports the account it was started with instead of starting Claude Code.
  writeFileSync(join(home, "bin", "claude"), '#!/bin/sh\nprintf %s "$CLAUDE_CONFIG_DIR"\n');
  chmodSync(join(home, "bin", "claude"), 0o755);
});

afterEach(() => rmSync(home, { recursive: true, force: true }));

function startedWith(): string {
  const env = { ...process.env, HOME: home, PATH: `${home}/bin:${process.env.PATH}` };
  delete env.CLAUDE_CONFIG_DIR;
  return Bun.spawnSync(["sh", "-c", CLAUDE_SCRIPT], { env }).stdout.toString();
}

test("starts the default account while no account is chosen", () => {
  expect(startedWith()).toBe("");
});

test("starts the account claude-account chose", () => {
  mkdirSync(join(home, ".local", "state"), { recursive: true });
  writeFileSync(join(home, ".local", "state", "claude-account"), ".claude-account2\n");
  expect(startedWith()).toBe(`${home}/.claude-account2`);
});
