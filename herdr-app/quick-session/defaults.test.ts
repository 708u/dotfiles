import { describe, expect, test } from "bun:test";
import { NO_DEFAULTS, findRepo, parseDefaults } from "./defaults.ts";

describe("parseDefaults", () => {
  test("uses this computer without a file", () => {
    expect(parseDefaults(null)).toEqual({ repo: null, machine: null, priority: "P2", agent: true });
  });

  test("reads every key", () => {
    const text = '{"repo":"o/a","machine":"server","priority":"P1","agent":false}';
    expect(parseDefaults(text)).toEqual({ repo: "o/a", machine: "server", priority: "P1", agent: false });
  });

  test("keeps the default of a missing, null or empty key", () => {
    expect(parseDefaults('{"repo":"o/a"}')).toEqual({ ...NO_DEFAULTS, repo: "o/a" });
    expect(parseDefaults('{"repo":null,"machine":""}')).toEqual(NO_DEFAULTS);
  });

  test("rejects values it can't use", () => {
    for (const text of ["{", "[]", "null", '{"repo":1}', '{"priority":"P9"}', '{"agent":"no"}']) {
      expect(() => parseDefaults(text)).toThrow();
    }
  });
});

describe("findRepo", () => {
  const repos = ["x.com/o/a", "y.com/o/a", "x.com/o/ba"].map((name) => ({ path: "/r/" + name, name }));

  test("prefers the full name and accepts one without its host", () => {
    expect(findRepo(repos, "y.com/o/a")).toBe("y.com/o/a");
    expect(findRepo(repos, "o/a")).toBe("x.com/o/a");
  });

  test("does not match part of a name", () => {
    expect(findRepo(repos, "a")).toBe("x.com/o/a");
    expect(findRepo(repos, "/a")).toBeNull();
    expect(findRepo(repos, "o/b")).toBeNull();
  });
});