import type { Status } from "herdr";
import type { CoreTerminal } from "./rows.js";

export interface Helper { terminal: CoreTerminal; status: string; lines: string[] }

// Agent address -> the live terminals started under it, depth first, each with the tree lines drawn
// before it. `listed`: the status of each terminal the Agents list shows, which wins over the core's.
export function helperTrees(all: CoreTerminal[], listed: Map<string, Status>, agents: string[]): Map<string, Helper[]> {
  const families = new Map<string, CoreTerminal[]>();
  for (const k of all) {
    if (!k.parent || k.state !== "live") continue;
    if (!families.has(k.parent)) families.set(k.parent, []);
    families.get(k.parent).push(k);
  }
  const tree = (parent: string, lead: string[] = []): Helper[] => {
    const members = families.get(parent) ?? [];
    return members.flatMap((k, i) => {
      const last = i === members.length - 1;
      const status = listed.get(k.address) ?? (k.status === "error" ? "blocked" : k.status === "done" ? "idle" : k.status);
      return [{ terminal: k, status, lines: [...lead, last ? "└" : "├"] }, ...tree(k.address, [...lead, last ? "" : "│"])];
    });
  };
  return new Map<string, Helper[]>(agents.map(address => [address, tree(address)]));
}
