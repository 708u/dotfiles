// hc terminal で実行中の Devin CLI にタスクを委譲し、結果を 1 行の JSON として出力する。
// Usage: bun devin-task.ts start --cwd <dir> --name <name> --task <file> [--mode sandbox|smart] [--model <id>]
//          [--show pane|tab|none] [--keep-trust-check] [--allow-paid] [--no-wait] [--timeout <sec>]
//        bun devin-task.ts wait <name> [--after-turn <n>] [--timeout <sec>]
//        bun devin-task.ts send <name> (--text <text> | --file <path>) [--timeout <sec>]
//        bun devin-task.ts approve|deny <name> [--timeout <sec>]
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { parseArgs } from "node:util";

const TASK_ROOT = "/tmp/devin-tasks";
const DEFAULT_MODEL = "swe-2-1";
const DEFAULT_TIMEOUT = 540;
const NO_STATUS_LIMIT_SEC = 30;
const STALL_LIMIT_SEC = 60;
const startedAt = Date.now();

type Result = Record<string, unknown>;

class UsageError extends Error {}

function emit(result: Result, exitCode = 0): never {
  if (Array.isArray(result.warn) && result.warn.length === 0) delete result.warn;
  for (const key of Object.keys(result)) if (result[key] === undefined) delete result[key];
  console.log(JSON.stringify(result));
  process.exit(exitCode);
}

function run(argv: string[]) {
  const proc = Bun.spawnSync(argv, { stdout: "pipe", stderr: "pipe" });
  return { code: proc.exitCode, out: proc.stdout.toString(), err: proc.stderr.toString() };
}

function hcGet(target: string): any | null {
  const r = run(["hc", "get", target, "--json"]);
  if (r.code === 3) return null;
  if (r.code !== 0) throw new Error("hc get failed: " + (r.err || r.out).trim());
  return JSON.parse(r.out);
}

function screen(name: string): string {
  const r = run(["hc", "read", name]);
  return r.out
    .split("\n")
    .map((line) => line.trimEnd())
    .filter((line) => line.trim() !== "")
    .slice(-15)
    .map((line) => line.slice(0, 200))
    .join("\n");
}

function argAfter(argv: string[], flag: string): string | undefined {
  const i = argv.indexOf(flag);
  return i >= 0 ? argv[i + 1] : undefined;
}

function describe(name: string, t: any): Result {
  const argv: string[] = Array.isArray(t?.argv) ? t.argv : [];
  const report = TASK_ROOT + "/" + name + "/report.md";
  return {
    name,
    terminal: t?.address,
    turn: t?.turn,
    kind: t?.status?.kind,
    msg: t?.status?.msg,
    elapsed_sec: Math.round((Date.now() - startedAt) / 1000),
    report,
    report_exists: existsSync(report),
    model: argAfter(argv, "--model"),
    mode: argv.includes("--sandbox") ? "sandbox" : argAfter(argv, "--permission-mode"),
  };
}

function expandPath(path: string): string {
  if (path === "~" || path.startsWith("~/")) path = homedir() + path.slice(1);
  return realTmp(path.length > 1 ? path.replace(/\/+$/, "") : path);
}

function dialogLine(name: string): string | undefined {
  const lines = run(["hc", "read", name]).out.split("\n").map((line) => line.trim());
  const selected = lines.findLastIndex((line) => line.startsWith("❭"));
  return selected >= 0 && lines.slice(selected + 1).some((line) => line.startsWith("Deny")) ? lines[selected] : undefined;
}

