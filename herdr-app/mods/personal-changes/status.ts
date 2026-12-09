export interface DiffStat {
  add: number;
  del: number;
  binary?: boolean;
}

export interface ChangedFile extends DiffStat {
  path: string;
  status: string;
  fresh: boolean;
}

// Adds one `git diff --numstat -z --no-renames` output to the per-path totals.
export function addNumstat(stats: Record<string, DiffStat>, stdout: string) {
  for (const entry of stdout.split("\0")) {
    const [a, d, ...parts] = entry.split("\t");
    if (!parts.length) continue;
    const path = parts.join("\t"), old = stats[path] ?? { add: 0, del: 0 };
    stats[path] = { add: old.add + (Number(a) || 0), del: old.del + (Number(d) || 0), binary: a === "-" };
  }
}

// Reads one `git status --porcelain=v1 -z --no-renames` entry.
export function changedFile(entry: string, stats: Record<string, DiffStat>): ChangedFile {
  const xy = entry.slice(0, 2), path = entry.slice(3), fresh = xy === "??";
  const conflict = xy.includes("U") || xy === "AA" || xy === "DD";
  const s = conflict ? "U" : xy.includes("D") ? "D" : fresh || xy.includes("A") ? "A" : "M";
  const stat = stats[path] ?? { add: 0, del: 0 };
  return { path, status: s, fresh, ...stat };
}
