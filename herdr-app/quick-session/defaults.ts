import type { Repo } from "../mods/open-space/repos.ts";

const PRIORITIES = ["P1", "P2", "P3"];

// What the panel starts with. A null machine is this computer.
export interface Defaults {
  repo: string | null;
  machine: string | null;
  priority: string;
  agent: boolean;
}

export const NO_DEFAULTS: Defaults = { repo: null, machine: null, priority: "P2", agent: true };

// Reads quick-session.json; a missing file or key keeps its default. Throws on a value it can't use,
// so a typo is shown instead of a session starting somewhere else.
export function parseDefaults(text: string | null): Defaults {
  if (text === null) return NO_DEFAULTS;
  const raw = JSON.parse(text) as Record<string, unknown> | null;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("object ではない");
  const name = (key: "repo" | "machine"): string | null => {
    const value = raw[key] ?? null;
    if (value !== null && typeof value !== "string") throw new Error(key + " が文字列ではない");
    return (value as string) || null;
  };
  const priority = raw.priority ?? NO_DEFAULTS.priority;
  if (typeof priority !== "string" || !PRIORITIES.includes(priority)) throw new Error("priority が " + PRIORITIES.join(", ") + " のどれでもない");
  const agent = raw.agent ?? NO_DEFAULTS.agent;
  if (typeof agent !== "boolean") throw new Error("agent が true でも false でもない");
  return { repo: name("repo"), machine: name("machine"), priority, agent };
}

// The listed name of a repository written in full (host/owner/repo) or without its host.
export function findRepo(repos: Repo[], wanted: string): string | null {
  return (repos.find((r) => r.name === wanted) ?? repos.find((r) => r.name.endsWith("/" + wanted)))?.name ?? null;
}
