// What the quick session panel asks for. Answers are JSON on stdout; a failure is one line on stderr.
//   bun cli.ts state            the defaults, the machines, the repositories of the default machine, and the placeholders
//   bun cli.ts repos <machine>  the repositories of a machine ("" is this computer)
//   bun cli.ts origin <machine> <folder>  the repositories of a machine, and the one the folder belongs to
//   bun cli.ts skills <machine> <folder>  the skills and commands Claude Code offers in a folder
//   bun cli.ts start            starts the session described by the JSON on stdin
import { rm } from "node:fs/promises";
import { homedir, hostname } from "node:os";
import { join } from "node:path";
import { terminalAddress } from "./address.ts";
import { NO_DEFAULTS, findRepo, parseDefaults } from "./defaults.ts";
import { PART, RECEIVE_SCRIPT, deliveredName, mentionable, withMentions } from "./files.ts";
import type { PastedFile } from "./files.ts";
import { PLACEHOLDERS } from "./placeholders.ts";
import { LIST_SCRIPT, basename, parseRepoList, repoName } from "./repos.ts";
import type { Repo } from "./repos.ts";
import { parseSkills, skillsArgv } from "./skills.ts";
import type { Skill } from "./skills.ts";
import { spaceNewArgs } from "./start.ts";
import type { StartRequest } from "./start.ts";

const HERDR = "/opt/homebrew/bin/herdr-app";
const HC = Bun.env.QUICK_SESSION_HC ?? "hc";

const run = (...argv: string[]) => feed(null, ...argv);