// terminal を起動したディレクトリへの書き込みが委譲の前提であるため、そのディレクトリのみを対象とした Write スコープだけが、その session に限って付与される。
async function grantWorkspace(name: string, t: any): Promise<string | null> {
  if (t.status?.kind !== "permission" || typeof t.cwd !== "string") return null;
  const path = dialogLine(name)?.match(/^❭\s*Allow\b.*\bOnce\s+Write\((.+)\)$/)?.[1];
  if (!path || expandPath(path) !== expandPath(t.cwd)) return null;
  run(["hc", "keys", name, "right"]);
  let line: string | undefined;
  for (let i = 0; i < 6; i++) {
    await Bun.sleep(300);
    line = dialogLine(name);
    if (line && !/\bOnce\b/.test(line)) break;
  }
  if (!line || /\bAlways\b/.test(line) || line.match(/^❭\s*Allow\b.*\bSession\s+Write\((.+)\)$/)?.[1] !== path) {
    run(["hc", "keys", name, "left"]);
    return null;
  }
  run(["hc", "keys", name, "enter"]);
  await waitUnblocked(name);
  return "Write(" + path + ") for session";
}

// 完了はターン数で判断する。起動直後、Devin はプロンプトを読み込む前のターン 0 で "idle" を報告するため、ステータスが idle であるだけではタスクが実行されたことにはならない。
async function waitFor(name: string, afterTurn: number, timeoutSec: number, extra: Result = {}): Promise<Result> {
  const began = Date.now();
  const deadline = began + timeoutSec * 1000;
  let stallSince: number | null = null;
  let grantTried = false;
  for (;;) {
    const t = hcGet(name);
    if (!t) return { state: "not_found", name, ...extra };
    const base = { ...describe(name, t), ...extra };
    if (t.state !== "live") return { state: "exited", ...base, exit_code: t.exit_code };
    const status = t.status;
    if (status?.state === "blocked" && !grantTried) {
      grantTried = true;
      const grant = await grantWorkspace(name, t);
      if (grant) {
        extra = { ...extra, granted: [grant] };
        continue;
      }
    }
    if (status?.state === "blocked" || status?.state === "error") {
      return { state: status.state, ...base, screen: screen(name) };
    }
    if (status && t.turn > afterTurn && status.state !== "working") return { state: "done", ...base };
    const now = Date.now();
    if (!status && now - began > NO_STATUS_LIMIT_SEC * 1000) return { state: "no_status", ...base, screen: screen(name) };
    // 進捗のない idle 時間は連続している必要があるため、working ステータスになるとリセットされる。
    stallSince = status && status.state !== "working" ? (stallSince ?? now) : null;
    if (stallSince !== null && now - stallSince >= STALL_LIMIT_SEC * 1000) return { state: "stalled", ...base, screen: screen(name) };
    if (now >= deadline) return { state: "working", ...base };
    let waitSec = Math.ceil((deadline - now) / 1000);
    if (!status) waitSec = Math.min(waitSec, 5);
    const before = Date.now();
    run(["hc", "wait", name, "--timeout", String(Math.max(1, waitSec)), "--json"]);
    // 起動時の idle ステータスなど、ステータスがすでに working 以外になっている場合、hc wait は即座に戻る。
    if (Date.now() - before < 1000) await Bun.sleep(1000);
  }
}

function parseTimeout(value: string | undefined): number {
  if (value === undefined) return DEFAULT_TIMEOUT;
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new UsageError("--timeout must be a positive integer");
  return n;
}

function freeModels(): Map<string, string> {
  const r = run(["devin", "models"]);
  if (r.code !== 0) throw new Error("devin models failed: " + (r.err || r.out).trim());
  const models = new Map<string, string>();
  for (const line of r.out.split("\n")) {
    const id = line.trim().split(/\s+/)[0];
    if (id && !models.has(id)) models.set(id, line.trim());
  }
  return models;
}

function isFree(line: string | undefined): boolean {
  const bracket = line?.match(/\[([^\]]*)\]\s*$/)?.[1];
  return !!bracket && bracket.split(",").some((part) => part.trim() === "Free");
}

function stripJsonComments(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j;
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
    } else if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end < 0 ? text.length : end + 1;
    } else out += c;
  }
  return out;
}

