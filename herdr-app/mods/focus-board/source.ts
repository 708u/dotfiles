// Which board the panel shows: one the layout names, else the one a Claude Code session in the
// shown space announced with its terminal's labels.
import type { PaneInfo, SpaceInfo } from "herdr";

export const PATH_LABEL = "focus.path";
export const REV_LABEL = "focus.rev";

export interface Source { machine: string | null; path: string; rev: string; terminal: string | null }

interface CoreTerminal { address: string; labels?: Record<string, string> }

interface SourceInput {
  props: { file?: unknown; on?: unknown } | null;
  spaces: SpaceInfo[];
  panes: PaneInfo[];
  terminals: CoreTerminal[];
  focused: { terminal: string | null } | null;
}

// Panes name a remote terminal as its machine does; terminals() qualifies it with the machine.
export const address = (terminal: string, machine: string | null) =>
  machine && !terminal.startsWith(machine + "/") ? machine + "/" + terminal : terminal;

const revOf = (s: Source) => Number(s.rev) || 0;

export function pickSource({ props, spaces, panes, terminals, focused }: SourceInput): Source | null {
  if (typeof props?.file === "string" && props.file) {
    return { machine: typeof props.on === "string" && props.on ? props.on : null, path: props.file, rev: "", terminal: null };
  }
  const space = spaces.find(s => s.active);
  if (!space) return null;
  const labels = new Map(terminals.map(k => [k.address, k.labels ?? {}]));
  const tabs = new Set(space.tabs.map(t => t.id));
  const activeTab = space.tabs.find(t => t.active)?.id;
  const found = panes.flatMap(p => {
    if (!p.terminal || !tabs.has(p.tab)) return [];
    const at = address(p.terminal, space.machine), l = labels.get(at);
    const path = l?.[PATH_LABEL];
    return path ? [{ pane: p, source: { machine: space.machine, path, rev: l[REV_LABEL] ?? "", terminal: at } }] : [];
  });
  if (!found.length) return null;
  const latest = (list: typeof found) => list.reduce((a, b) => revOf(b.source) > revOf(a.source) ? b : a).source;
  const focus = focused?.terminal ? address(focused.terminal, space.machine) : null;
  const mine = found.find(f => f.source.terminal === focus);
  if (mine) return mine.source;
  const inTab = found.filter(f => f.pane.tab === activeTab);
  return latest(inTab.length ? inTab : found);
}

interface AgentLike { address: string; space: string; status: string }

// The status of the agent in the board owner's terminal. Like a pane's terminal, an agent's address is
// qualified by the machine its space is on before it is compared.
export function agentStatus(source: Source | null, agents: AgentLike[], spaces: { id: string; machine: string | null }[]): string | null {
  if (!source?.terminal) return null;
  const machines = new Map(spaces.map(s => [s.id, s.machine]));
  return agents.find(a => address(a.address, machines.get(a.space) ?? null) === source.terminal)?.status ?? null;
}

// The file to read again: the board moved, or its session wrote a new revision.
export const sourceKey = (s: Source | null) => s ? JSON.stringify([s.machine, s.path, s.rev]) : null;
export const boardKey = (s: Source | null) => s ? JSON.stringify([s.machine, s.path]) : null;
