alias ...='../../'
alias ....='../../../'

alias ls='lsd'
alias rm='rm -i'
alias cp='cp -i'
alias mv='mv -i'
alias mkdir='mkdir -p'

# sudo の後のコマンドでエイリアスを有効にする
alias sudo='sudo '

# グローバルエイリアス
alias -g L='| less'
alias -g G='| grep'
alias grep='grep --color=auto'

# claude
# claude-account で選択したアカウントを、c2 のようにアカウントを明示的に指定していない claude の起動に適用する。
claude() {
  local f=$HOME/.local/state/claude-account
  if [[ -z $CLAUDE_CONFIG_DIR && -s $f ]]; then
    CLAUDE_CONFIG_DIR=$HOME/$(<$f) command claude "$@"
  else
    command claude "$@"
  fi
}

# 引数を指定しない場合、現在のアカウントを表示する。
claude-account() {
  local f=$HOME/.local/state/claude-account
  case $1 in
    2) mkdir -p ${f:h} && print .claude-account2 >| $f ;;
    1) command rm -f $f ;;
    '') ;;
    *) print -u2 'usage: claude-account [1|2]'; return 1 ;;
  esac
  if [[ -s $f ]]; then print "account: $(<$f)"; else print 'account: default'; fi
}

# codex
# hc terminal では、共有 app-server を使わずに codex を起動し、hook がその terminal の HC_TERMINAL_ID を受け取るようにする。queue、remote-control、agents、app-server は共有 app-server で動作するため、変更せずそのまま渡す。
codex() {
  if [[ -n $HC_TERMINAL_ID && -z ${(M)@:#(queue|remote-control|agents|app-server|--remote|--remote=*|--no-daemon)} ]]; then
    set -- --no-daemon "$@"
  fi
  command codex "$@"
}

# twig
cdw() {
  local _target=$(twig list -q | fzf)
  [ -n "$_target" ] && cd "$_target"
}

twig-cd() {
  local wt_path=$(twig add -q "$@")
  local ws_file=$(find "$wt_path" -maxdepth 1 -name "*.code-workspace" 2>/dev/null | head -1)
  if [ -n "$ws_file" ]; then
    code "$ws_file"
  else
    code "$wt_path"
  fi
}

twig-c() {
  local wt_path=$(twig add -q "$1")
  shift
  if [ $# -gt 0 ]; then
    echo "$*" > "$wt_path/.twig-claude-prompt"
  else
    touch "$wt_path/.twig-claude-prompt"
  fi
  local ws_file=$(find "$wt_path" -maxdepth 1 -name "*.code-workspace" 2>/dev/null | head -1)
  if [ -n "$ws_file" ]; then
    code "$ws_file"
  else
    code "$wt_path"
  fi
}

_SSH_HOME_BG='#0d1b2a'

ssh() {
  if (( ${@[(I)home]} )); then
    printf '\033]11;%s\033\\' "$_SSH_HOME_BG"
    {
      command ssh "$@"
    } always {
      printf '\033]111\033\\'
    }
  else
    command ssh "$@"
  fi
}

# SSH接続先で背景色を維持
# precmd: プロンプト表示時に再適用
# TRAPALRM: プロンプト待機中1秒ごとに再適用
# SSH_CONNECTION は SSH 経由で起動したプロセスの子孫すべてに引き継がれるため、
# sshd が割り当てた端末 (SSH_TTY) で動くシェルだけを対象にする
if [[ -n "$SSH_TTY" && "$SSH_TTY" == "$TTY" ]]; then
  __reapply_ssh_bg() { printf '\033]11;%s\033\\' "$_SSH_HOME_BG" }
  precmd_functions+=(__reapply_ssh_bg)
  TMOUT=1
  TRAPALRM() { __reapply_ssh_bg }
fi

cdg() {
  local _cdg_selected
  _cdg_selected=$(ghq list | sort | fzf --preview "bat --style=numbers --color=always --line-range :500 $(ghq root)/{}/README.*") && cd "$(ghq root)/$_cdg_selected"
}
