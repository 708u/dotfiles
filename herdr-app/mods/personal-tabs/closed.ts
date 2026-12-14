// Remembers the spaces and tabs that close, so they can be opened again with the Claude Code
// session that ran in them.
import type { PaneInfo, SpaceInfo } from "herdr";

export interface PaneSnap {
  pane: string;
  cwd: string | null;
  session: string | null;
  transcript: string | null;
  // A session resumes only from the folder it started in, which the shell may leave after it ends.
  sessionCwd: string | null;
}

export interface TabSnap {
  id: string;
  name: string | null;
  panes: PaneSnap[];
}

export interface SpaceSnap {
  id: string;
  name: string | null;
  machine: string | null;
  folder: string;
  tabs: TabSnap[];
}

// What a reopened tab starts: the session of one of its panes, or a shell in its folder.
export interface TabRestore {
  name: string | null;
  cwd: string | null;
  session: string | null;
  transcript: string | null;
}

export type Closed =
  | { kind: "tab"; space: string; machine: string | null; tab: TabRestore }
  | { kind: "space"; name: string | null; machine: string | null; folder: string; tabs: TabRestore[] };

export interface Labels {
  session: string | null;
  transcript: string | null;
}

const MAX_CLOSED = 20;

// A pane keeps the session it last showed: the session's end clears the labels before
// its terminal exits and closes the pane.
export function snapshot(
  spaces: SpaceInfo[],
  panes: PaneInfo[],
  labelsOf: (terminal: string, machine: string | null) => Labels | null,
  prev: SpaceSnap[],
): SpaceSnap[] {
  const before = new Map(prev.flatMap((s) => s.tabs.flatMap((t) => t.panes)).map((p) => [p.pane, p]));
  return spaces.map((s) => ({
    id: s.id,
    name: s.named ? s.name : null,
    machine: s.machine,
    folder: s.folder,
    tabs: s.tabs.map((t) => ({
      id: t.id,
      name: t.named ? t.name : null,
      panes: panes.filter((p) => p.tab === t.id && p.terminal).map((p) => {
        const old = before.get(p.pane);
        const labels = labelsOf(p.terminal!, s.machine);
        const cwd = p.cwd ?? old?.cwd ?? null;
        const session = labels?.session || old?.session || null;
        return {
          pane: p.pane,
          cwd,
          session,
          transcript: labels?.session ? labels.transcript : old?.transcript ?? null,
          sessionCwd: session && session === old?.session ? old.sessionCwd : session ? cwd : null,
        };
      }),
    })),
  }));
}

export function restoreOf(tab: TabSnap, folder: string): TabRestore {
  const p = tab.panes.find((x) => x.session) ?? tab.panes.find((x) => x.cwd) ?? null;
  return { name: tab.name, cwd: p?.sessionCwd ?? p?.cwd ?? (folder || null), session: p?.session ?? null, transcript: p?.transcript ?? null };
}

// A machine whose layout is not ready can drop its spaces from the list without closing
// them, so its spaces are carried over until it answers again.
export function diff(prev: SpaceSnap[], next: SpaceSnap[], ready: (machine: string | null) => boolean): { closed: Closed[]; kept: SpaceSnap[] } {
  const closed: Closed[] = [];
  const kept = [...next];
  const now = new Map(next.map((s) => [s.id, s]));
  for (const s of prev) {
    const cur = now.get(s.id);
    if (!cur) {
      if (!ready(s.machine)) kept.push(s);
      else closed.push({ kind: "space", name: s.name, machine: s.machine, folder: s.folder, tabs: s.tabs.map((t) => restoreOf(t, s.folder)) });
      continue;
    }
    const open = new Set(cur.tabs.map((t) => t.id));
    for (const t of s.tabs) {
      if (!open.has(t.id)) closed.push({ kind: "tab", space: s.id, machine: s.machine, tab: restoreOf(t, s.folder) });
    }
  }
  return { closed, kept };
}

export function push(stack: Closed[], closed: Closed[]): Closed[] {
  return [...stack, ...closed].slice(-MAX_CLOSED);
}

export function parseStack(text: string | null): Closed[] {
  try {
    const v = JSON.parse(text ?? "[]") as unknown;
    return Array.isArray(v) ? (v as Closed[]) : [];
  } catch {
    return [];
  }
}

// Resumes with the account that ran the session: its transcript lies under that account's
// config folder, and the default account runs without CLAUDE_CONFIG_DIR.
// NOTE: reads the same file as claude-account in zsh/alias.zsh when there is no transcript.
export const RESUME_SCRIPT =
  'case "$1" in */projects/*) d="${1%/projects/*}" ;; ' +
  '*) f="$HOME/.local/state/claude-account"; d=""; [ -s "$f" ] && d="$HOME/$(cat "$f")" ;; esac; ' +
  '[ "$d" = "$HOME/.claude" ] && d=""; ' +
  'if [ -n "$d" ]; then export CLAUDE_CONFIG_DIR="$d"; else unset CLAUDE_CONFIG_DIR; fi; ' +
  'exec claude --resume "$2"';

export function argvOf(tab: TabRestore): string[] | null {
  return tab.session ? ["sh", "-c", RESUME_SCRIPT, "sh", tab.transcript ?? "", tab.session] : null;
}
