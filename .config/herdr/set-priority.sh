#!/usr/bin/env bash
# sidebar に表示する優先度を workspace に設定し、優先度が高い順に workspace を並び替える。
# 優先度が設定されていない workspace は、設定されている workspace の後ろに配置される。
#
# usage: set-priority.sh <P1|P2|P3|none> [workspace_id]
set -euo pipefail

herdr_bin=${HERDR_BIN_PATH:-herdr}
socket=${HERDR_SOCKET_PATH:-$HOME/.config/herdr/herdr.sock}

priority=${1:-}
workspace=${2:-${HERDR_WORKSPACE_ID:-}}
case "$priority" in
  P1 | P2 | P3 | none) ;;
  *)
    printf 'usage: %s <P1|P2|P3|none> [workspace_id]\n' "$(basename "$0")" >&2
    exit 2
    ;;
esac
if [[ -z $workspace ]]; then
  echo 'herdr の pane の外では workspace_id を指定してください' >&2
  exit 2
fi

# workspace ID を option の後ろに置くと、herdr が option をパースできない。
if [[ $priority == none ]]; then
  "$herdr_bin" workspace report-metadata "$workspace" --source manual-priority --clear-token priority >/dev/null
else
  "$herdr_bin" workspace report-metadata "$workspace" --source manual-priority --token "priority=$priority" >/dev/null
fi

# jq の sort_by は安定ソートであるため、同じ優先度の workspace は現在の順序を維持する。
order=$("$herdr_bin" workspace list |
  jq -r '.result.workspaces | sort_by(.number) | sort_by(.tokens.priority // "P9") | .[].workspace_id')

# herdr workspace には並び替え用のサブコマンドがないため、socket API の workspace.move を直接呼び出す。
i=0
while IFS= read -r id; do
  request=$(jq -cn --arg id "$id" --argjson i "$i" \
    '{id: "set-priority", method: "workspace.move", params: {workspace_id: $id, insert_index: $i}}')
  response=$(printf '%s\n' "$request" | nc -U -w 2 "$socket")
  if jq -e '.error' <<<"$response" >/dev/null; then
    printf '%s の移動に失敗した: %s\n' "$id" "$response" >&2
    exit 1
  fi
  i=$((i + 1))
done <<<"$order"
