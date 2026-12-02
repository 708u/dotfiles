#!/usr/bin/env bash
# 現在のディレクトリか ghq で管理している repository を選んで、新しい workspace を作る。
# 作成先は表示中の machine (この script を実行している herdr server) を既定とし、
# tab で herdr machine に保存した machine へ順に切り替える。
# ← と → を使って、新しい workspace の優先度を P1 から P3 の間で選択する。
#
# 既存の workspace への移動は workspace picker と goto に任せ、ここでは常に新しく作る。
# 別の machine に作ったときは client の表示を移せないため、作成したことを通知する。
#
# usage: open-workspace.sh
#        open-workspace.sh list <state-file>   fzf の候補を出力する
#        open-workspace.sh next <state-file>   作成先を次の machine に進める
#        open-workspace.sh move-priority <priority-file> <-1|1> 新しい workspace の優先度の数値を 1 増減する
#        open-workspace.sh prompt <state-file> <priority-file> fzf の prompt を出力する
#
# state-file には作成先の machine の label を 1 行で保存する。空は表示中の machine を表す。
# priority-file には新しい workspace の優先度を 1 行で保存する。
set -uo pipefail

herdr_bin=${HERDR_BIN_PATH:-herdr}
tab=$'\t'

# 指定した machine に向けて herdr の API を呼ぶ。空のときは表示中の machine に向ける。
herdr_at() {
  local machine=$1
  shift
  if [[ -n $machine ]]; then
    "$herdr_bin" --machine "$machine" "$@"
  else
    "$herdr_bin" "$@"
  fi
}

machine_target() {
  "$herdr_bin" machine list --json | jq -r --arg m "$1" '.[] | select(.label == $m) | .target' | head -1
}

machines() {
  "$herdr_bin" machine list --json | jq -r '.[] | select(.enabled) | .label'
}

# repository の絶対パスと ghq list と同じ形式の名前を tab 区切りで出力する。
# ghq list は ghq root 以下をすべて走査して popup の表示が遅くなるため、host/owner/repo の階層にある
# .git ディレクトリを glob で探す。linked worktree は .git がファイルなので含まれない。
# remote でも実行するため、展開は実行する側の shell に任せる。
# ghq root は呼び出しに時間がかかるため、呼び出し側で求めた値を ghq_root で受け取れるようにする。
# shellcheck disable=SC2016
repos_script='root=${ghq_root:-$(ghq root)} && for g in "$root"/*/*/*/.git/; do [ -d "$g" ] || continue; d=${g%/.git/}; printf "%s\t%s\n" "$d" "${d#"$root"/}"; done'

# 表示中の machine では、第 2 引数に ghq root を渡す。
repos() {
  local machine=$1 target out
  if [[ -z $machine ]]; then
    ghq_root=$2 sh -c "$repos_script"
    return
  fi
  target=$(machine_target "$machine")
  [[ -n $target ]] || return 1
  # remote の login shell が zsh だと、glob に一致するものが無いときにエラーになるため、sh に標準入力で渡す。
  # remote の shell の設定によって端末の制御文字が出力に混ざるため、先頭で改行して
  # 制御文字を別の行に分け、パスで始まる行だけを残す。
  out=$(ssh -o BatchMode=yes -o ConnectTimeout=5 "$target" "printf '\n'; exec sh -s" <<<"$repos_script" 2>/dev/null) || return 1
  grep '^/' <<<"$out" || true
}

