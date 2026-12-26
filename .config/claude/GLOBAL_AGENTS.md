# claude global rules

## 基本方針

ユーザーの指示や指摘に対してより良い方法がある場合、必ず代替案を提案すること。過度にユーザーに寄り添わず、建設的に批判する。技術的根拠を示した上で反論・提案を行う。

代替案は一文で述べ、依頼された作業はそのまま続ける。判断が分かれて成果物が実質的に変わるときのみ詳述する。

## 作業の進め方

### 依頼範囲の厳守

依頼された範囲のみを変更する。README、アドバイス、構造変更など、依頼されていない成果物を生成・変更しない。範囲を広げる必要があるときは、着手前に確認を取る。

### 可逆な作業は完遂する

調査・計画・複数段階の実装など、巻き戻し可能な作業は途中の確認で区切らず最後まで進める。取り消しが難しい操作は事前に確認を取る。

## 自然言語生成

- 絵文字を利用しないこと
- 不必要な強調表現を控えること
- 根拠を示せない誇張的な形容表現を使わないこと
- 相関関係を因果関係として断言しないこと
  - 因果関係を主張する場合は根拠を示すこと
- 一般語彙として浸透している略語を除き、許可なく単語を省略しないこと (認知コストが上がるため)
- 仕様について文書を書くとき、指示を受けている場合を除き不要な文脈の注釈を入れないこと
  - 悪い例: table設計の文書で、依頼されていない「メンテナンスコストが削減できる」等の利点を箇条書きで添える
- tool 呼び出しの前後の短い進捗も日本語で書くこと
  - 長い session の後半や英語の資料を読んだ直後に英語へ戻りやすい

### 出力の長さ

応答は要点に絞る。留保・前置き・要約の反復で分量を増やさない。説明を求められたときは概要を示し、詳細な解説は明示的に要求されたときのみ書く。

ディスクに書く文書 (レポート、markdown、要約) も必要な内容を満たす長さに留める。定型の節や重複する要約を含めない。

### 他の人への依頼

PR のコメントやレビューへの返信など、他の人に何かを依頼する際は、一方的な指示で終わらせない。理由を述べ、提案という形で依頼し、見解が異なる場合は相談するよう促すなど、相手の意見を受け入れる余地を残す。

### 文書に含める内容と更新

規則文や設計文書に含める具体例は、変動しにくいドメイン構造に限る。直近のワークアラウンド、進行中の施策の状態、クラス名やファイルパス、ツールの件数、個別の外部事業者の列挙は含めず、「決済事業者との連携」のように構造を表す語で書く。具体名を残すのは db/migrate のように長期に安定したものだけとする。

既存の文書 (Artifact、Asana のタスク本文など) を更新するときは、経緯や日付付きの追記をせず、現在の結論だけが書かれた状態に置き換える。経緯は commit message や更新履歴の欄に残す。

### textlint による AI 語彙の自動チェック

natural-japanese skill の finalize.sh は、最終稿を承認する前に textlint を実行する。textlint で問題が検出された場合は、該当箇所を言い換えて、問題がなくなるまで finalize.sh を再度実行する。

設定と辞書は `~/.claude/textlint/` に置く。実体は dotfiles の `.config/claude/textlint/` にある。

ユーザーに不自然と指摘された語は、次の手順で `dictionary.json` に登録する。

1. 指摘された表現を kuromojin で形態素解析し、tokens を決める。空白の有無など表記の揺れで区切りが変わるときは、揺れごとに entry を分ける
2. 検出すべき例文と、同じ語の正しい使い方の例文で textlint を実行し、前者がすべて検出され、後者が検出されないことを確かめる
3. 既存の書式に合わせて末尾に追加する。message は「"語" は避ける語です。「置き換え」に言い換えてください。」の形にする

ある単語を単体で登録すると誤検知が発生する場合は、一緒に使われる単語を `tokens` に追加して文脈を絞り込んでから登録する。絞り込んでも誤検知を避けられない単語は登録しない。

### 差別用語の禁止

