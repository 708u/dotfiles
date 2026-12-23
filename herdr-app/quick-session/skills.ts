import { ACCOUNT_SCRIPT } from "./claude.ts";

// A skill or command that a prompt can name after a slash.
export interface Skill {
  name: string;
  description: string;
  // Comes with Claude Code itself.
  builtin: boolean;
}

// Claude Code answers this request with its commands before it calls the model.
const REQUEST = JSON.stringify({ type: "control_request", request_id: "skills", request: { subtype: "initialize" } });

// Hooks are off because -p skips the trust dialog, and typing a slash must not run what a repository brings.
const SKILLS_SCRIPT = ACCOUNT_SCRIPT + 'cd "$1" && printf "%s\\n" "$2" | claude -p --input-format stream-json --output-format stream-json ' +
  "--verbose --no-session-persistence --strict-mcp-config --settings '{\"disableAllHooks\":true}'";

export const skillsArgv = (folder: string): string[] => ["sh", "-c", SKILLS_SCRIPT, "sh", folder, REQUEST];

interface Command {
  name: string;
  description?: string;
  // The source Claude Code adds to the end of the description.
  descriptionEnding?: string;
  builtin?: boolean;
}

function commandsOf(line: string): Command[] | null {
  try {
    const message = JSON.parse(line) as { type?: string; response?: { response?: { commands?: Command[] } } } | null;
    return (message?.type === "control_response" && message.response?.response?.commands) || null;
  } catch {
    // A login shell can print lines of its own.
    return null;
  }
}

function describe({ description = "", descriptionEnding: ending }: Command): string {
  const own = ending && description.endsWith(ending) ? description.slice(0, -ending.length) : description;
  // The panel shows one line, which holds far less than this.
  return own.replace(/\s+/g, " ").trim().slice(0, 200);
}

// The skills in Claude Code's order with its own commands last, or null without an answer.
export function parseSkills(stdout: string): Skill[] | null {
  for (const line of stdout.split("\n")) {
    const commands = commandsOf(line);
    if (!commands) continue;
    const skills = commands
      // Commands Claude Code runs itself.
      .filter((c) => !c.name.startsWith("__"))
      .map((c) => ({ name: c.name, description: describe(c), builtin: c.builtin === true }));
    return [...skills.filter((s) => !s.builtin), ...skills.filter((s) => s.builtin)];
  }
  return null;
}
