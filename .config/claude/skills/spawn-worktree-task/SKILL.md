---
name: spawn-worktree-task
description: >-
  セッションのコンテキストから独立した作業を切り出し、新しい worktree 内の hc terminal で Claude Code を起動して prompt を渡す。hc machine に追加されたリモートマシン上で起動することもできる。「worktree で別タスクを始めて」「この作業を別の Claude に任せて」「spawn worktree」「リモートのマシンに任せて」「server で worker を動かして」で使用。
argument-hint: "[切り出す作業の指定...] [with /command...] [on <machine>]"
---

# spawn-worktree-task

会話コンテキストを引き継ぐ fork subagent が、この skill をバックグラウンドで実行する。呼び出し元のセッションは fork を開始するだけである。ブランチ名や指示を決めたり、promptを書いたり、worktree を作成したりはしない。

## 手順

1. `subagent_type` に `fork` を設定し、Agent tool で fork を開始する。バックグラウンドで実行するかどうかを選択できる場合は、バックグラウンドで実行する。fork は会話コンテキストを引き継ぐため、promptには以下のみを記述し、タスクの背景や編集対象のファイルは追加しない。

   ```txt
   Do not invoke the spawn-worktree-task skill again. Read ~/.claude/skills/spawn-worktree-task/procedure.md and follow its steps. Arguments: $ARGUMENTS
   ```

2. fork を開始したら、fork の完了を待たずに、この skill が呼び出される前に行っていた作業に戻る。該当する作業がない場合は、ターンを終了する。
3. fork の結果が届いたら、`status=` で始まる行に基づいてユーザーに報告する。status が `needs_confirmation` の場合は、fork が返した質問をユーザーに尋ね、SendMessage でその回答を fork に送信する。fork はコンテキストを保持したまま再開する。

fork mode がオフになっている場合や、このセッション自体が fork である場合など、fork を開始できないときは、procedure.md を読み込み、このセッション内で手順を実行する。
