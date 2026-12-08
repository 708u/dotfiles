# AGENTS.md

This file provides guidance to coding agents
when working with code in this repository.

## Commands

```bash
# 設定を macOS に適用 (適用先は LocalHostName で判定する)。
# Tailscale が更新されたときは、再接続まで確認する
make apply

# hostname が未設定のマシンへの初回適用
make apply HOST=708uServer

# apply で既存パッケージを更新しないホストでは、apply に加えて brew、cask、App Store アプリも更新する
make apply UPGRADE_PACKAGES=1

# Nix flake を更新
make update

# mod の .ts ファイルから、herdr-app が読み込む .js ファイルを生成する
make herdr-mods

# herdr-app の mod を型チェックする
make herdr-check

# mod の .ts が保存されるたびに、アプリが読み込む .js を生成する
make herdr-watch

# ビルドのみ（適用しない）
darwin-rebuild build --flake .
```

## Architecture

nix-darwin + home-manager による macOS 環境の宣言的管理。
シェルは zsh である。

```txt
flake.nix           # エントリーポイント (aarch64-darwin)
nix/
  darwin.nix        # nix-darwin: homebrew, macOS defaults
  home.nix          # home-manager: 各モジュールの統合
  packages.nix      # nixpkgs CLI ツール
  homebrew.nix      # brew: GUI アプリ, cask, masApps
  macos-defaults.nix # system.defaults + CustomUserPreferences
  git.nix           # programs.git (settings API)
  mise.nix          # programs.mise (node/python/terraform)
  shell.nix         # programs.zsh, direnv, fzf, zoxide,
                    # sessionVariables, sessionPath
  symlinks.nix      # mkOutOfStoreSymlink で .config/, .claude/
  server.nix        # 708uServer 専用の設定
  private-stub/     # private input 用の空のスタブ
zsh/                # Zinit 経由で source されるシェル設定
```

### ホストごとの設定

`flake.nix` の `mkDarwin` が共通 module を組み立て、
ホストごとの module を `extraModules` で追加する。

| ホスト | 用途と設定 |
| --- | --- |
| 708uMacBookPro | メインマシン。共通の module のみ |
| 708uServer | Claude Code を常時稼働させる server 用マシン。`server.nix` でスリープを無効にし、それ以外は省電力の設定にする。`batt` で充電上限を固定する。remote の接続を切らないよう、`make apply` では既存のパッケージを更新しない。更新は `UPGRADE_PACKAGES=1` で行う。対話シェルでは端末の背景色を変えて手元のマシンと見分ける |

ホスト固有の設定は `server.nix` のようなホスト専用の module に記述する。
list 型のオプション (`homebrew.brews` など) は共通の module と連結される。

### 公開しない設定

この公開リポジトリに置けない設定は、別リポジトリの nix-darwin モジュールに書く。
`flake.nix` の `private` input は空のスタブ (`nix/private-stub/`) を指している。
環境変数 `DOTFILES_PRIVATE_FLAKE` が設定されている場合のみ、`make apply` は `--override-input` で input をその flake に置き換え、ロックファイルには書き込まない。

- 置き換え先の flake は `darwinModules.default` を出力する
- 環境変数は各マシンの `zsh/.local.zsh` に設定する。設定されていないシェルで `make apply` を実行すると、スタブが適用されて private の設定が削除される
- 置き換え先の flake でコミット済みの内容のみが適用される
- このリポジトリのファイルやコミットメッセージに、置き換え先の flake の場所や名前を書かない

### パッケージ管理の使い分け

- **nixpkgs** (`packages.nix`): CLI ツール, フォント
- **Homebrew** (`homebrew.nix`): GUI アプリ (cask),
  nixpkgs にないツール (tap 依存)
- **mise** (`mise.nix`): 言語ランタイムのバージョン管理

### specialArgs

`flake.nix` で `dotfilesDir` を
`home-manager.extraSpecialArgs` に渡している。
`shell.nix` と `symlinks.nix` で使用。

### symlink の仕組み

`symlinks.nix` は `mkOutOfStoreSymlink` で
nix store 経由の二段階 symlink を作成する。
リンク先は dotfiles リポジトリ内のファイル。

### global の規則

`.config/claude/GLOBAL_AGENTS.md` には、すべてのリポジトリに適用される global の規則が含まれている。このリポジトリ用の規則は含まれていない。`symlinks.nix` は、これを Claude Code 用に `~/.claude/CLAUDE.md`、Codex 用に `~/.codex/AGENTS.md` として配置する。

### Claude Code の skill

`~/.claude/skills` はディレクトリごとリンクせず、
`symlinks.nix` が skill ごとに配置する。入手元ごとの管理方法:

| 入手元 | 管理方法 |
| --- | --- |
| 自作 | `.config/claude/skills/` に置く。新しい skill は git add してから `make apply` するまで配置されない |
| plugin として配布されているもの | Claude Code の plugin で管理する |
| nix で入れたツールに付属するもの | `externalSkills` にパッケージのソース内のパスを指定し、本体とバージョンを揃える |
| GitHub で公開されている単体の skill | flake input (`flake = false`) で取得し、`externalSkills` に追加する。home-manager に `inputs` を渡す必要がある |

claude.ai からの同期などツールが書き込む skill は
`~/.claude/skills` に直接作成され、リポジトリには入らない。

### herdr-app の設定

`.config/herdr-app/` には、herdr-app の個人用 layout、`keys.json`、mod がある。アプリ自体も `~/.config/herdr-app/` にファイルを書き込むため、`symlinks.nix` でそれぞれをそのディレクトリにリンクしている。