function devinConfig(): any | null {
  try {
    return JSON.parse(stripJsonComments(readFileSync(homedir() + "/.config/devin/config.json", "utf8")));
  } catch {
    return null;
  }
}

function subagentPinned(config: any, models: Map<string, string>): boolean {
  if (config?.subagents_enabled === false) return true;
  const pinned = config?.agent?.subagent_model;
  return typeof pinned === "string" && isFree(models.get(pinned));
}

// /tmp は /private/tmp へのシンボリックリンクであり、サンドボックスのルールは解決後のパスと比較される。
function realTmp(path: string): string {
  return path === "/tmp" || path.startsWith("/tmp/") ? "/private" + path : path;
}

function writeRuleCovers(rule: unknown, dir: string): boolean {
  let path = typeof rule === "string" ? rule.match(/^Write\((.*)\)$/)?.[1]?.trim() : undefined;
  if (path === undefined) return false;
  if (path === "~" || path.startsWith("~/")) path = homedir() + path.slice(1);
  path = path.replace(/(\/\*\*|\/\*|\/)$/, "");
  if (/[*?[\]{}]/.test(path)) return false;
  path = realTmp(path);
  const target = realTmp(dir);
  return target === path || target.startsWith(path + "/");
}

// サンドボックスでは、Devin が書き込めるのは workspace 内と Write(...) ルールで許可されたパスのみであるため、レポート用のディレクトリにもそのようなルールが必要である。
function reportDirWritable(config: any, dir: string): boolean {
  const allow = config?.permissions?.allow;
  return Array.isArray(allow) && allow.some((rule) => writeRuleCovers(rule, dir));
}

function callerLabels(show: string): string[] {
  const self = process.env.HC_TERMINAL_ID;
  if (show === "none" || !self) return [];
  const labels = hcGet(self)?.labels ?? {};
  if (!labels["herdr.space"]) return [];
  const args = ["--label", "herdr.space=" + labels["herdr.space"]];
  if (show === "pane" && labels["herdr.tab"]) args.push("--label", "herdr.tab=" + labels["herdr.tab"]);
  return args;
}

