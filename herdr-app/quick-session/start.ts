import { claudeArgv } from "../mods/open-space/claude.ts";
import { basename } from "../mods/open-space/repos.ts";
import type { PastedFile } from "./files.ts";

export interface StartRequest {
  path: string;
  machine: string | null;
  priority: string;
  agent: boolean;
  prompt: string;
  files: PastedFile[];
  // Brings Herdr to the front on the new space instead of leaving it in the background.
  show: boolean;
}

export function spaceNewArgs(r: StartRequest): string[] {
  // Without --argv, space.new starts the machine's default shell.
  const argv = r.agent ? ["--argv", JSON.stringify(claudeArgv(r.prompt))] : [];
  return ["do", "space.new", "--name", basename(r.path), "--folder", r.path, ...argv, "--machine", r.machine ?? "", "--focus", "false"];
}
