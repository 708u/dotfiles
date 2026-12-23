// Selects the account claude-account chose, on the machine the script runs on.
// NOTE: reads the same file as claude-account in zsh/alias.zsh.
export const ACCOUNT_SCRIPT = 'f="$HOME/.local/state/claude-account"; ' +
  '[ -s "$f" ] && export CLAUDE_CONFIG_DIR="$HOME/$(cat "$f")"; ';

const CLAUDE_SCRIPT = ACCOUNT_SCRIPT + 'exec claude "$@"';

// The prompt travels as its own argument, so the shell never interprets it, and "--" keeps
// one that starts with a dash from being taken as an option.
export function claudeArgv(prompt = ""): string[] {
  const text = prompt.trim();
  return ["sh", "-c", CLAUDE_SCRIPT, "claude", ...(text ? ["--", text] : [])];
}
