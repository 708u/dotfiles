import { describe, expect, test } from "bun:test";
import { gitWhere, repoName } from "./git.js";
import type { GitInfo } from "./git.js";

describe("repoName", () => {
  test("names the repo after the folder holding .git, a bare repo, or the folder holding .bare", () => {
    expect(repoName("/src/dotfiles/.git")).toBe("dotfiles");
    expect(repoName("/src/project.git")).toBe("project");
    expect(repoName("/src/project/.bare")).toBe("project");
  });
});

describe("gitWhere", () => {
  const g = (branch: string, name = "herdr") => ({ name, branch, ahead: 0, behind: 0, repo: "", linked: false }) as GitInfo;

  test("shows the repo and the branch", () => {
    expect(gitWhere(g("spike"), 0, "api")).toBe("herdr · spike");
  });

  test("leaves out main and master", () => {
    expect(gitWhere(g("main"), 0, "api")).toBe("herdr");
    expect(gitWhere(g("master"), 0, "api")).toBe("herdr");
  });

  test("leaves out what the space's name already says, in any case and after an emoji", () => {
    expect(gitWhere(g("Spike"), 0, "spike")).toBe("herdr");
    expect(gitWhere(g("spike"), 0, "🚀 spike")).toBe("herdr");
    expect(gitWhere(g("spike"), 0, "Herdr")).toBe("spike");
    expect(gitWhere(g("main"), 0, "herdr")).toBe("");
  });

  test("leaves out the repo under a space of the same repo", () => {
    expect(gitWhere(g("spike"), 1, "api")).toBe("spike");
    expect(gitWhere(g("spike"), true, "api")).toBe("spike");
  });

  test("shows a detached head", () => {
    expect(gitWhere(g("(detached)"), 0, "api")).toBe("herdr · (detached)");
  });
});
