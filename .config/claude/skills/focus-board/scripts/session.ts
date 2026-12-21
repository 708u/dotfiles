// The SessionStart hook's side of the board: after a compaction or a resume the session has lost the
// skill and the board from its context, so the hook hands both back and the board keeps being updated.
import { fromJSON, summary } from "./ops";
import type { Board } from "./ops";

export const HOOK_PREAMBLE = "この session には focus-board の board があり、herdr-app の Focus panel がそれを表示している。会話を続ける間、focus-board skill の手順に従って board を更新すること。skill の内容が context に無いときは、先に focus-board skill を読み込む。board の現在の状態は次のとおり。";

// Session ids become file names.
export const safeKey = (name: string) => name.replace(/[^A-Za-z0-9._-]/g, "-");

// The session whose context was just rebuilt, or null when there is nothing to hand back.
export function hookSession(stdin: string): string | null {
  try {
    const input = JSON.parse(stdin) as { source?: unknown; session_id?: unknown } | null;
    if (!input || typeof input !== "object") return null;
    if (input.source !== "compact" && input.source !== "resume") return null;
    return typeof input.session_id === "string" && input.session_id ? input.session_id : null;
  } catch {
    return null;
  }
}

// The session's board, or null when its file is missing or unreadable.
export function hookBoard(boardText: string | null): Board | null {
  if (boardText === null) return null;
  try {
    return fromJSON(JSON.parse(boardText));
  } catch {
    return null;
  }
}

// What the hook prints for the session.
export const hookContext = (board: Board) => `${HOOK_PREAMBLE}\n\n${summary(board, true)}`;
