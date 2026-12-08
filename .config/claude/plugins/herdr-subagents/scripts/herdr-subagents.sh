#!/usr/bin/env bash
# SubagentStart / SubagentStop / SessionStart / SessionEnd フックとして呼ばれ、
# この terminal で動いている subagent の数を hc terminal の cc.subagents ラベルとして設定する。
# 足し引きのカウンタではなく agent_id ごとのファイルで数えるため、Stop の重複や
# 順序の入れ替わりがあっても件数がずれ続けない。
#
# session ID と transcript パスも cc.session ラベルと cc.transcript ラベルとして設定する。session が終了すると、terminal に残った
# shell が古い値を表示しないように、cc. で始まるすべてのラベルを削除する。
#
# 同じ terminal で実行される claude -p も HC_TERMINAL_ID を継承するため、
# 状態は session ごとに保持され、カウントは全 session の合計となる。中断されたなどの理由で
# SessionEnd が届かなかった session は、記録された claude プロセスが終了している場合、
# カウントする前に削除される。
set -uo pipefail

export PATH="/etc/profiles/per-user/708u/bin:/run/current-system/sw/bin:/opt/homebrew/bin:/usr/bin:/bin:$PATH"

[[ -n "${HC_TERMINAL_ID:-}" ]] && command -v hc >/dev/null || exit 0

terminal_key="hc-${HC_TERMINAL_ID//[^A-Za-z0-9_-]/_}"
state_dir="${XDG_STATE_HOME:-$HOME/.local/state}/claude-subagents/$terminal_key"

# 並列に起動した subagent の hook が同時に走ると、古い件数が後から届いて上書きしうる。
# 件数の集計と送信を lockf で直列にする
if [[ "${1:-}" == "--report" ]]; then
  for s in "$state_dir"/*/; do
    [[ -d "$s" ]] || continue
    pid="$(cat "$s/pid" 2>/dev/null)"
    if [[ -z "$pid" ]] || ! kill -0 "$pid" 2>/dev/null; then
      rm -rf "$s"
    fi
  done
  n=$(find "$state_dir" -type f -name '*.agent' 2>/dev/null | wc -l | tr -d ' ')
  count=""
  ((n > 0)) && count="$n"
  hc label "$HC_TERMINAL_ID" "cc.subagents=$count" </dev/null >/dev/null 2>&1
  exit 0
fi

# hook は sh -c を挟んで起動されることがあるため、親をたどって claude の process を探す
claude_pid() {
  local p=$PPID comm
  for _ in 1 2 3 4 5; do
    comm="$(ps -o comm= -p "$p" 2>/dev/null)"
    [[ "${comm##*/}" == claude ]] && { echo "$p"; return; }
    p="$(ps -o ppid= -p "$p" 2>/dev/null | tr -d ' ')"
    [[ -n "$p" && "$p" != 1 ]] || return
  done
}

# session の内部から実行された claude -p は、祖先に別の claude プロセスが存在する。
nested_session() {
  local p comm
  p="$(cat "$dir/pid" 2>/dev/null)"
  [[ -n "$p" ]] || return 1
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    p="$(ps -o ppid= -p "$p" 2>/dev/null | tr -d ' ')"
    [[ -n "$p" && "$p" != 1 ]] || return 1
    comm="$(ps -o comm= -p "$p" 2>/dev/null)"
    [[ "${comm##*/}" == claude ]] && return 0
  done
  return 1
}

input="$(cat)"
event="$(jq -r '.hook_event_name // empty' <<<"$input")"
raw_session_id="$(jq -j '.session_id // empty' <<<"$input")"
session_id="$(printf '%s' "$raw_session_id" | tr -c 'A-Za-z0-9_-' '_')"
agent_id="$(jq -j '.agent_id // empty' <<<"$input" | tr -c 'A-Za-z0-9_-' '_')"
[[ -n "$session_id" ]] || exit 0

dir="$state_dir/$session_id"
mkdir -p "$dir"
[[ -f "$dir/pid" ]] || claude_pid >"$dir/pid"
statusline_cache="${XDG_CACHE_HOME:-$HOME/.cache}/claude-statusline/$terminal_key"

case "$event" in
  SubagentStart)
    [[ -n "$agent_id" ]] && : >"$dir/$agent_id.agent"
    ;;
  SubagentStop)
    [[ -n "$agent_id" ]] && rm -f "$dir/$agent_id.agent"
    ;;
  SessionStart)
    # resume は同じ session_id を新しい process で使うため、前の process の記録を消す
    case "$(jq -r '.source // empty' <<<"$input")" in
      startup | resume)
        rm -f "$dir"/*.agent
        claude_pid >"$dir/pid"
        ;;
    esac
    # その内部で実行された claude -p がラベルを上書きしないよう、最も外側の session のみがラベルを設定する。
    if ! nested_session; then
      # NOTE: statusline がラベルを再送信するように、statusline のキャッシュファイルを削除する。
      rm -f "$statusline_cache"
      hc label "$HC_TERMINAL_ID" "cc.session=$raw_session_id" \
        "cc.transcript=$(jq -j '.transcript_path // empty' <<<"$input")" </dev/null >/dev/null 2>&1
    fi
    ;;
  SessionEnd)
    rm -rf "$dir"
    # この session がラベルを設定した場合にのみラベルを削除することで、session 内部での claude -p の
    # 実行が終了した際に外側の session のラベルが削除されないようにする。
    labels="$(hc get "$HC_TERMINAL_ID" --json </dev/null 2>/dev/null | jq -c '.labels // {}')"
    if [[ -n "$raw_session_id" && "$(jq -j '.["cc.session"] // empty' <<<"$labels")" == "$raw_session_id" ]]; then
      clear=()
      while IFS= read -r k; do
        clear+=("$k=")
      done < <(jq -r 'keys[] | select(startswith("cc."))' <<<"$labels")
      ((${#clear[@]} > 0)) && hc label "$HC_TERMINAL_ID" "${clear[@]}" </dev/null >/dev/null 2>&1
      # NOTE: statusline がラベルを再送信するように、statusline のキャッシュファイルを削除する。
      rm -f "$statusline_cache"
    fi
    ;;
  *)
    exit 0
    ;;
esac

lockf -s -t 5 "$state_dir/.lock" "$0" --report
