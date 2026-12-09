---
paths:
  - ".config/herdr-app/**"
---

# herdr-app

`.config/herdr-app/` には、herdr-app の個人用 layout、`keys.json`、各 mod が置かれている。アプリ自身も `~/.config/herdr-app/` にファイルを書き込むため、`symlinks.nix` は layout、`keys.json`、各 mod をそのディレクトリへ 1 つずつリンクする。

## コマンド

```bash
# mod の .ts ファイルから、herdr-app が読み込む .js ファイルを生成する
make herdr-mods

# mod を型チェックする
make herdr-check

# mod の .ts が保存されるたびに、アプリが読み込む .js を生成する
make herdr-watch

# mod を 1 回読み込み、初期の description を確認する
herdr-app check .config/herdr-app/mods/<mod>
```

## mod の作成

- mod API は、アプリ付属のガイドである `~/.config/herdr-app/AGENTS.md` と、アプリが各 mod ディレクトリに書き込む `gpui-kit.d.ts` に記載されている。アプリはバージョンに合わせて両方を書き換えるため、記憶に頼らずこれらを確認すること。ガイドは長いため、必要なセクションを検索して参照する
- mod は TypeScript で記述する。アプリは .js のみを読み込むため、`make herdr-mods` は各 .ts の隣に .js を生成する。型は空白に置換されるため、アプリが報告する行番号と列番号は .ts と一致する。生成された .js ファイルはコミットしない
- 空白への置換によって消去できる TypeScript 構文のみを使用する。enum、namespace、parameter property は使用できず、`tsconfig.json` でエラーとして報告される
- `init` 内で代入するフィールドは `declare` で宣言する。通常のフィールド宣言はクラスフィールドとして .js に残り、基底クラスのコンストラクタが戻った後に undefined へリセットされる
- mod ディレクトリ内の `gpui-kit.d.ts` と `jsconfig.json` は編集しない。これらはアプリが書き込み、git では無視される

## 注意点

- **リロード**: アプリは symlink のリンク先を監視しない。`make herdr-mods` と `make herdr-watch` は、.js を書き換えた後に mod の symlink を touch する。layout、`keys.json`、`mod.json`、アイコンなど他のファイルを編集した後は、アプリが再読み込みするように `~/.config/herdr-app/` 内の対応する symlink に対して `touch -h` を実行する
- **worktree**: `~/.config/herdr-app/` 内の symlink は main の作業ツリーを指しているため、worktree で編集した mod はアプリで実行されない。worktree 内では `make herdr-check` と `herdr-app check` で確認する
- **アプリに同梱されている layout と mod**: アプリは起動のたびにこれらを置き換える。変更するには、`herdr-app do layout.clone` または `herdr-app do mod.clone` で clone し、clone したものを `.config/herdr-app/` へ移動して、元の場所に symlink を配置する。`make apply` はその手動で作成した symlink を置き換える。git は `mods/` 配下の .js ファイルを無視するため、clone した mod の .js ファイルを .ts にリネームし、他の mod からコピーした `tsconfig.json` を配置する
- **ラベル**: mod は Claude Code セッションの hc ターミナルのラベルを読み取り、セッションが報告する内容を表示する。`statusline.sh` は `cc.model`、`cc.effort`、`cc.ctx`、`cc.branch` を設定する。herdr-subagents プラグインは `cc.subagents`、`cc.session`、`cc.transcript` を設定する。herdr-priority スキルは `space.priority` を設定する。spawn-worktree-task スキルは、セッションが開始された space を `space.parent` に設定し、sidebar はその space の子として新しい space を表示する
