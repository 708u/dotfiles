import { describe, expect, test } from "bun:test";
import { hasLink, linkUrl, segments } from "./links.js";

describe("segments", () => {
  test("reads [name](url)", () => {
    expect(segments("see [the docs](https://example.com/docs?a=1#x) first")).toEqual([
      { text: "see " }, { text: "the docs", url: "https://example.com/docs?a=1#x" }, { text: " first" },
    ]);
  });

  test("reads a bare url and shows it as it is", () => {
    expect(segments("at http://example.com:8080/a/b now")).toEqual([
      { text: "at " }, { text: "http://example.com:8080/a/b", url: "http://example.com:8080/a/b" }, { text: " now" },
    ]);
  });

  test("ends a bare url before Japanese text", () => {
    expect(segments("https://example.com/pullを見る")).toEqual([
      { text: "https://example.com/pull", url: "https://example.com/pull" }, { text: "を見る" },
    ]);
  });

  test("ends a bare url before < > \" and spaces", () => {
    expect(segments("<https://example.com/a>")).toEqual([{ text: "<" }, { text: "https://example.com/a", url: "https://example.com/a" }, { text: ">" }]);
    expect(segments('"https://example.com/a"')[1]).toEqual({ text: "https://example.com/a", url: "https://example.com/a" });
  });

  test("leaves trailing punctuation out of a bare url", () => {
    expect(segments("(see https://example.com/a).")).toEqual([
      { text: "(see " }, { text: "https://example.com/a", url: "https://example.com/a" }, { text: ")." },
    ]);
    expect(segments("https://example.com/a?!,;:']")).toEqual([{ text: "https://example.com/a", url: "https://example.com/a" }, { text: "?!,;:']" }]);
  });

  test("keeps an invalid url as text", () => {
    expect(segments("[x](ftp://example.com)")).toEqual([{ text: "[x](ftp://example.com)" }]);
    expect(segments("[x](https://)")).toEqual([{ text: "[x](https://)" }]);
    expect(segments("[](https://example.com)")).toEqual([{ text: "[](" }, { text: "https://example.com", url: "https://example.com" }, { text: ")" }]);
    expect(segments("https:// and http://")).toEqual([{ text: "https:// and http://" }]);
    expect(segments("https://user@example.com/")).toEqual([{ text: "https://user@example.com/" }]);
  });

  test("leaves text without links whole", () => {
    expect(segments("no links here")).toEqual([{ text: "no links here" }]);
    expect(segments("")).toEqual([{ text: "" }]);
    expect(hasLink("no links here")).toBe(false);
    expect(hasLink("[a](https://example.com) and https://example.org")).toBe(true);
  });
});

describe("linkUrl", () => {
  test("takes absolute http and https urls with a host", () => {
    expect(linkUrl("https://example.com")).toBe("https://example.com");
    expect(linkUrl("http://[::1]:3000/x")).toBe("http://[::1]:3000/x");
    expect(linkUrl("javascript:alert(1)")).toBeNull();
    expect(linkUrl("//example.com")).toBeNull();
    expect(linkUrl("https://exa mple.com")).toBeNull();
  });
});