# 現在のディレクトリが属する repository の ghq list の名前を出力する。
# linked worktree や subdirectory でも元の repository の名前にする。
cwd_repo() {
  local common root dir
  common=$(git -C "$cwd" rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || return 0
  root=$(ghq root)
  dir=${common%/.git}
  case "$dir" in ("$root"/*) printf '%s\n' "${dir#"$root"/}" ;; esac
}

# 現在のディレクトリを表示用に短縮する。ghq root 配下は repository の行と表記を揃えて相対パスにする。
cwd_label() {
  local root=$1
  case "$cwd" in
    ("$root"/*) printf '%s\n' "${cwd#"$root"/}" ;;
    ("$HOME" | "$HOME"/*) printf '~%s\n' "${cwd#"$HOME"}" ;;
    (*) printf '%s\n' "$cwd" ;;
  esac
}

# 種別、パス、表示の 3 列を tab 区切りで出力する。fzf には表示の列だけを見せる。
# 表示中の machine では現在のディレクトリを先頭に置く。
# 別の machine では、現在のディレクトリと同じ repository を先頭に置き、enter だけで選べるようにする。
list() {
  local machine=$1 all pin="" path name root=""
  if [[ -z $machine ]]; then
    root=$(ghq root)
    printf 'cwd\t%s\t+ %s\n' "$cwd" "$(cwd_label "$root")"
  else
    pin=$(cwd_repo)
  fi
  if ! all=$(repos "$machine" "$root"); then
    printf 'error\t\t! %s に接続できない\n' "$machine"
    return
  fi
  [[ -n $all ]] || return 0
  while IFS="$tab" read -r path name; do
    [[ -n $pin && $name == "$pin" ]] && printf 'repo\t%s\t  %s\n' "$path" "$name"
  done <<<"$all"
  while IFS="$tab" read -r path name; do
    [[ -n $pin && $name == "$pin" ]] || printf 'repo\t%s\t  %s\n' "$path" "$name"
  done <<<"$all"
}

next() {
  local state=$1 current found="" m
  local candidates=("")
  current=$(cat "$state")
  # 表示中の machine を表す空の値を先頭に置き、末尾の次は先頭に戻す。
  while IFS= read -r m; do
    candidates+=("$m")
  done < <(machines)
  for m in "${candidates[@]}"; do
    if [[ -n $found ]]; then
      printf '%s\n' "$m" >"$state"
      return
    fi
    [[ $m == "$current" ]] && found=1
  done
  : >"$state"
}

move_priority() {
  local n
  n=$(sed 's/^P//' "$1")
  echo "P$(( (n - 1 + $2 + 3) % 3 + 1 ))" >"$1"
}

# 表示中の machine には herdr machine の label が無く、Local と呼ぶと server で実行したときに
# 手元のマシンと紛らわしいため、hostname で示す。
prompt() {
  local machine priority p color choices=""
  machine=$(cat "$1")
  priority=$(cat "$2")
  for p in P1 P2 P3; do
    if [[ $p == "$priority" ]]; then
      # NOTE: 色は config.toml の $priority の rules と揃える。
      case "$p" in
        P1) color='224;108;117' ;;
        P2) color='229;192;123' ;;
        P3) color='152;195;121' ;;
      esac
      choices+="\e[1;38;2;${color}m${p}\e[0m "
    else
      choices+="\e[2m${p}\e[0m "
    fi
  done
  printf "%s ${choices}workspace> " "${machine:-$(hostname -s)}"
}

cwd=${HERDR_ACTIVE_PANE_CWD:-$PWD}

case "${1:-}" in
  list) list "$(cat "$2")"; exit ;;
  next) next "$2"; exit ;;
  move-priority) move_priority "$2" "$3"; exit ;;
  prompt) prompt "$2" "$3"; exit ;;
esac

state=$(mktemp)
priority_state=$(mktemp)
echo P2 >"$priority_state"
trap 'rm -f "$state" "$priority_state"' EXIT
self=$(cd "$(dirname "$0")" && pwd)/$(basename "$0")

while :; do
  # 接続できない行を選んだときは、選んでいた machine の候補を出し直す。
  machine=$(cat "$state")
  out=$(list "$machine" | fzf --prompt "$(prompt "$state" "$priority_state")" --delimiter '\t' --with-nth 3 --tiebreak index \
    --bind "tab:execute-silent('$self' next '$state')+reload('$self' list '$state')+transform-prompt('$self' prompt '$state' '$priority_state')" \
    --bind "left:execute-silent('$self' move-priority '$priority_state' -1)+transform-prompt('$self' prompt '$state' '$priority_state')" \
    --bind "right:execute-silent('$self' move-priority '$priority_state' 1)+transform-prompt('$self' prompt '$state' '$priority_state')" \
    --header 'enter: 新しく作る / tab: 作成先の machine を切り替える / ←→: 優先度を選択する') || exit 0
  machine=$(cat "$state")
  kind=$(cut -f1 <<<"$out")
  dir=$(cut -f2 <<<"$out")
  [[ $kind == error ]] || break
done
priority=$(cat "$priority_state")
# 以降は exec で終わり EXIT の trap が実行されないため、ここで消す。
rm -f "$state" "$priority_state"
[[ -n $dir ]] || exit 0
label=$(basename "$dir")

out=$(herdr_at "$machine" workspace create --cwd "$dir" --label "$label" --focus) || exit 1
workspace=$(jq -r '.result.workspace.workspace_id' <<<"$out")
pane=$(jq -r '.result.root_pane.pane_id' <<<"$out")
set_priority="$(dirname "$(readlink -f "$0")")/set-priority.sh"
if [[ -z $machine ]]; then
  "$set_priority" "$priority" "$workspace"
else
  # set-priority.sh は実行したマシンの herdr server の socket 経由で workspace を並び替えるため、workspace を作った machine で実行する。
  # その machine の dotfiles に無くても動くよう、標準入力で渡す。
  target=$(machine_target "$machine")
  if ! ssh -o BatchMode=yes -o ConnectTimeout=5 "$target" "exec bash -s -- $(printf '%q ' "$priority" "$workspace")" \
    <"$set_priority" >/dev/null 2>&1; then
    # SSH で接続できない場合は、優先度のみを設定する。
    herdr_at "$machine" workspace report-metadata "$workspace" --source manual-priority --token "priority=$priority" >/dev/null
  fi
fi
# c は claude に展開される abbr である。シェルの起動前に送信されても、入力内容のまま残り、プロンプトが表示された後に展開される。
herdr_at "$machine" pane run "$pane" c >/dev/null || exit 1
[[ -n $machine ]] || exit 0
exec "$herdr_bin" notification show "$machine に $label を作成した" --body 'goto で移動できる'
