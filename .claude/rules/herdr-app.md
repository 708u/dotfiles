---
paths:
  - "herdr-app/**"
  - ".config/herdr-app/**"
---

# herdr-app

herdr-app の mod のソースは `herdr-app/mods/<mod>/` にあり、`make herdr-mods` で `.config/herdr-app/mods/<mod>/` にビルドされる。`.config/herdr-app/` には個人用の layout、theme、`keys.json` もそのまま配置されている。アプリ自身も `~/.config/herdr-app/` にファイルを書き込むため、`symlinks.nix` が layout、theme、`keys.json`、ビルド済みの各 mod をそのディレクトリへ 1 つずつリンクしている。

## コマンド

```bash
# herdr-app/mods/ にある mod を .config/herdr-app/mods/ へビルドする
make herdr-mods

# mod を型チェックする
make herdr-check

# herdr-app の mod のテストを bun test で実行する
make herdr-test

# herdr-app の mod を oxlint で lint する
make herdr-lint

# mod のファイルが保存されるたびに再ビルドする
make herdr-watch

# mod を 1 回読み込み、初期の description を確認する
herdr-app check .config/herdr-app/mods/<mod>
```

## mod の作成

- mod の API は、アプリ独自のガイドである `~/.config/herdr-app/AGENTS.md` と `gpui-kit.d.ts` に記載されている。アプリはビルド済みの各 mod に `gpui-kit.d.ts` を書き込み、`make herdr-check` はそれをソースと同じディレクトリにコピーする。アプリはバージョンに合わせて両方を書き換えるため、記憶に頼らずこれらを確認すること。ガイドは長いため、必要なセクションを検索して参照する
- mod は TypeScript で記述する。アプリは .js しか読み込まないため、`make herdr-mods` は各 .ts をビルド済み mod 内の .js に変換し、`mod.json` やアイコンなどの他のファイルをコピーする。型注釈は空白に置き換えられるため、ビルド済みの .js に対してアプリが報告する行番号と列番号は、`herdr-app/mods/` 内の .ts と一致する
- 空白への置換によって消去できる TypeScript 構文のみを使用する。enum、namespace、parameter property は使用できず、`tsconfig.json` でエラーとして報告される
- `init` 内で代入するフィールドは `declare` で宣言する。通常のフィールド宣言はクラスフィールドとして .js に残り、基底クラスのコンストラクタが戻った後に undefined へリセットされる
- `.config/herdr-app/mods/` 配下のファイルは編集しないこと。ビルドで上書きされ、git でも無視されるディレクトリである。ソースディレクトリにある `gpui-kit.d.ts` は、`make herdr-check` で更新されるコピーである

## テスト

- テストランナーは bun test である。テストは `herdr-app/mods/<mod>/` 内の対象コードと同じディレクトリに `<name>.test.ts` として配置する。`make herdr-mods` はビルドされた mod に `*.test.ts` ファイルを含めない。
- `gpui-kit`、`gpui-base`、`herdr` はアプリが mod を実行している間だけ存在するため、これらから値をインポートするファイルをテストからインポートすることはできない。テスト対象のロジックは、これらのモジュールから型だけをインポートするファイルに移動し、メインファイルとテストの両方からそのファイルをインポートする。
- テストを含む mod には、`tsconfig.json` を継承して Bun の型を追加する `tsconfig.test.json` が設定されており、`make herdr-check` はそれを使ってテストを型チェックする。アプリは Bun の API を提供しないため、mod の `tsconfig.json` は `*.test.ts` を除外している。mod に最初のテストを追加するときは、すでにテストがある mod から `tsconfig.test.json` をコピーする。

## 注意点

