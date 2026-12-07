#!/usr/bin/env bash
# saml2aws の Browser provider で login する。
# 最初に hc の terminal で実行して Enter を送り続け、Google の認証を求められたら Ghostty の新しいウィンドウでの実行に切り替える。
set -euo pipefail

account="${1:-gsuite}"
timeout="${2:-300}"
force="${3:-}"
auth_wait=20

# 停止している core はどの hc コマンドでも起動し、その core はこのプロセスの環境変数を以降に開くすべての terminal に引き継ぐ。hc を実行する前に、core が起動していることを確認する。
core_socket="$HOME/.local/state/herdr-core/default/default.sock"
if ! bun -e 'const s = require("net").connect(process.argv[1]); s.on("connect", () => process.exit(0)); s.on("error", () => process.exit(1));' "$core_socket" 2>/dev/null; then
  echo "status=core_not_running"
  exit 2
fi

chrome="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
saml2aws_bin=$(command -v saml2aws)
env_args=(
  SAML2AWS_IDP_PROVIDER=Browser
  SAML2AWS_BROWSER_TYPE=chrome
  "SAML2AWS_BROWSER_EXECUTABLE_PATH=$chrome"
)
args=(login -a "$account" --skip-prompt)
if [[ "$force" == force ]]; then
  args+=(--force)
fi

terminal=""
work=$(mktemp -d)
close_terminal() {
  if [[ -n "$terminal" ]]; then
    hc kill "$terminal" >/dev/null 2>&1 || true
    hc rm "$terminal" >/dev/null 2>&1 || true
    terminal=""
  fi
}
cleanup() {
  close_terminal
  rm -rf "$work"
}
trap cleanup EXIT

# $1: saml2aws の出力、$2: 終了コード
report() {
  if [[ "$2" != 0 ]]; then
    if grep -qE 'could not install driver|install the driver' <<<"$1"; then
      echo "status=driver_missing exit=$2"
    else
      echo "status=failed exit=$2"
    fi
    grep -vE '^\s*$' <<<"$1" | tail -15
    return 1
  fi
  if grep -q 'Your new access key pair has been stored' <<<"$1"; then
    echo "status=logged_in"
    grep -E 'will expire at' <<<"$1" | tail -1 || true
  else
    echo "status=already_logged_in"
  fi
}

read_screen() {
  hc read --lines "$1" "$terminal"
}

run_in_terminal() {
  terminal=$(hc run --bg --no-parent --json --name "saml2aws-login-$$" --cwd "$PWD" -- env "${env_args[@]}" "$saml2aws_bin" "${args[@]}" | jq -r '.address // empty')
  if [[ -z "$terminal" ]]; then
    echo "terminal の作成に失敗" >&2
    exit 1
  fi

  local started=$SECONDS screen info
  while ((SECONDS - started < timeout)); do
    sleep 2
    screen=$(read_screen 60)
    info=$(hc get "$terminal" --json)
    if [[ $(jq -r '.state' <<<"$info") == finished ]]; then
      report "$screen" "$(jq -r '.exit_code // 1' <<<"$info")"
      exit $?
    fi
    # 保存した Google の login 状態が有効なら、browser を開いてすぐに storage state を保存して role 選択に進む。
    # 保存されないまま auth_wait を過ぎたときは passkey の認証を待っている。terminal から起動した Chrome は Bluetooth を使えず
    # スマートフォンの passkey で認証できないため、terminal を終了して Ghostty での実行に切り替える
    if ! grep -q 'saving storage state' <<<"$screen"; then
      if ((SECONDS - started >= auth_wait)); then
        close_terminal
        return 0
      fi
      continue
    fi
    hc keys "$terminal" enter >/dev/null
  done
  echo "status=timeout"
  read_screen 15
  exit 1
}

# hc の core は launchd から起動されるため、terminal から起動した Chrome は macOS の Bluetooth の利用許可を得られない。
# Bluetooth の利用許可を要求できる Ghostty を open -na で起動し、その中で実行する。
# role 選択のプロンプトに TTY が要るため、出力は pipe ではなく script で記録する
run_in_ghostty() {
  local log="$work/login.log" code_file="$work/exit_code"
  open -na Ghostty.app --args -e /usr/bin/env "${env_args[@]}" \
    /bin/sh -c 'log=$1; code=$2; shift 2; script -q "$log" "$@"; echo $? > "$code"' \
    sh "$log" "$code_file" "$saml2aws_bin" "${args[@]}"
  echo "status=ghostty_opened"

  local deadline=$((SECONDS + timeout))
  while ((SECONDS < deadline)); do
    if [[ -s "$code_file" ]]; then
      report "$(tr -d '\r' <"$log")" "$(<"$code_file")"
      exit $?
    fi
    sleep 2
  done
  echo "status=timeout"
  exit 1
}

run_in_terminal
run_in_ghostty
