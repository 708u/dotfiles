#!/usr/bin/env bash
# worktree を作成し、hc の terminal で Claude Code を起動して prompt を渡す。
# 結果は status=... の 1 行で出力し、失敗時のみ画面の末尾を続けて出力する。
#
# usage: spawn.sh [--pre-run <command>] [--source <branch>] [--machine <name>] <branch> <prompt-file>
#
# --machine を指定すると、hc machine に追加したマシンへ script と prompt を転送し、
# remote の同じパスにある repository でこの script を実行する。
# --remote-base は remote 側の実行で内部的に使う。
set -euo pipefail

pre_run=""
source_branch=""
machine=""
remote_base=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --pre-run) pre_run="$2"; shift 2 ;;
    --source) source_branch="$2"; shift 2 ;;
    --machine) machine="$2"; shift 2 ;;
    --remote-base) remote_base="$2"; shift 2 ;;
    *) break ;;
  esac
done

if [[ $# -ne 2 ]]; then
  echo "status=error reason=usage"
  exit 1
fi
branch="$1"
prompt_file="$2"

if [[ ! -s "$prompt_file" ]]; then
  echo "status=error reason=prompt_file_not_found path=$prompt_file"
  exit 1
fi

# 停止している core はどの hc コマンドでも起動し、その core はこのプロセスの環境変数を以降に開くすべての terminal に引き継ぐ。hc を実行する前に、core が起動していることを確認する。
core_running() {
  bun -e 'const s = require("net").connect(process.argv[1]); s.on("connect", () => process.exit(0)); s.on("error", () => process.exit(1));' "$HOME/.local/state/herdr-core/default/default.sock" 2>/dev/null
}

# set -e で途中の command が失敗しても、呼び出し側が status 行で分岐できるようにする
summary=""
trap 'echo "status=error ${summary:+$summary }command=$BASH_COMMAND"' ERR

repo_root=$(git rev-parse --show-toplevel)

if [[ -n "$machine" ]]; then
  if ! core_running; then
    echo "status=error reason=core_not_running"
    exit 1
  fi
  if ! hc machine ls --json | jq -e --arg m "$machine" '.machines[] | select(.name == $m)' >/dev/null; then
    echo "status=error reason=machine_not_found machine=$machine"
    exit 1
  fi
  # remote でも ghq により $HOME からの相対パスが同じ位置に clone されている前提とする
  if [[ "$repo_root" != "$HOME"/* ]]; then
    echo "status=error reason=repo_outside_home path=$repo_root"
    exit 1
  fi
  rel="${repo_root#"$HOME"/}"
  base="${source_branch:-$(git symbolic-ref --short refs/remotes/origin/HEAD | sed 's|^origin/||')}"
  summary="machine=$machine"
  if ! hc exec --on "$machine" -- test -d "$rel"; then
    echo "status=error reason=remote_repo_not_found path=~/$rel machine=$machine"
    exit 1
  fi

  # remote の dotfiles が古くても手元と同じ処理になるよう、script 自体も転送する
  remote_dir=$(hc exec --on "$machine" -- mktemp -d)
  hc file write --on "$machine" "$remote_dir/spawn.sh" <"$0" >/dev/null
  hc file write --on "$machine" "$remote_dir/prompt.txt" <"$prompt_file" >/dev/null

  args=(--remote-base "$base")
  [[ -n "$pre_run" ]] && args+=(--pre-run "$pre_run")
  args+=("$branch" "$remote_dir/prompt.txt")

  # remote の status 行は remote 側の script が出力するため、ここでは失敗を ERR trap に渡さない
  trap - ERR
  set +e
  hc exec --on "$machine" --cwd "$rel" -- bash "$remote_dir/spawn.sh" "${args[@]}" | sed "/^status=/s/\$/ machine=$machine/"
  code="${PIPESTATUS[0]}"
  hc exec --on "$machine" -- rm -rf "$remote_dir" >/dev/null 2>&1
  exit "$code"
fi

source_args=()
[[ -n "$source_branch" ]] && source_args=(--source "$source_branch")
if [[ -n "$remote_base" ]]; then
  git fetch -q origin "$remote_base"
fi
worktree=$(twig add "$branch" -q ${source_args[@]+"${source_args[@]}"})
summary="worktree=$worktree"
if [[ -n "$remote_base" ]]; then
  # twig は main worktree の HEAD から branch を作るため、取得した最新の base に合わせる
  git -C "$worktree" reset -q --keep "origin/$remote_base"
fi

# trust dialog が表示されると Claude Code が prompt を受け付けないため、事前に承認済みにする
jq --arg path "$worktree" '
  .projects //= {} |
  .projects[$path] = ((.projects[$path] // {}) + {
    "hasTrustDialogAccepted": true,
    "hasTrustDialogHooksAccepted": true,
    "hasClaudeMdExternalIncludesApproved": true,
    "hasClaudeMdExternalIncludesWarningShown": true
  })
' ~/.claude.json >~/.claude.json.tmp && mv ~/.claude.json.tmp ~/.claude.json

if ! core_running; then
  echo "status=no_core worktree=$worktree"
  exit 0
fi

label="${branch//\//-}"
# agent 名は [a-z][a-z0-9_-]{0,31} に一致し、起動中の agent の中で一意である必要がある
base=$(tr '[:upper:]' '[:lower:]' <<<"$label" | tr -c 'a-z0-9_\n-' '-' | cut -c1-29)
[[ "$base" =~ ^[a-z] ]] || base="a$base"
agent="$base"
n=2
while [[ $(hc get "$agent" --json 2>/dev/null | jq -r '.state // empty') == live ]]; do
  agent="$base-$n"
  n=$((n + 1))
done
summary="$summary agent=$agent"

space_labels=(--label "herdr.space=$agent")
# remote のマシンでは、HC_TERMINAL_ID はタスクが開始された元の terminal を指していないため、親の space は script がローカルマシンで実行された場合にのみ渡される。
if [[ -z "$remote_base" && -n "${HC_TERMINAL_ID:-}" ]]; then
  parent_space=$(hc get "$HC_TERMINAL_ID" --json 2>/dev/null | jq -r '.labels["herdr.space"] // empty' || true)
  [[ -n "$parent_space" ]] && space_labels+=(--label "space.parent=$parent_space")
fi

if [[ -n "$pre_run" ]]; then
  pre=$(hc run --bg --no-parent --json --cwd "$worktree" "${space_labels[@]}" -- /bin/zsh -lic "$pre_run" | jq -r '.address')
  hc wait "$pre" --timeout 600 >/dev/null 2>&1 || true
  code=$(hc get "$pre" --json | jq -r 'if .state == "finished" then (.exit_code // 1) else "timeout" end')
  if [[ "$code" != 0 ]]; then
    echo "status=pre_run_failed exit=$code $summary terminal=$pre"
    hc read --lines 20 "$pre"
    exit 1
  fi
  hc rm "$pre" >/dev/null 2>&1 || true
fi

# hc から起動されたプログラムには、core のログイン環境しか引き継がれない。シェルの設定ファイルが export する変数や PATH も引き継がれるように、対話型ログインシェル経由で起動する。
terminal=$(hc run --bg --no-parent --json --name "$agent" --cwd "$worktree" "${space_labels[@]}" -- /bin/zsh -lic 'exec "$@"' zsh claude --permission-mode auto "$(cat "$prompt_file")" | jq -r '.address')
summary="$summary terminal=$terminal"

ready=""
for _ in $(seq 1 120); do
  info=$(hc get "$terminal" --json)
  [[ $(jq -r '.state' <<<"$info") == live ]] || break
  if [[ -n $(jq -r '.status.state // empty' <<<"$info") ]]; then
    ready=1
    break
  fi
  sleep 0.5
done
if [[ -z "$ready" ]]; then
  echo "status=agent_not_ready $summary"
  hc read --lines 20 "$terminal"
  exit 1
fi
echo "status=started $summary"
