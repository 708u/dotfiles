#!/bin/bash
set -uo pipefail

# remote の接続が切れて端末が閉じても、Tailscale を接続し直すまで続ける
trap '' HUP

if [ $# -eq 0 ]; then
  echo "usage: $0 <command> [args...]" >&2
  exit 2
fi

connected() { [ "$(scutil --nc status Tailscale 2>/dev/null | head -n 1)" = Connected ]; }

wait_connected() {
  for _ in $(seq 60); do
    connected && return 0
    sleep 1
  done
  return 1
}

# アプリはログイン中のユーザーの GUI セッションで起動する必要がある
open_tailscale() {
  if [ "$(id -u)" -eq 0 ]; then
    launchctl asuser "$(id -u "$SUDO_USER")" sudo -u "$SUDO_USER" open -g -a Tailscale
  else
    open -g -a Tailscale
  fi
}

# 接続済みなら何もしない。
# 更新で network extension が入れ替わると、VPN の管理側が終了済みの extension を起動中とみなし、
# 接続中の状態から進まないことがある。いったん停止すると Tailscale が接続し直す
ensure_connected() {
  pgrep -xq Tailscale || open_tailscale
  wait_connected && return 0
  scutil --nc stop Tailscale
  wait_connected && return 0
  scutil --nc start Tailscale
  wait_connected && return 0
  echo "Tailscale に接続できていない: $(scutil --nc status Tailscale | head -n 1)" >&2
  return 1
}

# 更新前に切断していたなら、更新後も接続しない
was_connected=false
connected && was_connected=true

"$@"
status=$?

if $was_connected; then
  ensure_connected || status=1
fi
exit "$status"
