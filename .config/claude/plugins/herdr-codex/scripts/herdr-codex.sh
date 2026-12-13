#!/usr/bin/env bash
# Codex hook として呼び出される。セッションの model、effort、context の使用率、branch を hc terminal の cc.model、cc.effort、cc.ctx、cc.branch ラベルに設定し、同じラベルを statusline が設定する Claude Code の場合と同様に herdr-app のサイドバーへ表示されるようにする。
set -uo pipefail

export PATH="/etc/profiles/per-user/708u/bin:/run/current-system/sw/bin:/opt/homebrew/bin:/usr/bin:/bin:$PATH"

[[ -n "${HC_TERMINAL_ID:-}" ]] && command -v hc >/dev/null || exit 0

input="$(cat)"
transcript="$(jq -j '.transcript_path // empty' <<<"$input")"
cwd="$(jq -j '.cwd // empty' <<<"$input")"
[[ -f "$transcript" ]] || exit 0

# rollout ファイルは増え続けるため、末尾から検索して最新のレコードを取得する。
latest() { tac "$transcript" | grep -m 1 -F "$1"; }

turn="$(latest '"type":"turn_context"')"
model="$(jq -j '.payload.model // empty' <<<"$turn" 2>/dev/null)"
[[ -n "$model" ]] || model="$(jq -j '.model // empty' <<<"$input")"
effort="$(jq -j '.payload.effort // empty' <<<"$turn" 2>/dev/null)"
# 使用量は Codex TUI と同じ方法で計算する。つまり、使用量とウィンドウの両方から固定のベースラインを除外する。
ctx="$(latest '"type":"token_count","info":{' | jq -j '.payload.info
  | (.model_context_window // 0) as $w | (.last_token_usage.total_tokens // 0) as $t
  | if $w > 12000 then ([($t - 12000), 0] | max) * 100 / ($w - 12000) | round | tostring else empty end' 2>/dev/null)"
branch="$(git -C "${cwd:-.}" rev-parse --abbrev-ref HEAD 2>/dev/null)"

payload="${model}	${effort}	${ctx}	${branch}"
# NOTE: これは statusline.sh が使用するファイルである。herdr-subagents hook がラベルをクリアするときにこのファイルを削除するため、値が再度送信される。
sent="${XDG_CACHE_HOME:-$HOME/.cache}/claude-statusline/hc-${HC_TERMINAL_ID//[^A-Za-z0-9_-]/_}"
[[ "$(cat "$sent" 2>/dev/null)" == "$payload" ]] && exit 0

# 共有 app-server daemon が実行する hook は、daemon を起動した terminal の HC_TERMINAL_ID を継承するため、この hook がその terminal で実行中のプログラムの子孫である場合にのみラベルを設定する。
foreground="$(hc get "$HC_TERMINAL_ID" --json </dev/null 2>/dev/null | jq -r '.foreground.pid // empty')"
p=$PPID
until [[ -n "$foreground" && "$p" == "$foreground" ]]; do
  p="$(ps -o ppid= -p "$p" 2>/dev/null | tr -d ' ')"
  [[ -n "$p" && "$p" != 0 && "$p" != 1 ]] || exit 0
done

mkdir -p "${sent%/*}"
printf '%s' "$payload" >"$sent"
hc label "$HC_TERMINAL_ID" "cc.model=${model}" "cc.effort=${effort}" "cc.ctx=${ctx}" "cc.branch=${branch}" \
  </dev/null >/dev/null 2>&1
exit 0
