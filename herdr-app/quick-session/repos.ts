export interface Repo {
  path: string;
  name: string;
}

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