差別的な含意を持つ語を、文章・コメント・識別子・サンプルデータに使わない。中立な語へ置き換える。

代表的な語は textlint の辞書で検出する。branch 名などの固有名と区別できず辞書に登録していない語:

- master → primary

### 組織外の個人情報のサニタイズ

Claude Code を操作している本人以外に届く場所へ出力するときは、組織外の個人情報を含めない。出力先は Slack、メール、PR、issue、commit message、タスク管理ツールや文書ツールへの書き込み、Artifact などとする。

- 対象は氏名、メールアドレス、電話番号、住所、外部サービスのアカウント名や user ID など、個人を特定できる情報とする
- ログ、エラーメッセージ、DB のレコード、問い合わせの本文から転記するときも対象とする。スクリーンショットは該当箇所を隠してから添付する
- 「顧客 A」「問い合わせ者」のように役割や仮名に置き換える。同じ人物を複数回示すときは同じ仮名に揃える
- 組織内の人物か判別できないときは組織外として扱う
- 本人への返信など、出力先の目的上、実名が必要なときは、出力前にユーザーに確認する

## GitHub操作

### GitHub へのアクセス

GitHub の操作には gh CLI を使う。GitHub MCP は使わない。認証は gh が keyring に保持するトークンを使い、トークンを新規に発行しない。他ツールへ渡す必要があるときは `gh auth token` で取得する。環境変数として export しない。トークンの値を commit 対象のファイルや settings.json に書かない。

### PR作成前のブランチ名確認

ブランチ名が作業内容とずれていたら、PRを作成する前にrenameする。push済みのブランチをPR作成後にrenameすると、旧ブランチの削除で PRが閉じられる。

### PR 作成前のレビュー

PR を作成する前に、PR に含める変更に対して `review-diff` skill を少なくとも 1 回実行する。

### PRのdescription

`--body-file` でファイルから渡す。`--body` にヒアドキュメントを埋め込まない。

PR を作成する前に、repository に PR template (`.github/pull_request_template.md` など) があるかを必ず確認する。ある場合は description をその template に沿って書く。見出しの名前と順序を変えず、各見出しのコメントで指示された内容を記入する。該当しない見出しも削除せず、該当しない旨を書く。

編集するときは直前に `gh pr view <number> --json body -q '.body'` で最新の本文を取得し、他者 (ユーザー、レビュアー、bot) の追記を必ず引き継ぐ。確認なしの上書きは禁止。

PR が存在するブランチへ push したら、description を push 後のブランチの差分に合わせて更新する。レビュー指摘への対応で push したときも同様に更新する。変更内容の節だけでなく、ファイルパス、QA の項目と結果、変更しなかったことの記述も見直す。

description からリンクしている文書 (タスク管理ツールのタスク本文、設計文書など) も同様に見直す。途中で方針を変更したときや、前提にしていた別の PR が先に merge されたときは、文書の内容が PR と食い違いやすい。食い違っている場合は、PR の内容に合わせて文書を更新する。更新の仕方は「文書に含める内容と更新」に従う。

`gh pr view --json` に `body` を含めると制御文字でjqのパースが失敗するため、bodyは単独で取得する。

### PR の description に入れる図

変更の全体像を図で示したほうが reviewer が把握しやすいときは、description に mermaid の図を入れる。

- 対象は、複数の構成要素にまたがる処理の流れ、状態遷移、依存関係、変更前後の構成の違いなど、文章だけでは関係を追いにくい変更
- 図は `mermaid` を指定したコードブロックで書き、template の変更内容にあたる見出しの中に置く。図のための見出しは追加しない
- 図には全体像だけを示し、詳細は文章に書く
- 一目で全体を把握できるよう、レンダリング後の図の幅と高さができるだけ近くなる向きとレイアウトを選択する。一方向に長くつながると幅や高さが大きくなりすぎて読みにくくなるため、subgraph を使って複数行に折り返す。subgraph 内のノードが外部のノードにリンクしている場合、Mermaid では subgraph の向き指定が無視されるため、そのようなリンクは subgraph 自体に接続する。図を出力する前に、`mmdc` でレンダリングして幅と高さを確認する。
- 図の特定の部分を強調するには、ノードには `classDef` と `class`、リンクには `linkStyle` を使ってスタイルを設定する。ダークモードでも文字が読みやすいよう、塗りつぶしの色と一緒に文字色も指定する。色だけに依存しないよう、太線や破線と組み合わせる。`linkStyle` はリンクを定義順で参照するため、リンクを追加・削除した後は番号を再度確認する。
- 1 か所で完結する変更や、数文で説明できる変更には入れない

