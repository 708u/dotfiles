import { EMOJI } from "./marks.js";

export interface GitInfo { name: string; branch: string; ahead: number; behind: number; repo: string; linked: boolean }

const base = (path: string) => path.replace(/\/+$/, "").split("/").pop();
// A repo's name from its git folder: the folder holding .git, a bare repo's own
// name, or the folder holding a hidden bare repo (<project>/.bare).
export const repoName = (common: string) => {
  if (common.endsWith("/.git")) return base(common.slice(0, -5));
  const own = base(common);
  return own === ".bare" ? base(common.slice(0, -own.length - 1)) : own.replace(/\.git$/, "");
};

// The repo and branch to show after a space's name. The repo or branch goes when the name already
// says it (a worktree is named after its branch), and master/main go: nearly every space is on one.
// `tree`: the space sits under one in the same repo, so the repo goes too.
export function gitWhere(g: GitInfo, tree: number | boolean, name: string): string {
  const raw = g.branch ?? "detached";
  const fullName = name.toLowerCase();
  const emoji = EMOJI.exec(name)?.[0];
  const label = emoji ? name.slice(emoji.length).trim().toLowerCase() : fullName;
  const same = (a: string) => {
    const text = a.toLowerCase();
    return text === fullName || text === label;
  };
  const branch = same(raw) || raw === "master" || raw === "main" ? "" : raw;
  const repo = tree || same(g.name) ? "" : g.name;
  return [repo, branch].filter(Boolean).join(" \u00b7 ");
}
