// Updates the board the herdr-app Focus panel shows for this Claude Code session.
//   bun board.ts apply   reads a JSON array of operations from stdin, checks and applies them
//   bun board.ts show    prints the board, with each thread's cards
//   bun board.ts path    prints where the board is kept
//   bun board.ts hook    the plugin's hooks: SessionStart hands the board back after a compaction or a resume;
//                        UserPromptSubmit and Stop catch a turn that ends without updating the board
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { applyOps, emptyBoard, fromJSON, nextRev, summary } from "./ops";
import type { Board } from "./ops";
import { hookBoard, hookContext, hookInput, hookSession, judgedReason, judgement, judgePrompt, MISSED_CONTEXT, safeKey, stopAction, turnFromJSON, watchesTurn } from "./session";
import type { HookInput, Turn } from "./session";

const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};

// One board per Claude Code session, so a resumed session finds its board again.
function boardKey(): string {
  const terminal = process.env.HC_TERMINAL_ID;
  if (!terminal) return "default";
  const result = spawnSync("hc", ["get", terminal, "--json"], { encoding: "utf8" });
  try {
    const session = JSON.parse(result.stdout ?? "").labels?.["cc.session"];
    if (typeof session === "string" && session) return safeKey(session);
  } catch {}
  return `terminal-${safeKey(terminal)}`;
}

function boardPath(key: () => string = boardKey): string {
  if (process.env.FOCUS_BOARD_FILE) return resolve(process.env.FOCUS_BOARD_FILE);
  const state = process.env.XDG_STATE_HOME || join(homedir(), ".local", "state");
  return resolve(state, "focus-board", `${key()}.json`);
}

function load(path: string): Board {
  if (!existsSync(path)) return emptyBoard();
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return fail(`状態ファイルを JSON として読み込めません: ${path}`);
  }
  return fromJSON(value) ?? fail(`状態ファイルの形式が version 1 ではありません: ${path}`);
}

// The panel may read the file at any moment, so it must never see half of a write.
function save(path: string, value: Board | Turn) {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, JSON.stringify(value, null, 2) + "\n");
  renameSync(temporary, path);
}

// The panel finds the board through these labels on the session's terminal.
function announce(path: string, rev: number, quiet = false) {
  if (process.env.FOCUS_BOARD_NO_LABEL === "1") return;
  const terminal = process.env.HC_TERMINAL_ID;
  const warn = (why: string) => quiet || console.error(`警告: ${why}。Focus panel はこの board を見つけられません`);
  if (!terminal) return warn("HC_TERMINAL_ID が無いため terminal の label を設定できません");
  const result = spawnSync("hc", ["label", terminal, `focus.path=${path}`, `focus.rev=${rev}`], { encoding: "utf8" });
  if (result.error || result.status !== 0) {
    warn(`hc label が失敗しました (${(result.error?.message ?? result.stderr ?? "").trim() || `exit ${result.status}`})`);
  }
}

async function apply(path: string) {
  let ops: unknown;
  try {
    ops = JSON.parse(await Bun.stdin.text());
  } catch {
    fail("stdin: 操作の JSON 配列を parse できません");
  }
  const previous = load(path);
  const { board, errors } = applyOps(previous, ops);
  if (errors.length) {
    for (const error of errors) console.error(error);
    process.exit(1);
  }
  board.rev = nextRev(previous.rev, Date.now());
  save(path, board);
  announce(path, board.rev);
  console.log(summary(board, false));
}

// The session's board and where it is kept, or null when the session has none.
function sessionBoard(session: string): { path: string; board: Board } | null {
  const path = boardPath(() => safeKey(session));
  const board = hookBoard(existsSync(path) ? readFileSync(path, "utf8") : null);
  return board ? { path, board } : null;
}

const turnPath = (boardFile: string) => `${boardFile.replace(/\.json$/, "")}.turn.json`;
const loadTurn = (path: string) => turnFromJSON(existsSync(path) ? readFileSync(path, "utf8") : null);

function promptHook(input: HookInput) {
  const found = sessionBoard(input.session);
  if (!found || !watchesTurn(found.board, input.prompt)) return;
  const path = turnPath(found.path);
  const previous = loadTurn(path);
  save(path, { rev: found.board.rev, prompt: input.prompt, missed: false, ended: false });
  if (previous?.missed) {
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: MISSED_CONTEXT } }));
  }
}

const JUDGE_TIMEOUT_MS = 20_000;

// Asks a small model whether the turn should have updated the board. Hooks are off in the child so it
// does not run these hooks again, it runs outside the project so it reads none of its files, and it gets
// no HC_TERMINAL_ID so nothing it runs relabels the session's terminal.
function judge(board: Board, prompt: string, lastMessage: string) {
  const installed = join(homedir(), ".local", "bin", "claude");
  const result = spawnSync(
    existsSync(installed) ? installed : "claude",
    ["-p", "--model", "haiku", "--effort", "high", "--tools", "", "--settings", JSON.stringify({ disableAllHooks: true }), "--strict-mcp-config", "--no-session-persistence"],
    { input: judgePrompt(board, prompt, lastMessage), encoding: "utf8", timeout: JUDGE_TIMEOUT_MS, cwd: tmpdir(), env: { ...process.env, HC_TERMINAL_ID: undefined } },
  );
  if (result.error || result.status !== 0) return null;
  return judgement(result.stdout ?? "");
}

function stopHook(input: HookInput) {
  const found = sessionBoard(input.session);
  if (!found) return;
  const path = turnPath(found.path);
  const turn = loadTurn(path);
  let action = stopAction(found.board, turn, input);
  if (action.kind === "judge") {
    const answer = judge(found.board, turn?.prompt ?? "", input.lastMessage);
    action = !answer ? { kind: "pass", missed: true } : answer.needed ? { kind: "block", reason: judgedReason(answer.what) } : { kind: "pass", missed: false };
  }
  if (action.kind === "block") {
    console.log(JSON.stringify({ decision: "block", reason: action.reason }));
  } else if (turn && !turn.ended) {
    save(path, { ...turn, missed: action.missed, ended: true });
  }
}

// Runs in every session, so any failure ends quietly with nothing on stdout and exit 0.
async function hook() {
  try {
    const stdin = await Bun.stdin.text();
    const input = hookInput(stdin);
    if (input?.event === "UserPromptSubmit") return promptHook(input);
    if (input?.event === "Stop") return stopHook(input);
    const session = hookSession(stdin);
    if (!session) return;
    const path = boardPath(() => safeKey(session));
    const board = hookBoard(existsSync(path) ? readFileSync(path, "utf8") : null);
    if (!board) return;
    // A resumed session may run in another terminal than the one that wrote the board, and the panel
    // finds the board only through the labels on the session's current terminal.
    announce(path, board.rev, true);
    console.log(hookContext(board));
  } catch {}
}

const command = process.argv[2];
if (command === "hook") {
  await hook();
} else if (command === "apply") {
  await apply(boardPath());
} else if (command === "show") {
  const path = boardPath();
  console.log(existsSync(path) ? summary(load(path), true) : `(no board at ${path})`);
} else if (command === "path") {
  console.log(boardPath());
} else {
  console.error("usage: bun board.ts apply|show|path|hook");
  process.exit(2);
}