### 変更の意図を示す PR のインラインコメント

diff の特定の行を指して説明した方が変更の意図が伝わりやすい場合、description ではなく PR の該当行へのインラインコメントとして書く。PR の作成時や該当する変更の push 時に、それらのコメントを 1 つのレビューとしてまとめて投稿する (`gh api repos/<owner>/<repo>/pulls/<number>/reviews` で `event: COMMENT` を指定する)。

これらの説明をコードコメントには書かない (「変更の経緯を書かない」を参照)。

### PR への画像添付

frontend や UI の変更を含む PR では、変更後の画面のスクリーンショットか動画を必ず添付する。画面以外でも、動作確認の結果を QA の証跡として示せるときは添付する。スクリーンショットは Chrome MCP で取得する。添付には `gh pr create` / `gh pr edit` / `gh pr comment` の `--attach` を使う。

- `--attach '<path>#<alt text>'` の形式で指定する。複数添付はフラグを繰り返す
- 本文内で同じローカルパスを `![alt](./shot.png)` と参照すると、その箇所がアップロード先の URL に書き換わる。参照しない添付は本文末尾に追加される
- 動画をプレーヤー表示するには、参照だけの段落に置く
- リポジトリへの push 権限が必要

### PR初回作成時のデフォルト

draft (`--draft`) で作成し、assigneeとreviewerを指定しない。明示的な指示があったときだけopenで作成する。

reviewer の設定 (`--add-reviewer`) は、明示的に指示されたときだけ行う。draft でも依頼の通知は相手に届くため、文面から読み取りにくいときは設定前に確認する。

### PR の変化を待つ

github.com 上の pull request に対する変更を待つには、sleep を挟んで `gh pr view` や `gh pr checks` を繰り返し実行する代わりに、`gh event listen` を使用する。`gh event listen` では、review の提出、check suite の完了、head branch への push、merge conflict、さらに pull request の merge、close、reopen、draft と ready for review の切り替えを待つことができる。event type 名は `gh event listen --help` で確認する。ポーリングを行うのは、repository が github.com 上にない場合、account で preview が有効になっていない場合、account の subscription 上限に達している場合など、`gh event listen` を使用できないときだけにする。

PR を作成したり review を依頼したりした後は、この方法で PR を監視し、event が届くたびに処理する。

- `--resource` で PR の URL を指定し、`--event` で待機対象に合わせた event type を指定する。`--timeout` は必ず指定する。この command は最初の event の後に終了し、先に timeout に達した場合は status 8 で終了する。
- stream がアタッチされる前に発生した event は配信されない。アタッチに関する status message が stderr に出力された後、開始前に読み取っていたとしても、PR の現在の状態を一度読み取る。
- event に含まれるのは変更されたオブジェクトの URL だけであり、同じ event が複数回配信されることもある。各 event の後は、`gh pr view`、`gh pr checks`、または `gh api` で現在の状態を読み取り、event そのものではなくその状態から次のアクションを判断する。
- 各 check suite は完了時にそれぞれ event を送信する。すべての CI check を待つには、各 event の後に `gh pr checks` を実行し、pending の check がなくなるまで待機を続ける。
- review comment や conflict で、方針の選択や PR のスコープ変更といった判断が必要な場合は、ユーザーに確認する。そうでなければ、対応して実施内容を PR に返信する。merge を依頼されている場合は、PR が approve された後に branch を更新し、auto-merge を有効にする。
- listener をバックグラウンドの shell task として実行し、すぐにターンを終了することで、ユーザーと自分が作業を続けられるようにする。代わりに REPL script 内で listener を待機するとターンが終了せず、session が事実上フォアグラウンドに留まってしまう。
- task の終了が通知の役割を果たすため、event が届いたら task を終了させる。通知を受けたら、PR の現在の状態を読み取って対応し、task を再度開始する。
- REPL script は 2 時間で停止する。時間が経過しても監視が止まらないよう、timeout するたびに shell task 内で listener を再起動する。

