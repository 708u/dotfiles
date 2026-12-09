import { describe, expect, test } from "bun:test";
import { PER_FOLDER, TOTAL, fitEntries, machineOf, parseListing, parseWindowsListing, powershellQuote, under } from "./listing.js";

const file = (name: string) => ({ name, dir: false });
const folder = (name: string) => ({ name, dir: true });

describe("under", () => {
  test("joins with one slash whether or not the root ends with one", () => {
    expect(under("/repo", "src/a.ts")).toBe("/repo/src/a.ts");
    expect(under("/", "etc")).toBe("/etc");
  });
});

describe("parseListing", () => {
  test("reads kind and name pairs and ignores the final terminator", () => {
    expect(parseListing("d\0src\0f\0a b\nc.txt\0")).toEqual([folder("src"), file("a b\nc.txt")]);
  });

  test("returns no entries for an empty folder", () => {
    expect(parseListing("")).toEqual([]);
  });
});

describe("parseWindowsListing", () => {
  test("wraps the single object ConvertTo-Json writes for one entry", () => {
    expect(parseWindowsListing('{"name":"a.txt","dir":false}')).toEqual([file("a.txt")]);
  });

  test("keeps an array as it is", () => {
    expect(parseWindowsListing('[{"name":"src","dir":true},{"name":"a.txt","dir":false}]')).toEqual([folder("src"), file("a.txt")]);
  });

  test("returns no entries when nothing is written", () => {
    expect(parseWindowsListing("")).toEqual([]);
  });
});

describe("powershellQuote", () => {
  test("doubles straight and curly single quotes inside the quotes", () => {
    expect(powershellQuote("C:\\it's ‘a’ ‚b‛")).toBe("'C:\\it''s ‘‘a’’ ‚‚b‛‛'");
  });

  test("leaves double quotes and dollars alone", () => {
    expect(powershellQuote('a"$b')).toBe("'a\"$b'");
  });
});

describe("fitEntries", () => {
  test("puts folders first, then sorts by name", () => {
    const { kept, limited } = fitEntries([file("b"), folder("z"), file("a"), folder("c")], 0);
    expect(kept).toEqual([folder("c"), folder("z"), file("a"), file("b")]);
    expect(limited).toBe(false);
  });

  const many = (n: number) => Array.from({ length: n }, (_, i) => file(`f${i}`));

  test("keeps a full folder without marking it limited", () => {
    expect(fitEntries(many(PER_FOLDER), 0)).toMatchObject({ limited: false });
    expect(fitEntries(many(PER_FOLDER), 0).kept).toHaveLength(PER_FOLDER);
  });

  test("cuts a folder at the per-folder limit", () => {
    const { kept, limited } = fitEntries(many(PER_FOLDER + 1), 0);
    expect(kept).toHaveLength(PER_FOLDER);
    expect(limited).toBe(true);
  });

  test("keeps only what is left of the total", () => {
    const { kept, limited } = fitEntries(many(10), TOTAL - 3);
    expect(kept).toHaveLength(3);
    expect(limited).toBe(true);
  });

  test("keeps nothing once other folders use the total", () => {
    expect(fitEntries(many(1), TOTAL + 1)).toEqual({ kept: [], limited: true });
  });
});

describe("machineOf", () => {
  const space = { machine: "server" };

  test("takes the machine from a terminal shown outside a pane", () => {
    expect(machineOf({ pane: null, terminal: "mini/t1" }, space)).toBe("mini");
  });

  test("treats a terminal outside a pane without a machine as local", () => {
    expect(machineOf({ pane: null, terminal: "t1" }, space)).toBeNull();
    expect(machineOf({ pane: null, terminal: null }, space)).toBeNull();
  });

  test("uses the space's machine for a pane or when nothing is focused", () => {
    expect(machineOf({ pane: "p1", terminal: "mini/t1" }, space)).toBe("server");
    expect(machineOf(null, space)).toBe("server");
    expect(machineOf(null, undefined)).toBeNull();
  });
});
