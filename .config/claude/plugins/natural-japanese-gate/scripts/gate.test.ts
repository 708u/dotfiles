import { beforeEach, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run } from "./gate";

let root: string;
let repo: string;
let store: string;

beforeEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
  root = mkdtempSync(join(tmpdir(), "natural-japanese-gate-"));
  repo = join(root, "repo");
  store = join(root, "store");
  mkdirSync(repo);
  mkdirSync(join(store, "approved"), { recursive: true });
  Bun.spawnSync(["git", "init", "-q", repo]);
  writeFileSync(
    join(repo, "doc.md"),
    [
      "# Doc",
      "",
      "- 未完了のサブタスクがある。`get_task` は各サブタスクが完了しているかどうかを返さないため、各サブタスクを取得する",
      "- trace には session の cookie が記録される",
      "",
    ].join("\n"),
  );
  writeFileSync(
    join(repo, "a.sh"),
    [
      "#!/bin/bash",
      "# 設定ファイルが無い環境では既定値を使う",
      "echo hi",
      "",
    ].join("\n"),
  );
});

const approve = (name: string, text: string) =>
  writeFileSync(join(store, "approved", name), text);

const decide = (tool_name: string, tool_input: object) =>
  run(JSON.stringify({ tool_name, tool_input }), store)?.hookSpecificOutput
    ? "deny"
    : "allow";

const edit = (file: string, new_string: string, old_string = "ZZZ") =>
  decide("Edit", { file_path: join(repo, file), old_string, new_string });

const bash = (command: string) => decide("Bash", { command });

const bashIn = (cwd: string, command: string) =>
  run(
    JSON.stringify({ tool_name: "Bash", tool_input: { command }, cwd }),
    store,
  )?.hookSpecificOutput
    ? "deny"
    : "allow";