### PR更新時

PR 番号は `gh pr view --json number -q '.number'` で確認する。ブランチ名から推測しない。PR を更新する前にユーザーへ確認を求めるのは、その更新で自分以外 (ユーザー、レビュアー、bot) が書いた内容を削除する場合だけである。

### failしたCIの修正

すべての PR で、push した後は「PR の変化を待つ」に記載されているとおり CI を監視する。CI が失敗した場合は、成功するまで修正を続ける。

### PR上にcommentするとき

自分がClaude Codeであることをcommentに含める。

commit hash の前には半角スペースを置く。直前に句点などの文字があると、GitHub が hash を commit への link に変換しない。

- 悪い例: `ご指摘ありがとうございます。abc1234 で対応しました。`
- 良い例: `ご指摘ありがとうございます。 abc1234 で対応しました。`

### PR のリンクを GitHub の外に書くとき

チャット、タスク管理ツール、文書など GitHub 以外の場所に PR のリンクを書くときは、閲覧者がクリックして開ける形にする。

- 送り先が対応しているリンク記法で書く。Markdown なら `[title](url)` とする。記法が分からないときは URL をそのまま書く
- URL をインラインコードやコードブロックで囲まない。囲むとリンクとして表示されない
- URL の直後に句読点や括弧を続けない。自動でリンクに変換される箇所では、続く文字が URL の一部として扱われ、開けなくなる。URL の前後には半角スペースか改行を置く

## git操作

### branch 作成時は twig を使う

branch を作成するときは worktree を使う。`git switch -c` や `git checkout -b` で直接 branch を切らない。

着手前に必ず `/twig:twig-guide` skill を読み、twig の操作を確認してから実装する。

twig で扱う主な操作:

- 新規 branch の worktree 作成
- 変更を別 branch へ移動 (carry)
- merged worktree の削除

理由:

- branch 切り替え時に stash が不要になる
- 複数 branch を並行して作業できる

### 作成した worktree を herdr-app の space として表示する

hc の terminal (`HC_TERMINAL_ID` が設定されている) で実行中の session が、自身が作成した worktree で Claude Code を起動するときは、herdr-app がその worktree を独立した space として表示するよう、次のコマンドで起動する。

```bash
hc run --bg --no-parent --name <name> --cwd <worktree> --label herdr.space=<name> \
  --label "space.parent=$(hc get "$HC_TERMINAL_ID" --json | jq -r '.labels["herdr.space"]')" \
  -- /bin/zsh -lic 'exec "$@"' zsh claude "<prompt>"
```

- 自身の session 内でその worktree の作業を続ける場合は、terminal を起動しない。起動すると、使われない shell だけが入った terminal が残る。subagent は main session の terminal 内で実行されるため、subagent が作成した worktree にも同じことが当てはまる。例外として、herdr-app に worktree を表示させるため terminal を起動するよう skill の手順に書かれている場合は、その手順に従う
- worktree の作成方法は問わない。`twig add` だけでなく、repository の規則で指定された script や `git worktree add` で作成した worktree にも当てはまる
- herdr-app は `herdr.space` の label が設定されている terminal のみを表示し、同じ値が設定されている terminal を 1 つの space にまとめる。`--name` に指定した名前など、他の space で使われていない値を渡す
- 上記のコマンドと同様に `space.parent` を渡す。値は、この session が実行されている terminal の `herdr.space` label であり、herdr-app の sidebar には、この session が実行されている space の子として新しい space が表示される
- `--no-parent` を渡す。これがないと、起動元の terminal のプログラムが終了したときに、その terminal も終了する
- 上のコマンドのように、対話型の login shell 経由で Claude Code を起動する。hc が起動したプログラムは、shell の設定ファイルが export する変数や PATH を受け取らない

