// Starts Claude Code with the account claude-account chose, on the machine the space runs on.
// NOTE: reads the same file as claude-account in zsh/alias.zsh.
export const CLAUDE_SCRIPT = 'f="$HOME/.local/state/claude-account"; ' +
  '[ -s "$f" ] && export CLAUDE_SECURESTORAGE_CONFIG_DIR="$HOME/$(cat "$f")"; exec claude';
