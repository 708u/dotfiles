import { describe, expect, test } from "bun:test";
import { addNumstat, changedFile } from "./status.js";
import type { DiffStat } from "./status.js";

describe("addNumstat", () => {
  test("reads each NUL-separated entry and skips the empty tail", () => {
    const stats: Record<string, DiffStat> = {};
    addNumstat(stats, "3\t1\tsrc/a.ts\x005\t0\tb.md\x00");
    expect(stats).toEqual({
      "src/a.ts": { add: 3, del: 1, binary: false },
      "b.md": { add: 5, del: 0, binary: false },
    });
  });

  test("sums the staged and unstaged diffs of the same path", () => {
    const stats: Record<string, DiffStat> = {};
    addNumstat(stats, "2\t1\ta.ts\x00");
    addNumstat(stats, "4\t3\ta.ts\x00");
    expect(stats["a.ts"]).toEqual({ add: 6, del: 4, binary: false });
  });

  test("marks binary files and counts their lines as 0", () => {
    const stats: Record<string, DiffStat> = {};
    addNumstat(stats, "-\t-\timage.png\x00");
    expect(stats["image.png"]).toEqual({ add: 0, del: 0, binary: true });
  });

  test("keeps tabs inside a path", () => {
    const stats: Record<string, DiffStat> = {};
    addNumstat(stats, "1\t0\ta\tb.txt\x00");
    expect(Object.keys(stats)).toEqual(["a\tb.txt"]);
  });

  test("adds nothing for empty output", () => {
    const stats: Record<string, DiffStat> = {};
    addNumstat(stats, "");
    expect(stats).toEqual({});
  });
});

describe("changedFile", () => {
  const stats: Record<string, DiffStat> = { "src/a.ts": { add: 2, del: 1, binary: false } };

  test("reads the path after the two status letters and attaches its stats", () => {
    expect(changedFile(" M src/a.ts", stats)).toEqual({ path: "src/a.ts", status: "M", fresh: false, add: 2, del: 1, binary: false });
  });

  test("keeps spaces in the path", () => {
    expect(changedFile(" M my file.txt", {}).path).toBe("my file.txt");
  });

  test("gives a path without stats zero counts", () => {
    expect(changedFile("M  b.ts", stats)).toEqual({ path: "b.ts", status: "M", fresh: false, add: 0, del: 0 });
  });

  test("shows an untracked file as added and fresh", () => {
    expect(changedFile("?? new.txt", {})).toMatchObject({ status: "A", fresh: true });
  });

  test("shows staged additions as added but not fresh", () => {
    expect(changedFile("A  a.txt", {})).toMatchObject({ status: "A", fresh: false });
    expect(changedFile("AM a.txt", {})).toMatchObject({ status: "A", fresh: false });
  });

  test("shows a deletion on either side as deleted, before an addition", () => {
    expect(changedFile(" D a.txt", {}).status).toBe("D");
    expect(changedFile("D  a.txt", {}).status).toBe("D");
    expect(changedFile("MD a.txt", {}).status).toBe("D");
    expect(changedFile("AD a.txt", {}).status).toBe("D");
  });

  test("shows every unmerged state as a conflict", () => {
    for (const xy of ["UU", "AU", "UA", "DU", "UD", "AA", "DD"]) {
      expect(changedFile(`${xy} a.txt`, {}).status).toBe("U");
    }
  });
});