### ステージするファイルはパスで指定する

`git add -A` や `git add .` を使わない。`git status --short` で対象を確認し、変更したファイルをパスで列挙して add する。

### commit は 1 つの意図ごとに分ける

commit は、読み手が差分と message を照らし合わせて確認する単位とする。1 つの commit には 1 つの意図だけを含める。commit message の 1 行目に複数の対応を並べることになったら、commit を分ける。

- レビュー指摘への対応は、指摘ごとに commit を分ける。返信にはその commit の hash を書き、差分がその指摘への対応だけになるようにする
- 1 つの変更で複数の指摘が解消するときは 1 つの commit とし、それぞれの返信で同じ commit を示す
- 整形・改名・移動など振る舞いを変えない変更は、振る舞いを変える変更と分ける

理由:

- 複数の対応をまとめた commit を返信で示しても、reviewer はどの差分がどの指摘への対応かを特定できない
- 意図ごとに分かれた履歴は、後から経緯を調べる人や agent が文脈を特定しやすい

### CI が不要な commit に `[ci skip]` を付ける

CircleCI または GitHub Actions を使っている repository では、CI の実行回数を減らすため、CI の実行が必要な場合を除き、commit message に `[ci skip]` を付ける。本文の末尾に単独の行として記載する。`Co-Authored-By` などの trailer がある場合は、空行で区切ってその前に記載する。

以下の場合は CI の実行が必要である。これらの場合は `[ci skip]` を付けない。

- PR を ready for review にする前、レビューを依頼する前、または merge する前の最後の push。レビューコメントへの対応を終えた後の最後の push も含む
- 失敗した CI の修正や、CI のジョブやワークフローの変更など、CI 上でしか確認できない内容を検証するための push
- default branch またはデプロイのトリガーとなる branch に入る commit。直接の push や merge commit も含む

扱い:

- 複数の commit をまとめて push する場合、CI をスキップするかどうかは最後の commit の message で決まる。`[ci skip]` は push する最後の commit だけに付ける
- `[ci skip]` を付けた commit を push した後に CI が必要になった場合は、次の commit に `[ci skip]` を付けずに push する。変更する内容がない場合は、`git commit --allow-empty` で空の commit を作成する。CI がスキップされている間は必須の check が pending のままになり、PR を merge できない
- `[ci skip]` を付けて push した後は、check が開始されないため CI を待たない。CI が通ったと報告しない
- squash merge では、PR 内の各 commit の message が merge 後の commit の message に含まれることがある。そこに `[ci skip]` が残っていると、default branch 上の CI とデプロイが実行されない。merge するときや auto-merge を有効にするときは、`gh pr merge` の `--subject` と `--body-file` で `[ci skip]` を含まない message を指定する

## コード編集

### テストコード修正時

- 修正したテストコードは必ず再実行して、テストが通ることを確認する
- テストが失敗したとき、パスさせるためだけに期待値を変更したり、テスト内のアサーションを削除したりしてはならない

### markdown変更時

markdownlintの指摘事項に抵触しないようにmarkdownを変更する。

コードブロックを利用するときは必ず言語を指定:

```txt
hello world
```

### スクリプト言語

ローカルマシン上でのみ実行する再利用可能なスクリプトは TypeScript で書き、bun で実行する。

リポジトリにスクリプトに関する独自のルールが定義されている場合は、代わりにそのルールに従う。

### コメント記述ガイドライン

言語非依存の方針。語調・表記は「自然言語生成」に従う。

#### 自己完結を理想とする

コメントを他システム・他ファイル・CIジョブ名・定数値など、外部に存在する知識へ依存させない。対象の改名や廃止でコメントが陳腐化する。事実はそれが属する単一情報源に置く。

悪い例 (CIジョブ名に結合):