- アプリは symlink のリンク先を監視しない。ファイルを編集した後は、`~/.config/herdr-app/` にある該当の symlink (mod のディレクトリ、layout ファイル、または `keys.json`) に対して `touch -h` を実行し、アプリに再読み込みさせる
- アプリに同梱されている layout と mod は、アプリを起動するたびに置き換えられる。これらを変更するには、`herdr-app do layout.clone` または `herdr-app do mod.clone` で clone し、clone したものを `.config/herdr-app/` に移動した上で、元の場所に symlink を配置する。手動で作成したその symlink は、`make apply` を実行すると置き換えられる
- mod は TypeScript で記述する。アプリは .js のみを読み込むため、`make herdr-mods` を実行すると各 .ts と同じ場所に .js が生成される。型は空白に置き換えられるため、アプリが報告する行番号と列番号は .ts と一致する。生成された .js ファイルはコミットしない。mod の編集中は `make herdr-watch` を実行する
- `init` 内で代入するフィールドは `declare` を付けて宣言する。通常のフィールド宣言は .js にクラスフィールドとして残り、基底クラスのコンストラクタが戻った後に undefined にリセットされる
- git は mods 配下の .js ファイルを無視するため、clone した mod をこのリポジトリに移動した後は、.js ファイルを .ts にリネームし、別の mod からコピーした `tsconfig.json` を配置する
- mod は、Claude Code セッションの hc ターミナルのラベルを読み取って、セッションから報告された内容を表示する。`statusline.sh` は `cc.model`、`cc.effort`、`cc.ctx`、`cc.branch` を設定する。herdr-subagents プラグインは `cc.subagents`、`cc.session`、`cc.transcript` を設定する。herdr-priority スキルは `space.priority` を設定する。spawn-worktree-task スキルは、セッションが開始された元の space を `space.parent` に設定し、sidebar にはその space の子として新しい space が表示される

### zsh 設定の構造

`shell.nix` が `~/.zshrc` を生成。Zinit を初期化後、
`zsh/` 配下の設定ファイルを source する。
`zsh/.local.zsh` はローカル専用 (gitignore)。 読み取り禁止

### alias と abbr の使い分け

- **alias** (`zsh/alias.zsh`):
  既存コマンドの上書き (`ls='lsd'`)、
  グローバルエイリアス (`-g`)、シェル関数
- **abbr** (`zsh/abbr.zsh`):
  コマンドのショートカット。`abbr -S -q` で定義。
  入力時に展開され履歴に実コマンドが残る

新規追加は原則 abbr を使う。
alias は上書き・グローバル・関数定義のみ。

## スクリプト言語

新しいマシンで最初に `make apply` を実行するときに動くスクリプトは、その時点ではまだ bun がインストールされていないため、スクリプトを TypeScript で書いて bun で実行するという global のルールから除外される。

## git 運用の例外

設定・skill・ドキュメントの小変更は、worktree を作らず
main へ直接 commit / push してよい。global の
「branch 作成時は twig を使う」ルールより本節を優先する。
レビューを要する変更や複数ファイルにまたがる機能追加は
twig で branch を切り PR を作成する。

## Nix の注意点

- Determinate Nix 使用のため `nix.enable = false`
- 新規 `.nix` ファイルは `git add` してからビルド
- `programs.git` は `settings` API を使用
  (`extraConfig`, `aliases` は deprecated)
- `programs.zsh` は `initContent` を使用
  (`initExtra`, `initExtraFirst` は deprecated)
- `homebrew.nix` の cleanup は無効。記載のない cask は
  自動削除されないため、手動で `brew uninstall` する

## Claude Code プラグイン (手動セットアップ)

`make apply` では反映されない手動手順がある。

```bash
# gopls 共有 daemon モード
# 複数セッションで gopls を共有しメモリを節約する
claude plugin marketplace add \
  .config/claude/plugins/gopls-remote
claude plugin install gopls-remote@gopls-remote

# 動いている subagent の数を herdr-app の sidebar に表示する
claude plugin marketplace add \
  ./.config/claude/plugins/herdr-subagents
claude plugin install herdr-subagents@herdr-subagents

# Claude が人に見てほしい URL をブラウザで開く。
# 708uServer では server.nix の OPEN_URL_SSH_HOST に ssh して開く
claude plugin marketplace add \
  ./.config/claude/plugins/open-url
claude plugin install open-url@open-url

# natural-japanese で承認されていない日本語の書き込みと送信をブロックする
claude plugin marketplace add \
  ./.config/claude/plugins/natural-japanese-gate
claude plugin install natural-japanese-gate@natural-japanese-gate

# Claude が書き込みまたは編集する各ファイルを、ファイルタイプに応じたフォーマッターでフォーマットする。
claude plugin marketplace add \
  ./.config/claude/plugins/format-on-edit
claude plugin install format-on-edit@format-on-edit
```

## 708uServer (手動セットアップ)

`batt` の daemon は root で起動する必要があり、
brew bundle の `start_service` では起動できない。

```bash
sudo brew services start batt
batt limit 80
```

herdr-core の terminal 向けのブラウザ・スマートフォン用クライアントである Ovis は、自身のインストーラーでインストールする。`server.nix` がログイン時に起動するため、インストーラーが登録する LaunchAgent は削除する。

```bash
curl -fsSL https://ovis.sh/install.sh | sh
launchctl bootout "gui/$(id -u)/sh.ovis.server"
rm -f ~/Library/LaunchAgents/sh.ovis.server.plist
```
