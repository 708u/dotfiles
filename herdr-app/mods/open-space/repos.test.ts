import { describe, expect, test } from "bun:test";
import { basename, filterRows, parseRepoList, pinFirst, repoName, score } from "./repos.js";
import type { Row } from "./repos.js";

describe("basename", () => {
  test("ignores trailing slashes", () => {
    expect(basename("/h/ghq/github.com/o/dotfiles//")).toBe("dotfiles");
  });

  test("keeps the root as it is", () => {
    expect(basename("/")).toBe("/");
  });
});

describe("parseRepoList", () => {
  test("reads the root and each repository", () => {
    const out = "#\t/h/ghq\n/h/ghq/github.com/o/a\tgithub.com/o/a\n/h/ghq/github.com/o/b\tgithub.com/o/b\n";
    expect(parseRepoList(out)).toEqual({
      root: "/h/ghq",
      repos: [
        { path: "/h/ghq/github.com/o/a", name: "github.com/o/a" },
        { path: "/h/ghq/github.com/o/b", name: "github.com/o/b" },
      ],
    });
  });

  test("skips lines that are not absolute paths with a name", () => {
    const out = "#\t/h/ghq\nx/o/a\tx/o/a\n/h/ghq/x/o/b\n\n/h/ghq/x/o/c\tx/o/c";
    expect(parseRepoList(out)).toEqual({ root: "/h/ghq", repos: [{ path: "/h/ghq/x/o/c", name: "x/o/c" }] });
  });

  test("reads lines that a remote shell put control sequences and carriage returns in", () => {
    const out = "\x1b]0;title\x07\x1b[?2004h#\t/h/ghq\r\n\x1b[?2004l/h/ghq/x/o/a\tx/o/a\r\n";
    expect(parseRepoList(out)).toEqual({ root: "/h/ghq", repos: [{ path: "/h/ghq/x/o/a", name: "x/o/a" }] });
  });
});

describe("repoName", () => {
  test("names the repository from its .git directory", () => {
    expect(repoName("/h/ghq/github.com/o/a/.git\n", "/h/ghq")).toBe("github.com/o/a");
  });

  test("returns null outside the root", () => {
    expect(repoName("/h/src/a/.git\n", "/h/ghq")).toBeNull();
  });

  test("does not take a sibling folder that starts with the root's name", () => {
    expect(repoName("/h/ghq2/github.com/o/a/.git", "/h/ghq")).toBeNull();
  });
});

describe("pinFirst", () => {
  const repos = [
    { path: "/r/a", name: "a" },
    { path: "/r/b", name: "b" },
    { path: "/r/c", name: "c" },
  ];

  test("moves the pinned repository first and keeps the others in order", () => {
    expect(pinFirst(repos, "c").map((r) => r.name)).toEqual(["c", "a", "b"]);
  });

  test("keeps the order without a pinned repository in the list", () => {
    expect(pinFirst(repos, null).map((r) => r.name)).toEqual(["a", "b", "c"]);
    expect(pinFirst(repos, "z").map((r) => r.name)).toEqual(["a", "b", "c"]);
  });
});

describe("score", () => {
  test("counts the terms that only match with gaps", () => {
    expect(score("github.com/o/dotfiles", "DOT")).toBe(0);
    expect(score("github.com/o/dotfiles", "git dfs")).toBe(1);
  });

  test("returns null when a term's letters are not there in order", () => {
    expect(score("github.com/o/dotfiles", "sfd")).toBeNull();
  });
});

describe("filterRows", () => {
  const repo = (label: string): Row => ({ kind: "repo", path: "/r/" + label, label });

  test("returns every row without a query", () => {
    const rows = [repo("b"), repo("a")];
    expect(filterRows(rows, "")).toBe(rows);
  });

  test("ranks contiguous matches before scattered ones, then by original order", () => {
    const rows = [repo("x/dxoxt"), repo("x/dot"), repo("x/zzz"), repo("x/dots")];
    expect(filterRows(rows, "dot").map((r) => r.label)).toEqual(["x/dot", "x/dots", "x/dxoxt"]);
  });

  test("keeps info and error rows whatever the query", () => {
    const rows: Row[] = [{ kind: "error", label: "! m" }, { kind: "info", label: "…" }];
    expect(filterRows(rows, "zzz")).toEqual(rows);
  });
});