describe("Edit", () => {
  test("日本語を変えずに識別子を足した文は通す", () => {
    expect(
      edit(
        "doc.md",
        "- 未完了のサブタスクがある。`get_task` は各サブタスクが完了しているかどうかを返さないため、`get_task(task_id=<gid>)` で各サブタスクを取得する",
      ),
    ).toBe("allow");
  });

  test("既存の文の語尾の修正は通す", () => {
    expect(edit("doc.md", "- trace には session の cookie を記録する")).toBe(
      "allow",
    );
  });

  test("新しい文はブロックし、同じ内容の再試行は 1 回だけ通す", () => {
    const line = "- 組織の担当者として画面を開き、候補者の一覧を確認する";
    expect(edit("doc.md", line)).toBe("deny");
    expect(edit("doc.md", line)).toBe("allow");
    expect(edit("doc.md", line)).toBe("deny");
  });

  test("大きな書き換えはブロックする", () => {
    expect(
      edit(
        "doc.md",
        "- trace にはユーザーが閲覧したページの履歴がすべて保存される",
      ),
    ).toBe("deny");
  });

  test("コードのコメントの小さな修正は通し、新しいコメントはブロックする", () => {
    expect(edit("a.sh", "# 設定ファイルが無い環境では既定の値を使う")).toBe(
      "allow",
    );
    expect(edit("a.sh", "# 値を返す")).toBe("deny");
  });

  test("小さな修正でも合計の変更が多ければブロックする", () => {
    expect(
      edit(
        "doc.md",
        "- 未完了のタスクがある。`get_task` は各タスクが終わったかを返さないので、各タスクを取る\n- trace には cookie を保存する",
      ),
    ).toBe("deny");
  });

  test("行の一部の置換は、行全体で判定する", () => {
    expect(edit("doc.md", "の `cookie` が", "の cookie が")).toBe("allow");
    expect(
      edit(
        "doc.md",
        "が記録される。ユーザーの閲覧履歴も別の場所に残す",
        "が記録される",
      ),
    ).toBe("deny");
  });

  test("replace_all の Edit は、置換されるすべての行で変更の量を数える", () => {
    const items = ["一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];
    writeFileSync(
      join(repo, "list.md"),
      items.map((n) => `- 項目${n}の設定を保存する\n`).join(""),
    );
    const replace = (replace_all: boolean) =>
      decide("Edit", {
        file_path: join(repo, "list.md"),
        old_string: "を保存する",
        new_string: "を保存しないでおく",
        replace_all,
      });
    expect(replace(false)).toBe("allow");
    expect(replace(true)).toBe("deny");
  });

  test("大きな文書の書き直しも短い時間で判定する", () => {
    const kana =
      "あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめも";
    let seed = 1;
    const sentence = () =>
      Array.from({ length: 40 }, () => {
        seed = (seed * 48271) % 2147483647;
        return kana[seed % kana.length];
      }).join("") + "。";
    const lines = (n: number) => Array.from({ length: n }, sentence).join("\n");
    writeFileSync(join(repo, "big.md"), lines(1000));
    expect(
      decide("Write", {
        file_path: join(repo, "big.md"),
        content: lines(1000),
      }),
    ).toBe("deny");
  });

  test("MultiEdit は各編集を判定する", () => {
    expect(
      decide("MultiEdit", {
        file_path: join(repo, "doc.md"),
        edits: [
          { old_string: "session", new_string: "`session`" },
          { old_string: "# Doc", new_string: "# 新しい文書の見出しを書く" },
        ],
      }),
    ).toBe("deny");
  });

  test("Write は既存のファイルと比べる", () => {
    expect(
      decide("Write", {
        file_path: join(repo, "doc.md"),
        content: "# Doc\n\n- trace には `session` の cookie が記録される\n",
      }),
    ).toBe("allow");
  });

  test("リポジトリの外の symlink を経由して編集するファイルも判定する", () => {
    mkdirSync(join(root, "outside"));
    symlinkSync(join(repo, "doc.md"), join(root, "outside", "link.md"));
    expect(
      decide("Edit", {
        file_path: join(root, "outside", "link.md"),
        old_string: "ZZZ",
        new_string: "- 本文を新しく書く",
      }),
    ).toBe("deny");
  });

  test("auto memory のディレクトリの symlink を経由する書き込みは対象外", () => {
    const memory = join(root, "home", ".claude", "projects", "p", "memory");
    mkdirSync(join(root, "home", ".claude", "projects", "p"), {
      recursive: true,
    });
    mkdirSync(join(repo, "memory"));
    symlinkSync(join(repo, "memory"), memory);
    expect(
      decide("Write", {
        file_path: join(memory, "note.md"),
        content: "新しい文を書く\n",
      }),
    ).toBe("allow");
    expect(
      decide("Write", {
        file_path: join(repo, "memory", "note.md"),
        content: "新しい文を書く\n",
      }),
    ).toBe("deny");
  });

  test("大文字の拡張子の文書も全文を判定する", () => {
    expect(
      decide("Write", {
        file_path: join(repo, "NOTES.MD"),
        content: "本文を新しく書く\n",
      }),
    ).toBe("deny");
  });

  test("git で管理されていないファイルは対象外", () => {
    expect(
      decide("Write", {
        file_path: join(root, "outside.md"),
        content: "新しい文を書く",
      }),
    ).toBe("allow");
  });
});

describe("Bash", () => {
  test("変数で指定した本文のファイルを読み込む", () => {
    writeFileSync(join(root, "msg.txt"), "feat: 設定を読み込む\n");
    expect(bash(`D=${root}; git commit -F "$D/msg.txt"`)).toBe("deny");
    approve("msg.txt", "feat: 設定を読み込む\n");
    expect(bash(`D=${root}; git commit -F "$D/msg.txt"`)).toBe("allow");
  });

  test("本文のファイルの相対パスは、コマンドを実行するディレクトリから解決する", () => {
    mkdirSync(join(root, "sub"));
    writeFileSync(join(root, "sub", "body.md"), "ご指摘の箇所を直しました\n");
    approve("body.md", "ご指摘の箇所を直しました\n");
    expect(bashIn(join(root, "sub"), "gh pr create --body-file body.md")).toBe(
      "allow",
    );
    expect(
      bashIn(repo, `cd ${root}/sub && gh pr create --body-file body.md`),
    ).toBe("allow");
    expect(bashIn(repo, `git -C ${root}/sub commit -F body.md`)).toBe("allow");
  });

  test("相対パスの本文のファイルが未承認ならブロックする", () => {
    mkdirSync(join(root, "sub"));
    writeFileSync(join(root, "sub", "body.md"), "本文を新しく書く\n");
    expect(bashIn(join(root, "sub"), "gh pr create --body-file body.md")).toBe(
      "deny",
    );
  });

  test("展開できない変数のパスは、再試行してもブロックする", () => {
    expect(bash("git commit -F $UNDEFINED_PATH/msg.txt")).toBe("deny");
    expect(bash("git commit -F $UNDEFINED_PATH/msg.txt")).toBe("deny");
  });

  test("gh api の -F key=@file を読み込む", () => {
    writeFileSync(join(root, "reply.txt"), "ご指摘の箇所を直しました\n");
    approve("reply.txt", "ご指摘の箇所を直しました\n");
    expect(
      bash(
        `gh pr comment 1 --body-file ${root}/reply.txt && gh api repos/o/r/pulls/1/comments -F body=@${root}/reply.txt`,
      ),
    ).toBe("allow");
  });

  test("sed の置換式は本文として扱わない", () => {
    approve("msg.txt", "feat: 設定を読み込む\n");
    writeFileSync(join(root, "msg.txt"), "feat: 設定を読み込む\n");
    expect(
      bash(
        `perl -pi -e 's/旧い文を書き換える/新しい文に書き換える/' doc.md && git commit -F ${root}/msg.txt`,
      ),
    ).toBe("allow");
  });

  test.each([
    ["-m", 'git commit -m "fix: 新しい処理を加える"'],
    ["-am", 'git commit -am "fix: 新しい処理を加える"'],
    ["変数", "MSG='新しい処理を加える'; git commit -m \"$MSG\""],
    [
      "ヒアドキュメント",
      "git commit -m \"$(cat <<'EOF'\nfix: 新しい処理を加える\nEOF\n)\"",
    ],
    ["release --notes", 'gh release create v1 --notes "新しい処理を加える"'],
    ["release -n", 'gh release create v1 -n "新しい処理を加える"'],
    [
      "git -c の後の commit",
      'git -c user.name=x commit -m "新しい処理を加える"',
    ],
    ["git tag", 'git tag -a v1 -m "新しい処理を加える"'],
    ["git merge", 'git merge --no-ff x -m "新しい処理を加える"'],
    [
      "gh api",
      'gh api repos/o/r/issues/1/comments -f body="新しい処理を加える"',
    ],
    ["gh pr merge", 'gh pr merge 1 --squash --body "新しい処理を加える"'],
    ["gh pr close", 'gh pr close 1 --comment "新しい処理を加える"'],
    ["クォートの連結", "git commit -m 'x'\"新しい処理を加える\""],
    [
      "引用符を含むクォートの連結",
      "git commit -m 'It'\"'\"'s 新しい処理を加える'",
    ],
    ["値を取らない -n の後の -m", 'git commit -n -m "新しい処理を加える"'],
    [
      "値を取らない -f の後の -t",
      'gh pr create -f -t "新しい処理を加える" -b x',
    ],
    ["区切りのない -m", 'git commit -m"新しい処理を加える"'],
    ["$'...'", "git commit -m $'fix: 新しい処理を加える\\n'"],
    ["here-string", 'git commit -F - <<< "新しい処理を加える"'],
    ["標準入力", "printf '新しい処理を加える' | git commit -F -"],
    [
      "記号を含む区切り文字のヒアドキュメント",
      "git commit -F - <<'END-MSG'\n新しい処理を加える\nEND-MSG",
    ],
  ])("%s の未承認の本文をブロックする", (_, command) => {
    expect(bash(command)).toBe("deny");
  });

  test("ヒアドキュメントで作るファイルは、ヒアドキュメントの本文で判定する", () => {
    expect(
      bash(
        `cat > ${root}/new.txt <<'EOF'\n本文を新しく書く\nEOF\ngh pr create --body-file ${root}/new.txt`,
      ),
    ).toBe("deny");
  });

  test("同じコマンドのリダイレクトで書き込む本文のファイルは、コマンドの文字列で判定する", () => {
    writeFileSync(join(root, "body.md"), "ご指摘の箇所を直しました\n");
    approve("body.md", "ご指摘の箇所を直しました\n");
    expect(
      bash(
        `printf '新しい処理を加える' > ${root}/body.md && gh pr create --body-file ${root}/body.md`,
      ),
    ).toBe("deny");
  });

  test("リダイレクトで作る本文のファイルが存在しなければ、再試行してもブロックする", () => {
    const command = `cat /tmp/x.md > ${root}/out.md && gh pr create -t t --body-file ${root}/out.md`;
    expect(bash(command)).toBe("deny");
    expect(bash(command)).toBe("deny");
  });

  test.each([
    ["gh api --field", "gh api repos/o/r/issues --field body=@ROOT/body.md"],
    ["gh api --input", "gh api repos/o/r/issues --input ROOT/body.md"],
    ["コマンド置換の cat", 'gh pr create -t t --body "$(cat ROOT/body.md)"'],
    ["入力リダイレクト", "git commit -F - < ROOT/body.md"],
    ["パイプの cat と空白のない -F-", "cat ROOT/body.md | git commit -F-"],
  ])("%s で読み込む本文のファイルを判定する", (_, command) => {
    writeFileSync(join(root, "body.md"), "本文を新しく書く\n");
    expect(bash(command.replaceAll("ROOT", root))).toBe("deny");
    approve("body.md", "本文を新しく書く\n");
    expect(bash(command.replaceAll("ROOT", root))).toBe("allow");
  });

  test("commit や gh 以外のコマンドは対象外", () => {
    expect(bash('echo "新しい処理を加える"')).toBe("allow");
  });
});

describe("Artifact と MCP", () => {
  test("承認済みの文はタグを除いて比べる", () => {
    approve("asana.txt", "1. 組織の担当者として /<slug>/scout を開く\n");
    expect(
      decide("mcp__claude_ai_Asana__create_tasks", {
        tasks: [{ notes: "1. 組織の担当者として /<slug>/scout を開く" }],
      }),
    ).toBe("allow");
  });

  test("閉じていない < を含む承認済みの文があっても、別の承認済みの文を通す", () => {
    approve(
      "a.txt",
      "a < b のときは左の値を使う\n\n候補者の一覧を新しく作る\n\nx > 0 の要素だけを数える\n",
    );
    expect(
      decide("mcp__claude_ai_Asana__create_tasks", {
        tasks: [{ notes: "候補者の一覧を新しく作る" }],
      }),
    ).toBe("allow");
  });

  test("複数行に分かれたタグの属性の行は判定しない", () => {
    expect(
      decide("mcp__claude_ai_Slack__slack_send_message", {
        text: '<img src="a.png"\n  alt="写真">',
      }),
    ).toBe("allow");
  });

  test("比較演算子の < と > の間にある承認済みの文を通す", () => {
    approve(
      "a.txt",
      "a < b のときは左の値を使い、候補者の一覧を新しく作り、x > 0 の要素だけを数える\n",
    );
    expect(
      decide("mcp__claude_ai_Slack__slack_send_message", {
        text: "候補者の一覧を新しく作り",
      }),
    ).toBe("allow");
  });

  test("タグ名で始まらない < と > の間の未承認の文はブロックする", () => {
    expect(
      decide("mcp__claude_ai_Slack__slack_send_message", {
        text: "<新しい処理を加える>",
      }),
    ).toBe("deny");
  });

  test.each([
    "mcp__claude_ai_Gmail__list_drafts",
    "mcp__claude_ai_Notion__notion-get-comments",
    "mcp__claude_ai_Google_Sheets__batch_get",
    "mcp__claude_ai_Asana__get_address",
  ])("名前に書き込みの語を含む読み込み用の MCP は対象外: %s", (tool) => {
    expect(decide(tool, { query: "候補者の一覧を新しく作る" })).toBe("allow");
  });

  test.each([
    "mcp__claude_ai_Google_Docs__insert_text",
    "mcp__plugin_github_github__merge_pull_request",
    "mcp__plugin_github_github__push_files",
    "mcp__claude_ai_Docs__batch",
    "mcp__x__createIssue",
  ])("書き込み用の MCP の未承認の文はブロックする: %s", (tool) => {
    expect(decide(tool, { text: "候補者の一覧を新しく作る" })).toBe("deny");
  });

  test.each([
    ["mcp__claude-code-remote__send_message", { session_id: "@parent" }],
    ["mcp__hearthbot__update_progress_checklist", {}],
  ])("project の会話への報告はチェックしない: %s", (tool, target) => {
    expect(
      decide(tool, { ...target, message: "候補者の一覧を新しく作る" }),
    ).toBe("allow");
  });

  test("同じツールで project 以外の session に送るメッセージはチェックする", () => {
    expect(
      decide("mcp__claude-code-remote__send_message", {
        session_id: "session_other",
        message: "候補者の一覧を新しく作る",
      }),
    ).toBe("deny");
  });

  test("別の送信先に送る同じ文は、再試行として通さない", () => {
    const send = (channel: string) =>
      decide("mcp__claude_ai_Slack__slack_send_message", {
        channel,
        text: "候補者の一覧を新しく作る",
      });
    expect(send("A")).toBe("deny");
    expect(send("B")).toBe("deny");
    expect(send("B")).toBe("allow");
  });

  test("リンク先のない承認済みのファイルがあっても、他の承認済みの文を通す", () => {
    approve("a.txt", "候補者の一覧を新しく作る\n");
    symlinkSync(join(root, "missing"), join(store, "approved", "broken.txt"));
    expect(
      decide("mcp__claude_ai_Slack__slack_send_message", {
        text: "候補者の一覧を新しく作る",
      }),
    ).toBe("allow");
  });

  test("再試行の記録にリンク先のないファイルがあっても、未承認の文はブロックする", () => {
    mkdirSync(join(store, "denied"));
    symlinkSync(join(root, "missing"), join(store, "denied", "broken"));
    expect(
      decide("mcp__claude_ai_Slack__slack_send_message", {
        text: "候補者の一覧を新しく作る",
      }),
    ).toBe("deny");
  });

  test("短い文は、承認済みの文の一部と一致しても通さない", () => {
    approve("a.txt", "この変更で了解です。と返信した\n");
    const send = () =>
      decide("mcp__claude_ai_Slack__slack_send_message", {
        channel: "A",
        text: "了解です。",
      });
    expect(send()).toBe("deny");
    approve("b.txt", "了解です。\n");
    expect(
      decide("mcp__claude_ai_Slack__slack_send_message", {
        channel: "B",
        text: "了解です。",
      }),
    ).toBe("allow");
  });

  test("2 つの承認済みのテキストの境界をまたいで一致させない", () => {
    approve("a.txt", "候補者の一覧を\n");
    approve("b.txt", "新しく作る\n");
    expect(
      decide("mcp__claude_ai_Slack__slack_send_message", {
        text: "候補者の一覧を新しく作る",
      }),
    ).toBe("deny");
  });

  test("書き込み用の MCP の未承認の文はブロックする", () => {
    expect(
      decide("mcp__claude_ai_Asana__create_tasks", {
        tasks: [{ notes: "候補者の一覧を新しく作る" }],
      }),
    ).toBe("deny");
  });

  test("読み込み用の MCP は対象外", () => {
    expect(
      decide("mcp__claude_ai_Asana__get_task", {
        query: "候補者の一覧を新しく作る",
      }),
    ).toBe("allow");
  });

  test("Artifact のタイトルと追加のファイルの未承認の文はブロックする", () => {
    writeFileSync(join(root, "page.html"), "<p>ご指摘の箇所を直しました</p>\n");
    approve("page.txt", "ご指摘の箇所を直しました\n");
    expect(
      decide("Artifact", {
        file_path: join(root, "page.html"),
        title: "新しいページの説明を書く",
      }),
    ).toBe("deny");
    writeFileSync(join(root, "about.html"), "<p>本文を新しく書く</p>\n");
    expect(
      decide("Artifact", {
        file_path: join(root, "page.html"),
        files: { "about.html": "about.html" },
        root,
      }),
    ).toBe("deny");
    expect(
      decide("Artifact", {
        file_path: join(root, "page.html"),
        files: [{ path: "about.html" }],
        root,
      }),
    ).toBe("deny");
  });

  test("Artifact で公開する JSON の未承認の文はブロックし、バイナリは読み込まない", () => {
    writeFileSync(join(root, "data.json"), '{"title": "本文を新しく書く"}\n');
    expect(decide("Artifact", { file_path: join(root, "data.json") })).toBe(
      "deny",
    );
    expect(
      decide("Artifact", {
        file_path: join(root, "missing.html"),
        files: { "d.json": "data.json" },
        root,
      }),
    ).toBe("deny");
    writeFileSync(join(root, "image.png"), "# 本文を新しく書く\n");
    expect(
      decide("Artifact", { file_path: join(root, "image.png"), asset: true }),
    ).toBe("allow");
  });

  test("Artifact のコメントへの未承認の返信はブロックする", () => {
    expect(
      decide("ArtifactComments", { action: "reply", text: "本文を新しく書く" }),
    ).toBe("deny");
    expect(decide("ArtifactComments", { action: "read" })).toBe("allow");
  });

  test("Artifact の未承認の文はブロックする", () => {
    writeFileSync(
      join(root, "page.html"),
      "<html><body><p>新しいページの説明を書く</p></body></html>\n",
    );
    expect(decide("Artifact", { file_path: join(root, "page.html") })).toBe(
      "deny",
    );
  });
});