async function start(args: string[]): Promise<Result> {
  const { values } = parseArgs({
    args,
    options: {
      cwd: { type: "string" },
      name: { type: "string" },
      task: { type: "string" },
      mode: { type: "string", default: "sandbox" },
      model: { type: "string", default: DEFAULT_MODEL },
      show: { type: "string", default: "pane" },
      "keep-trust-check": { type: "boolean", default: false },
      "allow-paid": { type: "boolean", default: false },
      "no-wait": { type: "boolean", default: false },
      timeout: { type: "string" },
    },
  });
  const { name, model, mode, show } = values as Record<string, string>;
  const timeout = parseTimeout(values.timeout);
  if (!values.cwd || !name || !values.task) throw new UsageError("--cwd, --name and --task are required");
  if (!["sandbox", "smart"].includes(mode)) throw new UsageError("--mode must be sandbox or smart");
  if (!["pane", "tab", "none"].includes(show)) throw new UsageError("--show must be pane, tab or none");
  if (!/^[a-z0-9_-]{1,32}$/.test(name)) throw new UsageError("--name must match ^[a-z0-9_-]{1,32}$");
  for (const bin of ["hc", "devin"]) if (!Bun.which(bin)) throw new UsageError(bin + " is not on PATH");
  const cwd = resolve(values.cwd);
  if (!existsSync(cwd) || !statSync(cwd).isDirectory()) throw new UsageError("--cwd is not a directory: " + cwd);
  const taskPath = resolve(values.task);
  if (!existsSync(taskPath) || !statSync(taskPath).isFile()) throw new UsageError("--task file not found: " + taskPath);
  const task = readFileSync(taskPath, "utf8");
  if (task.trim() === "") throw new UsageError("--task file is empty: " + taskPath);
  const ls = JSON.parse(run(["hc", "ls", "--json"]).out || "{}");
  if ((ls.terminals ?? []).some((t: any) => t.name === name && t.state === "live")) {
    throw new UsageError("a live hc terminal is already named " + name);
  }

  const models = freeModels();
  const line = models.get(model);
  if (!line) return { state: "refused", name, reason: "model_not_found", model };
  if (!isFree(line) && !values["allow-paid"]) {
    return { state: "refused", name, reason: "model_not_free", detail: line.replace(/\s+/g, " "), model };
  }
  const dir = TASK_ROOT + "/" + name;
  const config = devinConfig();
  const warn: string[] = [];
  if (!subagentPinned(config, models)) warn.push("subagent_model_not_pinned");
  if (mode === "sandbox" && !reportDirWritable(config, dir)) warn.push("report_dir_not_writable");

  const report = dir + "/report.md";
  const promptPath = dir + "/prompt.md";
  mkdirSync(dir, { recursive: true });
  rmSync(report, { force: true });
  const footer = [
    "",
    "---",
    "Working agreement from the delegating agent:",
    "- Work only inside " + cwd + ". Do not create commits, push, switch branches, or open pull requests. Leave your changes uncommitted for review.",
    "- Do not spawn subagents.",
    '- If a command fails with "Operation not permitted", do not work around it. Record it in the report.',
    "- When you are finished, or when you cannot continue, write a report to " + report + " and then stop. Keep it under 40 lines: files you changed, commands you ran to verify and their results, and anything left undone or uncertain.",
    "",
  ].join("\n");
  writeFileSync(promptPath, task.replace(/\s*$/, "\n") + footer);

  const devin = ["devin", "--model", model];
  devin.push(...(mode === "sandbox" ? ["--sandbox"] : ["--permission-mode", "smart"]));
  if (!values["keep-trust-check"]) devin.push("--respect-workspace-trust", "false");
  devin.push("--prompt-file", promptPath);
  // このスクリプト自身が結果を報告するため、hc が親 terminal に入力するメモは重複するだけである。
  const launch = run(["hc", "run", "--bg", "--json", "--no-notify", "--name", name, "--cwd", cwd, ...callerLabels(show), "--", ...devin]);
  if (launch.code !== 0) throw new Error("hc run failed: " + (launch.err || launch.out).trim());

  const extra = warn.length ? { warn } : {};
  if (values["no-wait"]) {
    const t = hcGet(name);
    return { state: "started", ...describe(name, t ?? JSON.parse(launch.out)), model, mode, ...extra };
  }
  return waitFor(name, 0, timeout, extra);
}

async function wait(args: string[]): Promise<Result> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { "after-turn": { type: "string", default: "0" }, timeout: { type: "string" } },
  });
  const name = positionals[0];
  if (!name || positionals.length > 1) throw new UsageError("wait takes exactly one terminal name");
  const afterTurn = Number(values["after-turn"]);
  if (!Number.isInteger(afterTurn) || afterTurn < 0) throw new UsageError("--after-turn must be a non-negative integer");
  return waitFor(name, afterTurn, parseTimeout(values.timeout));
}

