---
name: clean-worktree
description: >-
  マージ済みの git worktree を一括削除し、対応する hc terminal も終了する。削除された worktree を CWD とするシェルが残ると、mise が check_working_directory でクラッシュし続けるため、worktree と一緒に terminal を終了する必要がある。「clean worktrees」「worktree 掃除」「twig clean」「不要な worktree 削除」「古い space 閉じて」「merged branches 整理」や、mise がクラッシュしている状況、ReportCrash の負荷が高い状況で使用する。
---

# Clean Worktree

`twig clean` でマージ済みの worktree を削除し、対応する hc terminal を終了するスキルである。

削除された worktree のディレクトリを CWD とするシェルセッションが残ると、mise の activate hook が `check_working_directory` でパニックを起こし、ReportCrash が CPU を消費し続ける。このスキルは、worktree の削除と terminal の終了をセットで行うことでこの問題を防ぐ。

## 処理フロー

### 1. 候補の確認

```bash
twig clean -v --check
```

出力をユーザーに提示する。
出力には次の情報が含まれる。

- 削除候補のブランチ一覧
- スキップされたブランチとその理由 (未コミット変更、未マージなど)
- 出力が `No worktrees to clean` の場合、ステップ 2 をスキップしてステップ 3 に進む

ユーザーが未マージのものも含めたい場合は次のオプションを使う。

- `--force` (`-f`): 未マージ・未コミットも対象
- `--force --force` (`-ff`): ロック済みも対象
- `--stale`: upstream-gone のブランチを対象

削除対象があるか確認し、実行してよいかユーザーに確認を取る。

### 2. worktree の削除

ユーザーの確認後に実行する。

```bash
twig clean -v --yes
```

出力から削除されたブランチ名を抽出する。
各削除行は以下の形式:

```txt
Removed worktree and branch: <branch-name>
```

`<branch-name>` を記録しておく。

### 3. hc terminal の終了

twig clean の結果にかかわらず、このステップを必ず実行する。削除された worktree をディレクトリとしている hc terminal を終了する。セッションが hc terminal 上で実行されていない場合 (`HC_TERMINAL_ID` が設定されていない場合) は、このステップをスキップしてその旨を報告する。

#### 3a. 削除された worktree のパスの特定

ステップ 2 の出力からブランチ名を取得し、worktree ディレクトリのルールからパスを組み立てる。

worktree パスのルール:
`<repo-root>-worktree/<branch-name>`

手動やその他の方法で削除された worktree も対象である。terminal のディレクトリが worktree ディレクトリのルール (`<repo>-worktree/` を含むパス) に一致する場合、そのディレクトリがファイルシステム上に実際に存在するかどうかを確認する。

#### 3b. terminal のディレクトリの確認

実行中の terminal を、それぞれが現在開いているディレクトリと合わせて一覧表示する。

```bash
hc ls --json | jq -r '.terminals[].address' | while read -r t; do
  hc get "$t" --json | jq -r '[.address, .name // "-", .foreground.cwd // .cwd] | @tsv'
done
```

ディレクトリがステップ 2 で削除された worktree のパス、worktree ディレクトリのルールに一致して存在しなくなったパス、またはそれらのサブディレクトリである terminal を選び出す。呼び出し元の terminal (`$HC_TERMINAL_ID`) は除外する。

別マシン上の terminal のアドレスは `<machine>/t7` の形式である。そのマシン上にディレクトリが存在するかどうかは `hc exec --on <machine> -- test -d <path>` で確認する。

#### 3c. terminal の終了

対象の terminal とそのディレクトリをユーザーに提示し、確認を得たうえで各 terminal を終了する。

```bash
hc kill <address>
hc rm <address>
```

### 4. 完了報告

以下をまとめて報告する。

- 削除された worktree とブランチ名
- 終了した hc terminal (twig clean によるものと、存在しない CWD によるものを区別する)
- スキップされたブランチとその理由 (該当する場合)

## 注意点

- `twig clean` は git リポジトリ内で実行する必要がある。
  カレントディレクトリが対象リポジトリでない場合は `twig clean -C <path>` を使用する。
- 複数リポジトリに worktree がある場合は、どのリポジトリを対象にするかユーザーに確認する。
- 呼び出し元の terminal は終了しない。