- **リロード**: アプリは symlink のリンク先を監視しない。`make herdr-mods` と `make herdr-watch` は、ビルド済みの mod を変更した後に mod の symlink を touch する。layout、theme、`keys.json` を編集した後は、アプリが再読み込みするように、`~/.config/herdr-app/` 内の対応する symlink に対して `touch -h` を実行する
- **worktree**: `~/.config/herdr-app/` 内の symlink は main の作業ツリー内のビルドを指しているため、worktree で編集した mod はアプリで実行されない。worktree では、`make herdr-check` と、worktree のビルドに対する `herdr-app check` でチェックする
- **アプリに同梱されている layout と mod**: アプリは起動するたびにこれらを置き換える。layout を変更するには、`herdr-app do layout.clone` で clone し、clone したものを `.config/herdr-app/` に移動して、元の場所に symlink を配置する。手動で作成したその symlink は、`make apply` で置き換えられる。mod を変更するには、`herdr-app do mod.clone` で clone し、clone したものを `herdr-app/mods/` に移動して、.js ファイルの拡張子を .ts に変更し、別の mod からコピーした `tsconfig.json` を配置する。`git add` と `make herdr-mods` を実行した後、`make apply` でビルド済みの mod をリンクする
- **ラベル**: mod は Claude Code セッションの hc ターミナルのラベルを読み取り、セッションが報告する内容を表示する。`statusline.sh` は `cc.model`、`cc.effort`、`cc.ctx`、`cc.branch` を設定する。Codex セッションでは、代わりに herdr-codex プラグインが `cc.model`、`cc.effort`、`cc.ctx`、`cc.branch` を設定する。herdr-subagents プラグインは `cc.subagents`、`cc.session`、`cc.transcript` を設定する。herdr-priority スキルは `space.priority` を設定する。spawn-worktree-task スキルは、セッションが開始された space を `space.parent` に設定し、sidebar はその space の子として新しい space を表示する。focus-board スキルは `focus.path` と `focus.rev` を設定し、focus-board mod は `focus.path` が指す state ファイルを読み込んで Focus パネルに表示する
- **Quick session**: Option + Space を押すと、どのアプリを使用中でもマウスポインターの位置に小さなパネルが開き、入力した内容で Herdr 内に Claude Code のセッションを開始する。このパネルは `herdr-app/quick-session/panel.m` のネイティブアプリで、`nix/quick-session.nix` で常駐させている。`keys.json` のキー設定は Herdr が最前面にある間しか動作せず、mod は Herdr のウィンドウ内にしか描画できないためである。Herdr 内で Cmd + N を押しても同じパネルが開く。`personal-tabs.quick-session` コマンドが `quick-session --open <machine> <folder>` を実行し、フォーカス中のペインのマシンとフォルダーを常駐中のパネルへ渡すと、パネルはそのフォルダーが属するリポジトリを選択する。Cmd + N で開くとパネルは Herdr ウィンドウの中央に表示され、Option + Space で開くとマウスポインターの位置に表示される。どちらで開いても見た目は同じで、背面をぼかすダークな Liquid Glass である。Liquid Glass がないバージョンの macOS では、不透明なダークグレーである。Cmd + N で開いた場合、Enter を押すと新しい space も表示され、Control + Enter を押すとバックグラウンドで開始する。Option + Space で開いた場合、Enter を押すとバックグラウンドで開始し、Command + Enter を押すと新しい space も表示される。Cmd + N で開いたパネルは、別のアプリにフォーカスが移ると閉じ、書きかけのテキストは次回に再び表示される。Option + Space で開いたパネルは、別のアプリからファイルを取り込めるように開いたままになる。プロンプトに `/` を入力すると、選択したマシン上の選択したリポジトリで利用できる skill とコマンドが、パネルの選択肢の下に表示される。候補は Claude Code 自身がそのフォルダに対して返す内容であるため、プラグインの skill やリポジトリ固有の skill も含まれる。リポジトリの設定でプログラムを実行できるため、リポジトリ独自の skill は Claude Code で信頼済みのリポジトリにのみ表示される。パネルは候補を `~/Library/Caches/dev.708u.quick-session/skills.plist` に保存し、まず保存済みの候補を表示してからバックグラウンドで更新する。Enter または Tab を押すと選択中の候補が入力され、Esc を押すと候補が閉じる。パネルは `cli.ts` 経由でリポジトリを一覧表示し、セッションを開始する。デフォルト値は `~/.config/herdr-app/quick-session.json` から読み込まれる (`repo`、`machine`、`priority`、`agent`)。このファイルにはプライベートリポジトリの名前が記載されているため、この公開リポジトリには含まれていない。パネルや `cli.ts` のコードを変更した場合は `make apply` の後に反映され、このファイルを変更した場合は次にパネルを開いたときに反映される