async function send(args: string[]): Promise<Result> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { text: { type: "string" }, file: { type: "string" }, timeout: { type: "string" } },
  });
  const name = positionals[0];
  if (!name || positionals.length > 1) throw new UsageError("send takes exactly one terminal name");
  if (!values.text === !values.file) throw new UsageError("give exactly one of --text or --file");
  const timeout = parseTimeout(values.timeout);
  let text = values.text ?? "";
  if (values.file) {
    const path = resolve(values.file);
    if (!existsSync(path) || !statSync(path).isFile()) throw new UsageError("--file not found: " + path);
    text = "Read " + path + " and follow it.";
  }
  if (text.trim() === "") throw new UsageError("--text is empty");

  const t = hcGet(name);
  if (!t) return { state: "not_found", name };
  if (t.state !== "live") return { state: "exited", ...describe(name, t), exit_code: t.exit_code };
  if (t.status?.state === "blocked") return { state: "blocked", ...describe(name, t), screen: screen(name) };
  // Devin が起動時に与えられたプロンプトを受け取る前は、ターン 0 で idle を報告するため、これも busy として扱う必要がある。
  const launchPending = t.turn === 0 && Array.isArray(t.argv) && t.argv.includes("--prompt-file");
  if (t.status?.state === "working" || launchPending) return { state: "refused", ...describe(name, t), reason: "busy" };
  const report = TASK_ROOT + "/" + name + "/report.md";
  rmSync(report, { force: true });
  const sent = run(["hc", "send", "--", name, text + " When you are done, update the report at " + report + "."]);
  if (sent.code === 9) return { state: "blocked", ...describe(name, hcGet(name)), screen: screen(name) };
  if (sent.code !== 0) throw new Error("hc send failed: " + (sent.err || sent.out).trim());
  return waitFor(name, t.turn, timeout);
}

function nameAndTimeout(args: string[], command: string) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { timeout: { type: "string" } } });
  if (positionals.length !== 1) throw new UsageError(command + " takes exactly one terminal name");
  return { name: positionals[0], timeout: parseTimeout(values.timeout) };
}

// キー入力の直後はステータスが一時的に "blocked" のままになることがあり、waitFor はそれを新しいダイアログとして報告してしまう。
async function waitUnblocked(name: string) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline && hcGet(name)?.status?.state === "blocked") await Bun.sleep(500);
}

// 最も狭い選択肢のみを承認する。より広いスコープや bypass モードなど、異なるデフォルト設定を誤って確定しないよう、ダイアログの選択行はスコープが "Once" の "Allow" でなければならない。
async function approve(args: string[]): Promise<Result> {
  const { name, timeout } = nameAndTimeout(args, "approve");
  const t = hcGet(name);
  if (!t) return { state: "not_found", name };
  const shown = screen(name);
  const lines = shown.split("\n").map((line) => line.trim());
  const selected = lines.findLastIndex((line) => line.startsWith("❭"));
  const onAllowOnce =
    t.state === "live" &&
    t.status?.state === "blocked" &&
    selected >= 0 &&
    /^❭\s*Allow\b.*\bOnce\b/.test(lines[selected]) &&
    lines.slice(selected + 1).some((line) => line.startsWith("Deny"));
  if (!onAllowOnce) return { state: "refused", ...describe(name, t), reason: "not_on_allow_once", screen: shown };
  run(["hc", "keys", name, "enter"]);
  await waitUnblocked(name);
  return waitFor(name, t.turn, timeout);
}

// esc は保留中のコマンドを拒否し、ターン全体をキャンセルする。その後、Devin は idle ステータスで新しい指示を待つ。
async function deny(args: string[]): Promise<Result> {
  const { name, timeout } = nameAndTimeout(args, "deny");
  const t = hcGet(name);
  if (!t) return { state: "not_found", name };
  if (t.state !== "live" || t.status?.state !== "blocked") {
    return { state: "refused", ...describe(name, t), reason: "not_blocked", screen: screen(name) };
  }
  run(["hc", "keys", name, "esc"]);
  await waitUnblocked(name);
  return waitFor(name, t.turn, timeout, { note: "turn canceled; Devin waits for a new instruction (use send)" });
}

const [command, ...rest] = process.argv.slice(2);
const commands: Record<string, (args: string[]) => Promise<Result>> = { start, wait, send, approve, deny };
try {
  if (!commands[command]) throw new UsageError("subcommand must be start, wait, send, approve or deny");
  emit(await commands[command](rest));
} catch (e) {
  emit({ state: "usage_error", error: e instanceof Error ? e.message : String(e) }, 1);
}
