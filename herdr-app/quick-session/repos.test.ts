import { describe, expect, test } from "bun:test";
import { basename, parseRepoList, repoName } from "./repos.ts";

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
