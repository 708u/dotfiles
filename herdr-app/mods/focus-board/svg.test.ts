import { describe, expect, test } from "bun:test";
import { figureSize, staleFigures, svgHash, svgProblem, themeSvg, viewBox } from "./svg.js";

const ok = '<svg viewBox="0 0 320 120" xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10" fill="@accent"/></svg>';

describe("svgProblem", () => {
  test("accepts a plain figure, with newlines and local references", () => {
    expect(svgProblem(ok)).toBeNull();
    expect(svgProblem('  <svg viewBox="0,0,10,10">\n<defs><path id="p"/></defs><use href="#p"/><use xlink:href="#p"/></svg>\n')).toBeNull();
  });

  test("refuses what could run code or load something else", () => {
    const wrap = (inner: string) => `<svg viewBox="0 0 10 10">${inner}</svg>`;
    expect(svgProblem(wrap("<SCRIPT>x</SCRIPT>"))).toBe("<script");
    expect(svgProblem(wrap("<style>*{}</style>"))).toBe("<style");
    expect(svgProblem(wrap("<foreignObject/>"))).toBe("<foreignObject");
    expect(svgProblem(wrap('<image href="#a"/>'))).toBe("<image");
    expect(svgProblem(wrap('<use href="https://x/y.svg#a"/>'))).toBe("external href");
    expect(svgProblem(wrap("<use xlink:href='other.svg#a'/>"))).toBe("external href");
    expect(svgProblem(wrap("<a href=x>t</a>"))).toBe("external href");
    expect(svgProblem(wrap('<a href="javascript:alert(1)">t</a>'))).toBe("javascript:");
    expect(svgProblem(wrap('<rect onLoad="x"/>'))).toBe("event attribute");
    expect(svgProblem('<!DOCTYPE svg><svg viewBox="0 0 1 1"></svg>')).toBe("not an <svg> element");
    expect(svgProblem(wrap('<!ENTITY x "y">'))).toBe("<!ENTITY");
  });

  test("needs an svg element with a usable viewBox", () => {
    expect(svgProblem("<g></g>")).toBe("not an <svg> element");
    expect(svgProblem('<svg width="10"></svg>')).toBe("no usable viewBox");
    expect(svgProblem('<svg viewBox="0 0 0 10"></svg>')).toBe("no usable viewBox");
    expect(svgProblem('<svg viewBox="0 0 10"></svg>')).toBe("no usable viewBox");
    expect(svgProblem('<svg viewBox="a b c d"></svg>')).toBe("no usable viewBox");
  });

  test("refuses control characters other than a newline, and takes sources of any length", () => {
    expect(svgProblem('<svg viewBox="0 0 1 1">\t</svg>')).toBe("control character");
    expect(svgProblem('<svg viewBox="0 0 1 1">\x1b</svg>')).toBe("control character");
    expect(svgProblem(`<svg viewBox="0 0 1 1">${" ".repeat(100000)}</svg>`)).toBeNull();
  });
});

describe("viewBox", () => {
  test("reads the root element's box only", () => {
    expect(viewBox(ok)).toEqual({ width: 320, height: 120 });
    expect(viewBox('<svg><svg viewBox="0 0 1 1"/></svg>')).toBeNull();
  });
});

describe("themeSvg", () => {
  const colors = { foreground: "#111111", muted: "#222222", raised: "#333333", accent: "#444444" };

  test("replaces whole-word tokens and currentColor", () => {
    expect(themeSvg('fill="@fg" stroke="@accent" a="@surface" b="currentColor"', colors)).toBe('fill="#111111" stroke="#444444" a="#333333" b="#111111"');
  });

  test("leaves longer words and unknown tokens alone", () => {
    expect(themeSvg("@fgcolor @fg-x @fg_y @nope @muted;", colors)).toBe("@fgcolor @fg-x @fg_y @nope #222222;");
    expect(themeSvg("@done", colors)).toBe("@done");
  });
});

describe("svgHash", () => {
  test("is stable, file-name safe and differs for different figures", () => {
    expect(svgHash(ok)).toBe(svgHash(ok));
    expect(svgHash(ok)).toMatch(/^[0-9a-f]{14}$/);
    expect(svgHash(ok)).not.toBe(svgHash(ok.replace("@accent", "@fg")));
    expect(svgHash("")).toMatch(/^[0-9a-f]{14}$/);
  });
});

describe("figureSize", () => {
  test("fills the width and keeps the ratio", () => {
    expect(figureSize({ width: 320, height: 120 }, 320)).toEqual({ width: 320, height: 120 });
    expect(figureSize({ width: 100, height: 50 }, 300)).toEqual({ width: 300, height: 150 });
  });

  test("shrinks a tall figure to the height limit", () => {
    expect(figureSize({ width: 100, height: 400 }, 300)).toEqual({ width: 140, height: 560 });
  });
});

describe("staleFigures", () => {
  test("drops the least recently used beyond the limit", () => {
    const files = ["svg-aa.svg", "svg-bb.svg", "svg-cc.svg", "other.txt"];
    expect(staleFigures(files, { aa: 3, bb: 1, cc: 2 }, 2)).toEqual(["svg-bb.svg"]);
    expect(staleFigures(files, { aa: 3 }, 1)).toEqual(["svg-bb.svg", "svg-cc.svg"]);
    expect(staleFigures(files, {}, 3)).toEqual([]);
  });
});
