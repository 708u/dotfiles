import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { claudeArgv } from "./claude.ts";

let home: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "quick-session-claude-"));
  mkdirSync(join(home, "bin"));
  // Reports the account and the arguments it was started with instead of starting Claude Code.
  writeFileSync(join(home, "bin", "claude"), '#!/bin/sh\nprintf "%s\\n" "$CLAUDE_CONFIG_DIR" "$@"\n');
  chmodSync(join(home, "bin", "claude"), 0o755);
});

afterEach(() => rmSync(home, { recursive: true, force: true }));

function startedWith(prompt = ""): { account: string; args: string } {
  const env: Record<string, string | undefined> = { ...process.env, HOME: home, PATH: `${home}/bin:${process.env.PATH}` };
  delete env.CLAUDE_CONFIG_DIR;
  const [account, ...args] = Bun.spawnSync(claudeArgv(prompt), { env }).stdout.toString().split("\n");
  return { account, args: args.join("\n").trimEnd() };
}

test("starts the default account while no account is chosen", () => {
  expect(startedWith()).toEqual({ account: "", args: "" });
});

test("starts the account claude-account chose", () => {
  mkdirSync(join(home, ".local", "state"), { recursive: true });
  writeFileSync(join(home, ".local", "state", "claude-account"), ".claude-account2\n");
  expect(startedWith().account).toBe(`${home}/.claude-account2`);
});

test("hands over the prompt as one argument that the shell does not interpret", () => {
  const prompt = "\"$HOME\" と `id` を調べて; echo 'x'";
  expect(startedWith(prompt).args).toBe("--\n" + prompt);
});

test("does not pass a blank prompt", () => {
  expect(startedWith("  \n").args).toBe("");
});
