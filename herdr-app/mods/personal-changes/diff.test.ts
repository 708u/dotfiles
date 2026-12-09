import { describe, expect, test } from "bun:test";
import { countLines, diffRows, displayColumns, untab } from "./diff.js";

describe("countLines", () => {
  test("counts a last line without a newline", () => {
    expect(countLines("a\nb")).toBe(2);
  });

  test("does not count the trailing newline as a line", () => {
    expect(countLines("a\nb\n")).toBe(2);
    expect(countLines("\n")).toBe(1);
  });

  test("returns 0 for empty text", () => {
    expect(countLines("")).toBe(0);
  });
});

describe("displayColumns", () => {
  test("counts one column per ASCII character", () => {
    expect(displayColumns("abc def")).toBe(7);
  });

  test("gives CJK and fullwidth characters two columns", () => {
    expect(displayColumns("日本語")).toBe(6);
    expect(displayColumns("한글")).toBe(4);
    expect(displayColumns("ＡＢ")).toBe(4);
    expect(displayColumns("a日b")).toBe(4);
  });

  test("keeps two columns for an emoji written as a surrogate pair", () => {
    expect(displayColumns("😀")).toBe(2);
  });
});

describe("untab", () => {
  test("pads each tab to the next 4-column stop", () => {
    expect(untab("\tx")).toBe("    x");
    expect(untab("a\tx")).toBe("a   x");
    expect(untab("abc\tx")).toBe("abc x");
  });

  test("moves a tab on a stop to the following stop", () => {
    expect(untab("abcd\tx")).toBe("abcd    x");
  });

  test("keeps later tabs aligned to the stops", () => {
    expect(untab("a\tbcdef\tg")).toBe("a   bcdef   g");
    expect(untab("\t\tx")).toBe("        x");
  });

  test("leaves text without tabs unchanged", () => {
    expect(untab("no tabs")).toBe("no tabs");
  });
});

describe("diffRows", () => {
  test("numbers removed lines from the old side and added lines from the new side", () => {
    expect(diffRows([
      "@@ -10,3 +20,4 @@ fn",
      " same",
      "-gone",
      "+new",
      "+more",
      " tail",
    ])).toEqual([
      { kind: "@", text: "@@ -10,3 +20,4 @@ fn" },
      { kind: " ", number: 20, text: "same" },
      { kind: "-", number: 11, text: "gone" },
      { kind: "+", number: 21, text: "new" },
      { kind: "+", number: 22, text: "more" },
      { kind: " ", number: 23, text: "tail" },
    ]);
  });

  test("restarts the numbers at each hunk", () => {
    const rows = diffRows(["@@ -1,1 +1,1 @@", "-a", "+b", "@@ -50,1 +60,1 @@", "-c", "+d"]);
    expect(rows.map(row => row.number)).toEqual([undefined, 1, 1, undefined, 50, 60]);
  });

  test("reads hunk headers that omit the line count", () => {
    expect(diffRows(["@@ -7 +9 @@", "-a", "+b"]).map(row => row.number)).toEqual([undefined, 7, 9]);
  });

  test("shows an empty line as a space so the row keeps its height", () => {
    expect(diffRows(["@@ -1,1 +1,1 @@", "+", "-", " "]).map(row => row.text)).toEqual(["@@ -1,1 +1,1 @@", " ", " ", " "]);
  });

  test("expands tabs in code lines", () => {
    expect(diffRows(["@@ -1,0 +1,1 @@", "+\tx"])[1].text).toBe("    x");
  });

  test("passes other lines through unnumbered", () => {
    expect(diffRows(["Binary file changed", "\\ No newline at end of file"])).toEqual([
      { kind: "", text: "Binary file changed" },
      { kind: "", text: "\\ No newline at end of file" },
    ]);
  });
});
