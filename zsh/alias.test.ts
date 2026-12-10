import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ALIAS = join(import.meta.dir, "alias.zsh");

let home: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "alias-zsh-"));
  mkdirSync(join(home, "bin"));
  // Reports the account and arguments it was started with instead of starting Claude Code.
  writeFileSync(
    join(home, "bin", "claude"),
    '#!/bin/sh\necho "claude[$CLAUDE_CONFIG_DIR] $*"\n'
  );
  chmodSync(join(home, "bin", "claude"), 0o755);
});

afterEach(() => rmSync(home, { recursive: true, force: true }));

function zsh(commands: string) {
  const env = {
    ...process.env,
    HOME: home,
    PATH: `${home}/bin:${process.env.PATH}`,
  };
  delete env.CLAUDE_CONFIG_DIR;
  delete env.CLAUDE_SECURESTORAGE_CONFIG_DIR;
  const r = Bun.spawnSync(["zsh", "-f", "-c", `source ${ALIAS}; ${commands}`], {
    env,
  });
  return {
    code: r.exitCode,
    lines: r.stdout.toString().replace(/\n$/, "").split("\n"),
    stderr: r.stderr.toString(),
  };
}

test("starts the default account while no account is chosen", () => {
  expect(zsh("claude-account; claude -c").lines).toEqual([
    "account: default",
    "claude[] -c",
  ]);
});

test("starts the account claude-account 2 chose, keeping the arguments", () => {
  expect(zsh("claude-account 2; claude --resume").lines).toEqual([
    "account: .claude-account2",
    `claude[${home}/.claude-account2] --resume`,
  ]);
});

test("keeps a CLAUDE_CONFIG_DIR given on the command line, as c2 gives it", () => {
  expect(
    zsh("claude-account 2 >/dev/null; CLAUDE_CONFIG_DIR=/elsewhere claude")
      .lines
  ).toEqual(["claude[/elsewhere] "]);
});

test("goes back to the default account with claude-account 1", () => {
  expect(
    zsh("claude-account 2 >/dev/null; claude-account 1; claude").lines
  ).toEqual(["account: default", "claude[] "]);
});

test("rejects an account it does not know", () => {
  const r = zsh("claude-account 3");
  expect(r.code).toBe(1);
  expect(r.stderr).toContain("usage: claude-account [1|2]");
});
