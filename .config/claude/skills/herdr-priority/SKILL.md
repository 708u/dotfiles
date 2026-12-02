---
name: herdr-priority
description: >-
  herdr workspace に優先度 (P1、P2、P3) を設定して sidebar に表示し、優先度が高い順に workspace を並び替える。優先度の削除も行う。「この workspace を P1 にして」「優先度を付けて」「優先度を外して」「workspace を優先度順に並べて」といった依頼で使う。HERDR_ENV=1 が必要。
---

# herdr workspace の優先度

herdr の sidebar に表示される優先度を workspace に設定し、優先度順に workspace を並び替える。

## 手順

### 1. 対象の workspace を特定する

ユーザーが workspace を指定しない場合、このセッションが実行されている workspace が対象となる。ID を省略すると、スクリプトは `$HERDR_WORKSPACE_ID` を使用する。

ユーザーがラベルやタスク名で別の workspace を指定した場合は、workspace の一覧を取得して一致するものを選択する。

```bash
herdr workspace list \
  | jq -r '.result.workspaces[] | [.workspace_id, .label, .tokens.topic // "", .tokens.priority // ""] | @tsv'
```

複数の workspace が一致した場合は、どれを使うかユーザーに確認する。

### 2. 優先度を設定する

```bash
~/.config/herdr/set-priority.sh <P1|P2|P3|none> [workspace_id]
```

`none` を指定すると優先度が削除される。設定後、スクリプトは P1、P2、P3、優先度なしの順に workspace を並び替える。同じ優先度の workspace は現在の順序を維持する。

対象となるのは、このセッションが接続している herdr server 上の workspace のみである。他のマシン上の workspace は並び替えられない。

### 3. 報告する

新しい順序をユーザーに表示する。

```bash
herdr workspace list \
  | jq -r '.result.workspaces[] | [.number, .label, .tokens.priority // "", .tokens.topic // ""] | @tsv'
```
