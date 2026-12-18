// Single-choice options whose result is heavy take two presses: the first picks, Send confirms.

export interface PendingChoice { thread: string; option: string; rev: number }

interface Question { id: string; options: string[]; confirm: string[]; multiple: boolean }

// What pressing an option does: send it now, or pick it to confirm (pressing the picked one again
// lets go). A multiple-choice question collects its picks elsewhere and sends with its own Send.
export function pressOption(pending: PendingChoice | null, thread: Question, option: string, rev: number): { pending: PendingChoice | null; send: string | null } {
  if (thread.multiple || !thread.options.includes(option)) return { pending, send: null };
  if (!thread.confirm.includes(option)) return { pending: null, send: option };
  const same = pending?.thread === thread.id && pending.option === option;
  return { pending: same ? null : { thread: thread.id, option, rev }, send: null };
}

// A pick lasts until Claude writes to the board or the option is no longer offered.
export function livePending(pending: PendingChoice | null, board: { rev: number; threads: (Question & { status: string })[] } | null): PendingChoice | null {
  if (!pending || !board || board.rev !== pending.rev) return null;
  const thread = board.threads.find(t => t.id === pending.thread);
  const offered = thread?.status === "waiting" && !thread.multiple && thread.confirm.includes(pending.option);
  return offered ? pending : null;
}
