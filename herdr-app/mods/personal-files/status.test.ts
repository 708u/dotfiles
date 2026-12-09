import { describe, expect, test } from "bun:test";
import { TOTAL } from "./listing.js";
import { scanSchedule, statusMarks } from "./status.js";

describe("statusMarks", () => {
  test("marks untracked and added as A, then conflicts, deletions and the rest", () => {
    const stdout = ["?? new.txt", "A  staged.txt", "AD gone-after-add.txt", "UU both.txt", "DU deleted-by-us.txt", " D gone.txt", "D  removed.txt", " M edited.txt", "MM twice.txt", "T  retyped.txt", ""].join("\0");
    expect(statusMarks(stdout, "/repo")).toEqual({
      "/repo/new.txt": "A",
      "/repo/staged.txt": "A",
      "/repo/gone-after-add.txt": "A",
      "/repo/both.txt": "U",
      "/repo/deleted-by-us.txt": "U",
      "/repo/gone.txt": "D",
      "/repo/removed.txt": "D",
      "/repo/edited.txt": "M",
      "/repo/twice.txt": "M",
      "/repo/retyped.txt": "M",
    });
  });

  test("marks both sides adding or deleting a path as a conflict", () => {
    expect(statusMarks("AA both-added.txt\0DD both-deleted.txt\0", "/repo")).toEqual({
      "/repo/both-added.txt": "U",
      "/repo/both-deleted.txt": "U",
    });
  });

  test("keys paths with spaces under the root", () => {
    expect(statusMarks(" M dir/a b.txt\0", "/repo/")).toEqual({ "/repo/dir/a b.txt": "M" });
  });

  test("returns no marks for a clean tree", () => {
    expect(statusMarks("", "/repo")).toEqual({});
  });

  test("reads at most the total number of entries", () => {
    const stdout = Array.from({ length: TOTAL + 1 }, (_, i) => ` M f${i}\0`).join("");
    const marks = statusMarks(stdout, "/repo");
    expect(Object.keys(marks)).toHaveLength(TOTAL);
    expect(marks[`/repo/f${TOTAL}`]).toBeUndefined();
  });
});

describe("scanSchedule", () => {
  test("lets a fast scan rerun on the next watch event and polls after ten seconds", () => {
    expect(scanSchedule(1000, 1499)).toEqual({ watchAt: 1499, pollAt: 11499 });
  });

  test("delays a slow scan by five times its duration", () => {
    expect(scanSchedule(1000, 1500)).toEqual({ watchAt: 4000, pollAt: 11500 });
    expect(scanSchedule(0, 3000)).toEqual({ watchAt: 18000, pollAt: 18000 });
  });

  test("caps the delay at a minute", () => {
    expect(scanSchedule(0, 20000)).toEqual({ watchAt: 80000, pollAt: 80000 });
  });
});
