export interface Repo {
  path: string;
  name: string;
}

export type Row =
  | { kind: "repo"; path: string; label: string }
  | { kind: "info" | "error"; label: string };

// Globbing host/owner/repo is much faster than ghq list, which walks the whole root.
// A linked worktree has a .git file, so only primary checkouts match. The first line
// carries the root so the caller can find which repository a folder belongs to.
export const LIST_SCRIPT = 'root=$(ghq root 2>/dev/null); [ -n "$root" ] || root="$HOME/ghq"; ' +
  'printf "#\\t%s\\n" "$root"; ' +
  'for g in "$root"/*/*/*/.git/; do [ -d "$g" ] || continue; d=${g%/.git/}; printf "%s\\t%s\\n" "$d" "${d#"$root"/}"; done';

export const basename = (p: string) => p.replace(/\/+$/, "").split("/").pop() || p;

// CSI and OSC sequences, and the other ESC sequences.
// oxlint-disable-next-line no-control-regex
const CONTROL = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-Z\\-_])/g;

// Reads the list script's output: a "#<tab><root>" line, then "<path><tab><name>" per repository.
export function parseRepoList(stdout: string): { root: string | null; repos: Repo[] } {
  let root: string | null = null;
  const repos: Repo[] = [];
  for (const line of stdout.split("\n")) {
    // A remote shell can print terminal control sequences, even in front of the root line.
    const [a, b] = line.replace(CONTROL, "").replace(/\r$/, "").split("\t");
    if (a === "#") root = b;
    else if (a?.startsWith("/") && b) repos.push({ path: a, name: b });
  }
  return { root, repos };
}

// The ghq name for the output of git rev-parse --git-common-dir, or null outside the root.
export function repoName(commonDir: string, root: string): string | null {
  const dir = commonDir.trim().replace(/\/\.git$/, "");
  return dir.startsWith(root + "/") ? dir.slice(root.length + 1) : null;
}

export function pinFirst(repos: Repo[], pin: string | null): Repo[] {
  return pin ? [...repos.filter((r) => r.name === pin), ...repos.filter((r) => r.name !== pin)] : repos;
}

// fzf-like: every space-separated term must appear in order (case-insensitive);
// contiguous matches rank first, then the original order.
export function score(text: string, query: string): number | null {
  const s = text.toLowerCase();
  let total = 0;
  for (const term of query.toLowerCase().split(/\s+/).filter(Boolean)) {
    if (s.includes(term)) continue;
    let i = 0;
    for (const ch of term) {
      i = s.indexOf(ch, i);
      if (i < 0) return null;
      i++;
    }
    total++;
  }
  return total;
}

// Info and error rows are always kept.
export function filterRows(rows: Row[], query: string): Row[] {
  if (!query) return rows;
  return rows
    .map((r, i) => ({ r, i, s: r.kind === "info" || r.kind === "error" ? 0 : score(r.label, query) }))
    .filter((x) => x.s !== null)
    .sort((a, b) => a.s - b.s || a.i - b.i)
    .map((x) => x.r);
}