// Runs a program with the bytes as its stdin.
async function feed(input: Uint8Array | null, ...argv: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  const proc = Bun.spawn(argv, { stdin: input ?? "ignore", stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
  return { code: await proc.exited, stdout, stderr };
}

const herdrRuns = async () => (await run(HERDR, "status")).code === 0;

// Any hc command starts a stopped core with the environment of its caller, so hc is only used
// while Herdr, which needs the core itself, is running.
async function startHerdr() {
  if (await herdrRuns()) return;
  await run("/usr/bin/open", "-g", "-b", "dev.herdr.app");
  for (let i = 0; i < 50; i++) {
    await Bun.sleep(200);
    if (await herdrRuns()) return;
  }
  throw new Error("Herdr が起動しない");
}

const runOn = (machine: string | null, ...argv: string[]) =>
  machine ? run(HC, "exec", "--on", machine, "--timeout", "10", "--", ...argv) : run(...argv);

// Starting Claude Code on a machine that has not run it for a while takes most of the usual limit.
const SKILLS_TIMEOUT = "30";

async function listed(machine: string | null): Promise<{ root: string | null; repos: Repo[] }> {
  const r = await runOn(machine, "sh", "-c", LIST_SCRIPT);
  if (r.code !== 0) throw new Error((machine ?? hostname()) + " の repository を読み込めない");
  return parseRepoList(r.stdout);
}

const repos = async (machine: string | null) => (await listed(machine)).repos;

// A linked worktree or a subfolder belongs to the repository that holds its .git directory.
async function origin(machine: string | null, folder: string | null): Promise<{ repos: Repo[]; repo: string | null }> {
  const [list, git] = await Promise.all([
    listed(machine),
    folder ? runOn(machine, "git", "-C", folder, "rev-parse", "--path-format=absolute", "--git-common-dir") : null,
  ]);
  const name = git?.code === 0 && list.root ? repoName(git.stdout, list.root) : null;
  return { repos: list.repos, repo: list.repos.find((r) => r.name === name)?.name ?? null };
}

async function skills(machine: string | null, folder: string): Promise<Skill[]> {
  const argv = skillsArgv(folder);
  // launchd starts the panel without the PATH that holds claude; hc brings its own on another machine.
  const r = await (machine ? run(HC, "exec", "--on", machine, "--timeout", SKILLS_TIMEOUT, "--", ...argv) : run("/bin/zsh", "-lc", 'exec "$@"', "zsh", ...argv));
  const list = parseSkills(r.stdout);
  if (!list) throw new Error((machine ?? hostname()) + " の skill を読み込めない");
  return list;
}

async function machines(): Promise<{ name: string | null; label: string }[]> {
  const here = { name: null as string | null, label: hostname().replace(/\.local$/, "") };
  if (!(await herdrRuns())) return [here];
  const r = await run(HC, "machine", "ls", "--json");
  if (r.code !== 0) return [here];
  const list = (JSON.parse(r.stdout) as { machines?: { name: string; temporary: boolean }[] }).machines ?? [];
  return [here, ...list.filter((m) => !m.temporary).map((m) => ({ name: m.name, label: m.name }))];
}

async function state() {
  let defaults = NO_DEFAULTS;
  let error: string | null = null;
  try {
    const file = Bun.file(join(homedir(), ".config/herdr-app/quick-session.json"));
    defaults = parseDefaults((await file.exists()) ? await file.text() : null);
  } catch (e) {
    error = "quick-session.json: " + (e as Error).message;
  }
  const [known, list] = await Promise.all([
    machines(),
    // Null rather than empty, so the panel keeps the list it has while a machine can't be reached.
    repos(defaults.machine).catch((e: Error): Repo[] | null => {
      error ??= e.message;
      return null;
    }),
  ]);
  // The full name lets the panel find the default on every machine.
  const repo = defaults.repo && (findRepo(list ?? [], defaults.repo) ?? defaults.repo);
  return { defaults: { ...defaults, repo }, machines: known, repos: list, placeholders: PLACEHOLDERS, error };
}

// The path of the file on the machine the session runs on.
async function deliver(file: PastedFile, index: number, machine: string | null): Promise<string> {
  if (!machine && !file.temporary && mentionable(file.path)) return file.path;
  const receive = ["sh", "-c", RECEIVE_SCRIPT, "sh", deliveredName(file.path, Date.now(), index)];
  const argv = machine ? [HC, "exec", "-i", "--on", machine, "--timeout", "120", "--", ...receive] : receive;
  const content = Bun.file(file.path);
  let path = "";
  // At least once, so an empty file arrives too.
  for (let at = 0; at === 0 || at < content.size; at += PART) {
    // As bytes: Bun gives a program the whole file for a slice of one.
    const r = await feed(await content.slice(at, at + PART).bytes(), ...argv);
    if (r.code !== 0 || !r.stdout) throw new Error((machine ?? hostname()) + " に " + basename(file.path) + " を送れない");
    path = r.stdout;
  }
  return path;
}

async function start(request: StartRequest) {
  await startHerdr();
  const paths = await Promise.all(request.files.map((file, i) => deliver(file, i, request.machine)));
  const r = await run(HERDR, ...spaceNewArgs({ ...request, prompt: withMentions(request.prompt, paths) }));
  let made: { space?: string; terminal?: string; error?: string } = {};
  try {
    made = JSON.parse(r.stdout) as typeof made;
  } catch {}
  if (r.code !== 0 || !made.space) throw new Error(made.error ?? (r.stderr.trim() || "space.new failed"));
  // Kept until here: the panel brings a prompt that failed back with its files.
  await Promise.all(request.files.filter((file) => file.temporary).map((file) => rm(file.path, { force: true })));
  if (request.show) {
    await run(HERDR, "do", "space.select", "--id", made.space);
    await run("/usr/bin/open", "-b", "dev.herdr.app");
  }
  // The session already runs, so a failed label must not make the panel offer to start it again.
  if (made.terminal) await run(HC, "label", terminalAddress(request.machine, made.terminal), "space.priority=" + request.priority);
  return made;
}

const [command, arg, folder] = Bun.argv.slice(2);
try {
  if (command === "state") console.log(JSON.stringify(await state()));
  else if (command === "repos") console.log(JSON.stringify(await repos(arg || null)));
  else if (command === "origin") console.log(JSON.stringify(await origin(arg || null, folder || null)));
  else if (command === "skills") console.log(JSON.stringify(await skills(arg || null, folder)));
  else if (command === "start") console.log(JSON.stringify(await start((await Bun.stdin.json()) as StartRequest)));
  else throw new Error("usage: bun cli.ts state|repos <machine>|origin <machine> <folder>|skills <machine> <folder>|start");
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
