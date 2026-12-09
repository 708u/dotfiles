import { TOTAL, under } from "./listing.js";

// Entries of `git status --porcelain=v1 -z --no-renames`, keyed by absolute path.
export function statusMarks(stdout: string, root: string): Record<string, string> {
  const marks: Record<string, string> = {};
  for (const entry of stdout.split("\0").filter(Boolean).slice(0, TOTAL)) {
    const xy = entry.slice(0, 2);
    // Both sides adding or deleting a path is a conflict too, as git status lists it.
    const conflict = xy.includes("U") || xy === "AA" || xy === "DD";
    marks[under(root, entry.slice(3))] = conflict ? "U" : xy === "??" || xy.includes("A") ? "A" : xy.includes("D") ? "D" : "M";
  }
  return marks;
}

// A slow scan backs off: a watch event waits until `watchAt` and a poll until `pollAt`.
export function scanSchedule(started: number, finished: number): { watchAt: number; pollAt: number } {
  const duration = finished - started;
  const delay = duration < 500 ? 0 : Math.min(60000, 5 * duration);
  return { watchAt: finished + delay, pollAt: finished + Math.max(10000, delay) };
}