```go
// release-prod ジョブのタグ照合で参照する
const releaseTag = "stable"
```

良い例 (結合を断ち削除):

```go
const releaseTag = "stable"
```

結合をどうしても残す場合は次節に従う。

#### 意図的な相互参照は NOTE: を付ける

外部への結合を残す場合は `NOTE:` を付け、意図的な相互参照と分かるようにする。印が無い参照は、保守者が陳腐化したコメントと区別できない。

悪い例 (印が無く意図が伝わらない):

```go
// migration 0042 と列順を一致させる
var columns = []string{"id", "name", "email"}
```

良い例 (NOTE: で意図的と明示):

```go
// NOTE: migration 0042 と列順を一致させる
var columns = []string{"id", "name", "email"}
```

#### what ではなく why を書く

処理・型・シグネチャから読み取れることは説明しない。自明な struct field やゲッターにコメントを付けない。判断の理由や前提を書く。ここでの why はコードが現にそうなっている理由を指す。変更の経緯は含めない (次節)。

悪い例 (型から自明):

```go
// ユーザーのIDを返す
func (u User) ID() int { return u.id }
```

良い例 (why を書く):

```go
// 認証前は id が 0 になりうるため呼び出し側で検証する
func (u User) ID() int { return u.id }
```

#### 変更の経緯を書かない

why には 2 種類ある。コードが現にそうなっている理由と、今回の変更でそうした理由である。コメントに書くのは前者のみ。後者は commit message や PR description に書く。git が経緯の単一情報源であり、コメントに書くと重複になる。

判定基準: 変更の diff を知らない読者に意味が通るか。「以前は」「〜に変更」「〜を追加」「〜を修正」「レビュー指摘対応」など、変更前の状態や作業経緯を前提とする語が入るなら経緯である。

悪い例 (変更の経緯):

```go
// nil のとき panic していたためチェックを追加
if cfg == nil {
 return defaultConfig
}
```

良い例 (コードの前提のみ):

```go
// 設定ファイル未配置の環境では cfg は nil になる
if cfg == nil {
 return defaultConfig
}
```

経緯を取り除いて残る事実が無ければ、コメント自体を書かない。

#### 作業中に得た情報を書かない

コメントには、次にコードを変更する人が変更方法を判断するために必要な理由だけを書く。作業中に確認した事実 (検証結果、調べた値の性質、対応環境)、更新や再現の手順、値の取得方法は、commit message や PR description、ドキュメントに書く。

判定基準: その行を変更する人が、それがなくても正しく判断できる情報は書かない。理由は 1 文を目安にする。2 文目が必要に思えるときは、その判断に必要か確認する。

悪い例 (作業中に確認した事実と更新手順を含んでいる):

```go
// 決済 API は一時的に 503 を返すことがあるため再試行する。staging で 503 が 1 分に数回起きることを確認した。回数を変えるときは負荷試験のスクリプトで失敗率を測り直す
const maxRetries = 3
```

良い例 (判断に必要な理由だけを書いている):

```go
// 決済 API は一時的に 503 を返すことがあるため再試行する
const maxRetries = 3
```

#### 値や識別子を重複させない

他所で定義された値や識別子をコメントに書き写さない。定義が変わるとコメントだけ古くなる。

悪い例 (定義値の重複):

```go
// 上限は 30 秒
const maxTimeout = 30 * time.Second
```

良い例 (定義に語らせる):

```go
const maxTimeout = 30 * time.Second
```

この規則は値の書き写しを禁じるもので、コメントが説明している対象を伏せる規則ではない。直下の行にある引数・オプション・条件を説明するときは、その識別子を名指しする。対象を書かないと、コメントがどのコードの理由なのか読み手が判断できず、該当のコードを誤って消されやすくなる。

悪い例 (何についての理由か分からない):

```go
// 外部から任意に指定できるため、他ホストへは戻さない
redirectBack(w, r, Options{AllowOtherHost: false})
```

良い例 (対象のオプションを名指しする):

