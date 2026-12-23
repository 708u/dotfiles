import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseSkills, skillsArgv } from "./skills.ts";

const answer = (commands: unknown[]) => JSON.stringify({ type: "control_response", response: { subtype: "success", response: { commands } } });

test("puts the commands of Claude Code itself last", () => {
  const skills = parseSkills(answer([{ name: "compact", builtin: true }, { name: "eli5" }, { name: "twig:twig-guide" }]));
  expect(skills?.map((s) => s.name)).toEqual(["eli5", "twig:twig-guide", "compact"]);
});

test("gives the description on one line without its source", () => {
  const skills = parseSkills(answer([{ name: "a", description: "first\n  second (user)", descriptionEnding: " (user)" }]));
  expect(skills).toEqual([{ name: "a", description: "first second", builtin: false, own: false }]);
});

test("tells what comes from the folder", () => {
  const skills = parseSkills(answer([{ name: "a", source: "project" }, { name: "b", source: "user" }, { name: "c:d" }]));
  expect(skills?.map((s) => s.own)).toEqual([true, false, false]);
});

test("leaves out internal commands", () => {
  expect(parseSkills(answer([{ name: "__remote-workflow", builtin: true }]))).toEqual([]);
});

test("finds the answer between other lines", () => {
  expect(parseSkills('welcome\n{"type":"system"}\nnull\n' + answer([{ name: "a" }]) + "\n")?.length).toBe(1);
});

test("tells a missing answer from an empty one", () => {
  expect(parseSkills("command not found: claude\n")).toBeNull();
  expect(parseSkills(answer([]))).toEqual([]);
});

let home: string;

beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), "quick-session-skills-")));
  mkdirSync(join(home, "bin"));
  // Reports where it runs, its arguments and what it is asked instead of starting Claude Code.
  writeFileSync(join(home, "bin", "claude"), '#!/bin/sh\npwd\nprintf "%s " "$@"\necho\ncat\n');
  chmodSync(join(home, "bin", "claude"), 0o755);
});

afterEach(() => rmSync(home, { recursive: true, force: true }));

function askedIn(folder: string): { cwd: string; args: string; request: string } {
  mkdirSync(folder, { recursive: true });
  const env: Record<string, string | undefined> = { ...process.env, HOME: home, PATH: `${home}/bin:${process.env.PATH}` };
  delete env.CLAUDE_CONFIG_DIR;
  const [cwd, args, request] = Bun.spawnSync(skillsArgv(folder), { env }).stdout.toString().split("\n");
  return { cwd, args, request };
}

const trust = (projects: Record<string, unknown>) => writeFileSync(join(home, ".claude.json"), JSON.stringify({ projects }));

test("asks in the folder, with hooks off", () => {
  const folder = join(home, "it's a $HOME");
  const { cwd, args, request } = askedIn(folder);
  expect(cwd).toBe(folder);
  expect(args).toContain('--settings {"disableAllHooks":true}');
  expect(JSON.parse(request)).toMatchObject({ type: "control_request", request: { subtype: "initialize" } });
});

test("reads the settings of a trusted folder", () => {
  const folder = join(home, "it's a $HOME");
  trust({ [folder]: { hasTrustDialogAccepted: true } });
  expect(askedIn(folder).args).toContain("--setting-sources user,project,local ");
});

test("leaves out the settings of a folder that is not known to be trusted", () => {
  const folder = join(home, "a");
  expect(askedIn(folder).args).toContain("--setting-sources user ");
  trust({ [folder]: { hasTrustDialogAccepted: false }, [join(home, "b")]: { hasTrustDialogAccepted: true } });
  expect(askedIn(folder).args).toContain("--setting-sources user ");
  writeFileSync(join(home, ".claude.json"), "{");
  expect(askedIn(folder).args).toContain("--setting-sources user ");
});
