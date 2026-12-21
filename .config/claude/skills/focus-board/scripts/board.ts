// Updates the board the herdr-app Focus panel shows for this Claude Code session.
//   bun board.ts apply   reads a JSON array of operations from stdin, checks and applies them
//   bun board.ts show    prints the board, with each thread's cards
//   bun board.ts path    prints where the board is kept
//   bun board.ts hook    SessionStart hook: after a compaction or a resume, prints the board for the context
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { applyOps, emptyBoard, fromJSON, nextRev, summary } from "./ops";
import type { Board } from "./ops";
import { hookBoard, hookContext, hookSession, safeKey } from "./session";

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
function save(path: string, board: Board) {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, JSON.stringify(board, null, 2) + "\n");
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

// Runs in every session, so any failure ends quietly with nothing on stdout and exit 0.
async function hook() {
  try {
    const session = hookSession(await Bun.stdin.text());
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