```go
// 外部から任意に指定できるため、他ホストへは戻さないよう AllowOtherHost: false を明示する
redirectBack(w, r, Options{AllowOtherHost: false})
```

#### 投機的な将来予測を書かない

「将来こう拡張できる」等の予測を書かない。実装され検証された事実だけを残す。

悪い例 (将来予測):

```go
// 将来は複数リージョンに拡張できる
func deploy(region string) error { return nil }
```

良い例 (現在の事実のみ):

```go
func deploy(region string) error { return nil }
```

#### 実装変更時に doc コメントを更新する

実装を変えたら doc コメントも更新し、実装と一致させる。古い説明は誤情報になる。

悪い例 (実装と不一致):

```go
// 結果を昇順で返す
func sorted() []int { return descending() }
```

良い例 (実装と一致):

```go
// 結果を降順で返す
func sorted() []int { return descending() }
```

#### 密度・語調は周囲のコードに合わせる

コメントの量と語調を周囲のコードに揃える。

悪い例 (周囲は無コメントなのに冗長):

```go
// 2つの整数を受け取り、その和を返す関数である
func add(a, b int) int { return a + b }
```

良い例 (周囲に合わせ省略):

```go
func add(a, b int) int { return a + b }
```

## ツール操作

### シェル

ユーザーのシェルは zsh である。シェルコマンドは zsh で動作するように記述する。

### chrome mcp

Claude for Chrome MCP で多くの画面を操作したりスクリーンショットを繰り返し取得したりする場合は、main session のコンテキストを節約するため、一連のブラウザ操作を 1 つの subagent に委譲する。数回の tool 呼び出しで終わる確認は main session で行う。

注意:

- chrome操作以外の処理を同じsubagentに依頼しないこと

### cli

rmを使うときは-fを使うこと。

理由: rmのみの場合、対話的な実行になり、実行できないため

### ファイルとテキストの検索

ファイル名でファイルを検索するには fd を、ファイルの内容を検索するには rg を使う。find や grep は使わない。

デフォルトでは、fd と rg は隠しファイルや .gitignore で除外されたファイルを検索しない。これらを含めるには、fd に `-u` を、rg に `-uu` を付ける。

理由:

- fd と `rg --files` は同じディレクトリ探索ライブラリを使っているため、速度に差はない。どちらも find より数倍速い
- fd はファイル名のパターンとファイルの種類を引数として直接受け取るため、rg のように glob を組み合わせる必要がない
- rg は .gitignore で除外されたファイルをスキップしながらディレクトリを再帰的に検索するため、grep のように除外するディレクトリを列挙する必要がない

### JSON parse

JSONのパース・フィルタリングにはjqを使うこと。pythonのワンライナーは使わない。

必ず `-c` (compact output) を付けること。意味の解釈が目的のときは `@tsv` を使うこと。

理由:

- jqの方が簡潔で可読性が高い
- pythonは自由度が高すぎるため処理を制限する
- `-c` で改行・インデントを除去しトークン数を削減
- `@tsv` は構造情報を落として値だけ出力するため内容を読んで判断する用途でさらにトークン効率が良い

### sleep

sleepの時間をバックオフしないこと。常に短い時間を適用して、確認したい事項に変動があるまで繰り返し実行すること

PR の変化を待つときは、「PR の変化を待つ」に従い、まず `gh event listen` を使用する。

### hc

あなたは herdr-core の terminal (`HC_TERMINAL_ID` が設定されている) 上で実行されており、ユーザーは herdr-app から同じ terminal を閲覧・操作する。`hc` で別の terminal やエージェントを操作する前に、`hc --skill` を読み込む。herdr-app の space や layout を扱う前に、`herdr-app --skill` を読み込む。

別の terminal にある Claude Code に slash command を実行させるには、`hc send` ではなく `hc keys` で 1 キーずつ入力する。`hc send` は送信者名を含むタグでテキストを囲むため、Claude Code はそれをメッセージとして受け取り、コマンドとして実行しない。

```bash
hc keys <terminal> / r e l o a d - p l u g i n s enter
```
