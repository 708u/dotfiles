import { expect, test } from "bun:test";
import { spaceNewArgs } from "./start.ts";
import type { StartRequest } from "./start.ts";

const request: StartRequest = { path: "/r/x.com/o/a", machine: null, priority: "P2", agent: true, prompt: "do it", files: [], show: false };
const value = (args: string[], name: string) => args[args.indexOf(name) + 1];

test("starts Claude Code with the prompt on this computer, in the background", () => {
  const args = spaceNewArgs(request);
  expect((JSON.parse(value(args, "--argv")) as string[]).slice(-2)).toEqual(["--", "do it"]);
  expect([value(args, "--name"), value(args, "--folder"), value(args, "--machine"), value(args, "--focus")]).toEqual(["a", "/r/x.com/o/a", "", "false"]);
});

test("starts a shell on another machine", () => {
  const args = spaceNewArgs({ ...request, agent: false, machine: "server" });
  expect(args).not.toContain("--argv");
  expect(value(args, "--machine")).toBe("server");
});
