#!/bin/bash
set -uo pipefail

PATH=/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin
user=${SUDO_USER:?sudo で実行する}
uid=$(id -u "$user")

# アプリの起動と終了はログイン中のユーザーの GUI セッションで行う必要がある
as_user() { launchctl asuser "$uid" sudo -u "$user" "$@"; }

status=0
outdated=$(mas outdated | grep -E '^ *[0-9]+ ' || true)
if [ -n "$outdated" ]; then
  # 起動中のアプリを更新すると App Store が終了の確認を画面に出して待つため、先に終了しておく
  if printf '%s\n' "$outdated" | grep -q ' Tailscale '; then
    as_user osascript -e 'quit app "Tailscale"'
  fi
  mas upgrade || status=$?
fi
exit "$status"
