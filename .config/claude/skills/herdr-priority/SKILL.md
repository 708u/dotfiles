---
name: herdr-priority
description: >-
  herdr-app の space に優先度 (P1, P2, P3) を設定し、sidebar に表示する。また、優先度を解除する。「この space を P1 にして」「優先度を付けて」「優先度を外して」といったリクエストに対して使用する。hc terminal (HC_TERMINAL_ID) で実行中のセッションが必要である。
---

# space の優先度

space の優先度は、その space 内の terminal に設定されている `space.priority` label のうち最も高い値になる。herdr-app の sidebar が優先度を表示して space を並べ替えるため、この skill では並べ替えを行わない。

## 1. 対象の space を特定する

ユーザーが space を指定していない場合、対象はこのセッションが実行されている space である。このセッションの terminal の label から space ID を取得する。

```bash
hc get "$HC_TERMINAL_ID" --json | jq -r '.labels["herdr.space"] // empty'
```

ユーザーが名前やタスクで別の space を指定した場合は、terminal を一覧表示し、`name`、`where`、`cwd` のいずれかが一致するものを選ぶ。`where` にはフォルダーと terminal のタイトルが表示される。別マシン上の terminal には `server/t16` のようにマシン名を含む address が付いている。`hc ls` は label を表示しないため、選んだ terminal から `hc get` で space ID を取得する。

```bash
hc ls --json | jq -r '.terminals[] | [.address, .name, .where, .cwd] | @tsv'
hc get <terminal> --json | jq -r '.labels["herdr.space"] // empty'
```

何も出力されない場合、その terminal は herdr-app の space に属していない。その場合、その terminal にのみ label を設定する。

複数の space が一致した場合は、どれを使うかユーザーに確認する。

## 2. space の優先度を設定する

space 内のすべての terminal に label を設定する。最も高い値が優先されるため、古い値が残っている terminal があると、優先度を下げたり削除したりしても古い優先度が維持されてしまう。`--label` はすべてのマシンの terminal を space ID で絞り込むため、別マシン上の space でも同じコマンドが使える。

```bash
space=<space ID>
hc ls --json --label "herdr.space=$space" | jq -r '.terminals[].address' |
  while read -r t; do hc label "$t" space.priority=P1 >/dev/null; done
```

優先度を削除する場合は、代わりに `space.priority=` を指定する。

## 3. space の優先度を報告する

space 内の各 terminal の優先度をユーザーに表示する。

```bash
hc ls --json --label "herdr.space=$space" | jq -r '.terminals[].address' |
  while read -r t; do hc get "$t" --json | jq -r '[.address, .labels["space.priority"] // ""] | @tsv'; done
```
