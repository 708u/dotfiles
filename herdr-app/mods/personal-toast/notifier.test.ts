import { describe, expect, test } from "bun:test";
import { notifierArgs, quote } from "./notifier.js";

const shell = (script: string) => Bun.spawnSync(["sh", "-c", script]).stdout.toString();

describe("quote", () => {
  test("passes a string through sh unchanged", () => {
    const s = `it's "$HOME" \`id\` \\ ''`;
    expect(shell(`printf %s ${quote(s)}`)).toBe(s);
  });
});

describe("notifierArgs", () => {
  const value = (args: string[], flag: string) => args[args.indexOf(flag) + 1];

  test("uses the title as the title and the body as the message", () => {
    expect(notifierArgs({ title: "Done", body: "agent finished" }, "app.id", null))
      .toEqual(["-title", "Done", "-message", "agent finished", "-activate", "app.id"]);
  });

  test("shows a title without a body as the message under the app name", () => {
    const args = notifierArgs({ title: "Done" }, "app.id", null);
    expect(value(args, "-title")).toBe("Herdr");
    expect(value(args, "-message")).toBe("Done");
  });

  test("escapes only a leading bracket in the message", () => {
    expect(value(notifierArgs({ title: "t", body: "[x] a [b]" }, "app.id", null), "-message")).toBe("\\[x] a [b]");
    expect(value(notifierArgs({ title: "t", body: "a [b]" }, "app.id", null), "-message")).toBe("a [b]");
  });

  test("runs nothing on click without an action", () => {
    expect(notifierArgs({ title: "t" }, "app.id", null)).not.toContain("-execute");
  });

  test("leaves out empty action args", () => {
    const args = notifierArgs({ title: "t", action: { name: "go", args: {} } }, "app.id", "/bin/herdr-app");
    expect(value(args, "-execute")).toBe("'/bin/herdr-app' do 'go' >/dev/null 2>&1");
  });

  test("passes action args as one quoted JSON argument", () => {
    const args = notifierArgs({ title: "t", action: { name: "go", args: { name: "it's" } } }, "app.id", "/bin/herdr-app");
    const command = value(args, "-execute").replace(/ >\/dev\/null 2>&1$/, "").replace(/^'\/bin\/herdr-app'/, "printf '%s\\n'");
    expect(shell(command)).toBe(`do\ngo\n{"name":"it's"}\n`);
  });
});
