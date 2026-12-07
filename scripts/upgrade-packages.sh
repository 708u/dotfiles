#!/bin/bash
set -euo pipefail

brew upgrade

# MAS のアプリの更新には root が必要で、Tailscale を更新する間は remote の接続が切れる。
# 接続が切れても Tailscale の再接続処理に進むよう、更新と再接続の確認を 1 回の sudo で行う
dir=$(dirname "$0")
sudo "$dir/keep-tailscale-connected.sh" "$dir/upgrade-mas-apps.sh"
