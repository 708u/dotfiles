// PreToolUse hook。リポジトリへの書き込みや外部サービスへの送信に、natural-japanese の
// finalize.sh で承認されていない日本語の行が含まれている場合、ツール呼び出しをブロックする。
//
// natural-japanese と同様に、人に届くテキストと、リポジトリ内のドキュメントやコメントのみを対象とする。
// - Write / Edit / MultiEdit: git で管理されているファイル。ドキュメントは全文、コードはコメントのみ
// - Bash: git commit、tag、merge、notes のメッセージ、gh を使った pr / issue / release の作成、編集、コメント、gh api の引数
// - Artifact: 公開される HTML とそのタイトル・説明、Artifact へのコメントに対する返信
// - MCP: 書き込みを示す名前のツールの引数
//
// hook のバグによってすべての作業が止まらないよう、チェック自体が失敗したときはブロックしない。
// 代わりに、壊れたチェックが見落とされないように、失敗がユーザーに表示される。
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

type Mode = "text" | "code";

type Edit = {
  old_string?: string;
  new_string?: string;
  replace_all?: boolean;
};

type ToolInput = Edit & {
  file_path?: string;
  content?: string;
  edits?: Edit[];
  command?: string;
  action?: string;
  text?: string;
  title?: string;
  description?: string;
  label?: string;
  root?: string;
  files?: unknown;
  session_id?: string;
};

type HookInput = {
  tool_name?: string;
  tool_input?: ToolInput;
  cwd?: string;
};

type HookOutput = {
  hookSpecificOutput?: {
    hookEventName: "PreToolUse";
    permissionDecision: "deny";
    permissionDecisionReason: string;
  };
  systemMessage?: string;
};

// 数日前に承認されたテキストは、同じ文を別の場所に投稿する場合でも使われないため、除外する
const RETENTION_DAYS = 7;

// NOTE: 直接記述された場合でも --amend で再承認された場合でも小さな修正が受け入れられるよう、この値は finalize.sh の AMEND_MAX_CHARS と同じにしておくこと。
const AMEND_MAX_CHARS = 20;

// 短い文は偶然無関係なテキストの一部と一致することがあるため、これより短い文は他のテキストの一部ではなく、文全体とのみ比較する。
const MIN_KEY_CHARS = 6;

const RETRY_MINUTES = 60;

const JAPANESE = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;
const NON_JAPANESE =
  /[^\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}ー]/gu;

// 書き込み先で箇条書きやテーブルの書式が異なる場合でもチェックが機能するよう、
// スペースと Markdown 記号を除いて比較する
export function normalize(s: string): string {
  return s.replace(/^\s*\d+[.)]\s+/gm, "").replace(/[\s　|*_`#>+\-]+/g, "");
}

export function japaneseKey(s: string): string {
  return s.replace(NON_JAPANESE, "");
}

// a < b のような比較演算子を残すため、タグ名で始まるテキストのみをタグとして扱う。1 行ずつチェックするため、行頭の属性や行末の閉じられていないタグも、複数行に分割されたタグの一部として削除する。
function stripTags(s: string): string {
  return s
    .replace(/<\/?[A-Za-z](?:[^<>\n]|\n(?!\s*\n))*>/g, "")
    .replace(/^\s*(?:[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*')\s*)+\/?>/gm, "")
    .replace(/<\/?[A-Za-z][^<>\n]*$/gm, "");
}

// mode は各行のどの部分をチェックするかを決める。
// - text: HTML タグを除いた行全体。Markdown 内に書かれたタグも除去する
// - code: コメント部分のみ。文字列リテラルなどの中の日本語はチェックしない
function target(line: string, mode: Mode): string | undefined {
  if (mode === "text") return stripTags(line);
  const m =
    line.match(/^\s*(?:\/\/+|#+|--|;+|\/\*+|\*+|<!--)\s?(.*)$/) ??
    line.match(/\s(?:\/\/|#)\s+(.*)$/);
  return m?.[1].replace(/\s*(?:\*\/|-->)\s*$/, "");
}

// テーブル行の各セルを承認済みテキストと比較する
function sentences(line: string, mode: Mode): string[] {
  const t = target(line, mode);
  if (t === undefined) return [];
  return t
    .split("|")
    .flatMap((cell) => cell.split(/(?<=。)/))
    .filter((s) => JAPANESE.test(s));
}

function distance(a: string, b: string, max: number): number {
  const x = [...a];
  const y = [...b];
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= y.length; j++) {
      const v = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1),
      );
      cur.push(v);
      rowMin = Math.min(rowMin, v);
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[y.length];
}

// 既存のファイルにすでにある文は、移動や改行位置の変更であるため、承認済みとして扱う。
// ASCII、コード、数字、空白を除いた日本語文字が、既存のテキストまたは承認済みのテキストと一致する場合も、その文は承認済みとして扱われる。
// これにより、識別子を追加・置換しただけの変更は承認済みとして扱われる。
// 既存ファイル内の文と日本語がわずかに異なるだけの文も、変更された文字数の合計が上限内に収まっている限り、同様に扱われる。
export function unapprovedLines(
  input: string,
  mode: Mode,
  approvedTexts: string[],
  existingText: string,
): string[] {
  // 2 つのテキストの境界をまたいで一致しないように、normalize が保持する文字で結合する。
  const corpus = (texts: string[], sentenceMode: Mode) => {
    const stripped = texts.map((t) => (mode === "text" ? stripTags(t) : t));
    return {
      normalized: stripped.map(normalize).join("\0"),
      key: stripped.map(japaneseKey).join("\0"),
      sentences: new Set(
        texts
          .flatMap((t) => t.split("\n"))
          .flatMap((l) => sentences(l, sentenceMode))
          .map(normalize),
      ),
    };
  };
  const approved = corpus(approvedTexts, "text");
  const existing = corpus([existingText], mode);
  const candidates = [
    ...new Set(
      existingText
        .split("\n")
        .flatMap((l) => sentences(l, mode))
        .map(japaneseKey),
    ),
  ];

  // 対象の文と既存ファイル内の文との間で、変更された日本語文字数の最小値を返す。
  // 日本語の半分以上が変更された文は小さな修正ではなく書き直しとみなされるため、undefined が返される。
  const nearestDistance = (key: string): number | undefined => {
    const limit = Math.min(
      AMEND_MAX_CHARS,
      Math.floor(([...key].length - 1) / 2),
    );
    let best: number | undefined;
    for (const candidate of candidates) {
      if (Math.abs([...candidate].length - [...key].length) > limit) continue;
      const d = distance(key, candidate, limit);
      if (d <= limit && (best === undefined || d < best)) best = d;
      if (best === 0) break;
    }
    return best;
  };

  const unapproved: string[] = [];
  const smallEdits: string[] = [];
  let changed = 0;
  // 呼び出しがブロックされることが確定すると、残りの文は小さな修正を検出せずに報告される。大きなドキュメントでは、それらを既存のすべての文と比較するのに時間がかかりすぎるためである。
  let blocked = false;
  for (const line of input.split("\n")) {
    let status: "approved" | "small" | "unapproved" = "approved";
    for (const sentence of sentences(line, mode)) {
      const n = normalize(sentence);
      if (n === "" || existing.sentences.has(n) || approved.sentences.has(n))
        continue;
      if (
        [...n].length >= MIN_KEY_CHARS &&
        (existing.normalized.includes(n) || approved.normalized.includes(n))
      )
        continue;
      const key = japaneseKey(sentence);
      if (
        [...key].length >= MIN_KEY_CHARS &&
        (existing.key.includes(key) || approved.key.includes(key))
      )
        continue;
      const d = blocked ? undefined : nearestDistance(key);
      if (d === undefined) {
        status = "unapproved";
        blocked = true;
        break;
      }
      changed += d;
      status = "small";
      if (changed > AMEND_MAX_CHARS) blocked = true;
    }
    if (status === "unapproved") unapproved.push(line);
    if (status === "small") smallEdits.push(line);
  }
  return changed > AMEND_MAX_CHARS
    ? [...unapproved, ...smallEdits]
    : unapproved;
}

const PIECE = String.raw`\$'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|'[^']*'|[^\s;&|()<>"']+`;
const TOKEN = `(?:${PIECE})+`;
const FIELD = String.raw`[\w\[\]]+=`;

// シェルコマンドのうち、テキストとして送信される部分を出力する。
//
// - texts: -m、--body、--title、-f/-F key=value などのメッセージ引数、here-string、ヒアドキュメントの本文
// - files: -F、--field、--input、--file、--body-file、--notes-file で 本文として渡されるファイルと、< や cat で読み込まれるファイルのパス。相対パスはコマンドを実行するディレクトリを基準に解決される
// - bodyInCommand: コマンド自体がヒアドキュメントで本文を書き出しているかどうか
//
// 変数は、同じコマンド内で代入されているか、環境変数として設定されている場合にのみ展開される。
// sed スクリプトなど、コマンドの他の部分は出力されない。
// 本文が標準入力から読み込まれる場合、コマンド置換で組み立てられる場合、またはリダイレクトでファイルに書き込まれる場合は本文を抽出できないため、コマンド全体をクォートと改行で分割して texts に追加する。
export function commandTexts(
  command: string,
  env: Record<string, string | undefined> = process.env,
  cwd: string = process.cwd(),
) {
  const vars: Record<string, string> = {};
  const expandPiece = (raw: string) => {
    if (raw.startsWith("$'"))
      return raw
        .slice(2, -1)
        .replace(/\\(.)/g, (_, c: string) => ({ n: "\n", t: "\t" })[c] ?? c);
    if (raw.startsWith("'")) return raw.slice(1, -1);
    const s = raw.startsWith('"')
      ? raw.slice(1, -1).replace(/\\(.)/g, "$1")
      : raw;
    return s
      .replace(
        /\$\{?([A-Za-z_]\w*)\}?/g,
        (m, name: string) => vars[name] ?? env[name] ?? m,
      )
      .replace(/^~(?=\/|$)/, env.HOME ?? "~");
  };
  const expand = (raw: string) =>
    [...raw.matchAll(new RegExp(PIECE, "g"))]
      .map((m) => expandPiece(m[0]))
      .join("");
  for (const m of command.matchAll(
    new RegExp(
      String.raw`(?:^|[\s;&|(])(?:export\s+)?([A-Za-z_]\w*)=(${TOKEN})`,
      "g",
    ),
  )) {
    vars[m[1]] = expand(m[2]);
  }

  let base = cwd;
  const cd = command.match(
    new RegExp(String.raw`^\s*cd\s+(${TOKEN})\s*(?:&&|;)`),
  );
  if (cd) base = resolve(base, expand(cd[1]));
  const gitDir = command.match(new RegExp(String.raw`\bgit\s+-C\s+(${TOKEN})`));
  if (gitDir) base = resolve(base, expand(gitDir[1]));

  const files: string[] = [];
  let stdin = false;
  for (const m of command.matchAll(
    new RegExp(
      String.raw`(?:^|\s)(?:-F(?:=|\s+)?|(?:--field|--input|--file|--body-file|--notes-file)(?:=|\s+))(${TOKEN})`,
      "g",
    ),
  )) {
    const value = expand(m[1]);
    if (value === "-") {
      stdin = true;
      continue;
    }
    const field = value.match(new RegExp(`^${FIELD}(@?)(.*)$`, "s"));
    if (!field) files.push(resolve(base, value));
    else if (field[1] === "@") files.push(resolve(base, field[2]));
  }
  for (const m of command.matchAll(
    new RegExp(
      String.raw`(?:^|[^<])<(?![<(&])\s*(${TOKEN})|\bcat\s+(${TOKEN})\s*[)|]`,
      "g",
    ),
  )) {
    files.push(resolve(base, expand(m[1] ?? m[2])));
  }

  const texts: string[] = [];
  const short = String.raw`-[A-Za-z]*m|-[bftnF]`;
  const long = String.raw`--message|--body|--title|--notes|--field|--raw-field|--subject|--comment`;
  // -n と -f は値なしで使用できるため、- で始まる単語は値ではなく次のフラグとして扱う。
  for (const m of command.matchAll(
    new RegExp(
      String.raw`(?:^|\s)(?:(?:${short})(?:=|\s+)?|(?:${long})(?:=|\s+))(?!-)(${TOKEN})`,
      "g",
    ),
  )) {
    texts.push(expand(m[1]).replace(new RegExp(`^${FIELD}(?!@)`), ""));
  }
  for (const m of command.matchAll(
    new RegExp(String.raw`<<<[ \t]*(${TOKEN})`, "g"),
  )) {
    texts.push(expand(m[1]));
  }
  let heredoc = false;
  for (const m of command.matchAll(
    /<<-?[ \t]*(['"]?)\\?([^\s'"<>;&|()]+)\1[^\n]*\n([\s\S]*?)^[ \t]*\2[ \t]*$/gm,
  )) {
    texts.push(m[3]);
    heredoc = true;
  }
  const redirect = /(?:^|[^<>&\d])>>?(?!&)/.test(command);
  if (stdin || redirect || /\$\(|`/.test(command)) {
    texts.push(...command.split(/["'\n]/));
  }
  return { texts, files, bodyInCommand: heredoc };
}

// Write、Edit、または MultiEdit が生成する行を、変更後の内容として出力する。
// new_string は行の一部のみを置換することが多いため、その行の残りの部分とあわせてチェックされる。
export function editedLines(input: ToolInput, existing: string): string {
  if (typeof input.content === "string") return input.content;
  let content = existing;
  const lines: string[] = [];
  for (const edit of input.edits ?? [input]) {
    const old = edit.old_string ?? "";
    const replacement = edit.new_string ?? "";
    let at = old === "" ? -1 : content.indexOf(old);
    if (at < 0) {
      lines.push(replacement);
      continue;
    }
    while (at >= 0) {
      const start = at === 0 ? 0 : content.lastIndexOf("\n", at - 1) + 1;
      const after = at + old.length;
      const end =
        content.indexOf("\n", after) < 0
          ? content.length
          : content.indexOf("\n", after);
      lines.push(
        content.slice(start, at) + replacement + content.slice(after, end),
      );
      content = content.slice(0, at) + replacement + content.slice(after);
      at = edit.replace_all
        ? content.indexOf(old, at + replacement.length)
        : -1;
    }
  }
  return lines.join("\n");
}

const ARTIFACT_TEXT =
  /\.(html?|md|mdx|markdown|txt|json|js|mjs|css|svg|csv|xml)$/i;

function artifactFiles(input: ToolInput, cwd: string): string[] {
  const base = resolve(cwd, input.root ?? "");
  const files = input.files;
  const sources = Array.isArray(files)
    ? files.map((f) => f?.path)
    : files && typeof files === "object"
      ? Object.values(files).map((v) => (typeof v === "string" ? v : v?.from))
      : [];
  return sources
    .filter((s): s is string => typeof s === "string")
    .map((s) => resolve(base, s))
    .filter((path) => ARTIFACT_TEXT.test(path));
}

function modeForPath(path: string): Mode {
  return /\.(md|mdx|markdown|txt|rst|adoc|html|htm)$/i.test(path)
    ? "text"
    : "code";
}

function git(dir: string, ...args: string[]): boolean {
  return (
    Bun.spawnSync(["git", "-C", dir, ...args], {
      stdout: "ignore",
      stderr: "ignore",
    }).exitCode === 0
  );
}

// 出力先が git で管理されているファイルかどうかを判定する。新しいファイルの場合は、最も近い既存の親ディレクトリから確認する
function inRepository(path: string): boolean {
  let dir = dirname(path);
  while (!existsSync(dir) && dir !== "/") dir = dirname(dir);
  return (
    git(dir, "rev-parse", "--is-inside-work-tree") &&
    !git(dir, "check-ignore", "-q", path)
  );
}

const AUTO_MEMORY = /\/\.claude\/projects\/[^/]+\/memory\//;

// ~/.claude 配下のファイルなど、リポジトリ外からのリンクを経由して到達する追跡対象ファイルもチェックされるように、シンボリックリンクを解決する。
function realPath(path: string): string {
  const rest: string[] = [];
  let dir = path;
  while (!existsSync(dir) && dir !== "/") {
    rest.unshift(basename(dir));
    dir = dirname(dir);
  }
  return join(realpathSync(dir), ...rest);
}

function readText(path: string): string {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
}

function modifiedAt(path: string): number | undefined {
  try {
    const stat = statSync(path);
    return stat.isFile() ? stat.mtimeMs : undefined;
  } catch {
    return undefined;
  }
}

function readApproved(dir: string): string[] {
  const limit = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
  try {
    return readdirSync(dir)
      .map((name) => join(dir, name))
      .filter((path) => (modifiedAt(path) ?? 0) > limit)
      .map(readText);
  } catch {
    return [];
  }
}

const COMMIT_OR_GH =
  /\bgit\b[^;&|\n]*?\s(?:commit|tag|merge|notes)(?:\s|$)|\bgh\s+(?:(?:pr|issue|release)\s+(?:create|edit|comment|review|merge|close)|api)\b/;
const MCP_READ = new Set([
  "get",
  "list",
  "search",
  "read",
  "fetch",
  "find",
  "query",
  "view",
  "describe",
  "download",
  "export",
]);
const MCP_WRITE = new Set([
  "send",
  "create",
  "update",
  "reply",
  "post",
  "comment",
  "draft",
  "forward",
  "schedule",
  "write",
  "edit",
  "batch",
  "append",
  "add",
  "insert",
  "replace",
  "set",
  "upload",
  "publish",
  "share",
  "submit",
  "put",
  "upsert",
  "merge",
  "push",
  "save",
  "patch",
]);

// 動詞はツール名の中で最初に現れる既知の動詞とする。これにより、comments や drafts のような単語を含む名前の読み取りツールが書き込みとして扱われないようにする。batch の後には、batch_get のように実際の操作が続く。
export function isMcpWrite(tool: string): boolean {
  const verbs = (tool.split("__").pop() ?? "")
    .replace(/([a-z])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((word) => MCP_READ.has(word) || MCP_WRITE.has(word));
  const verb = verbs[0] === "batch" && verbs.length > 1 ? verbs[1] : verbs[0];
  return verb !== undefined && MCP_WRITE.has(verb);
}

// Claude Code Project の会話への報告は Claude Code を操作する本人しか読まないため、natural-japanese の対象外である。
function isProjectReport(tool: string, input: ToolInput): boolean {
  return (
    tool === "mcp__hearthbot__update_progress_checklist" ||
    (tool === "mcp__claude-code-remote__send_message" &&
      input.session_id === "@parent")
  );
}

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object")
    return Object.values(value).flatMap(strings);
  return [];
}

export function run(raw: string, store: string): HookOutput | undefined {
  const {
    tool_name: tool = "",
    tool_input: input = {},
    cwd = process.cwd(),
  } = JSON.parse(raw) as HookInput;
  let approvedTexts: string[] | undefined;
  const unapproved: string[] = [];
  const errors: string[] = [];
  const check = (mode: Mode, text: string, existingPath?: string) => {
    approvedTexts ??= readApproved(join(store, "approved"));
    const existing = existingPath ? readText(existingPath) : "";
    unapproved.push(...unapprovedLines(text, mode, approvedTexts, existing));
  };

  if (tool === "Write" || tool === "Edit" || tool === "MultiEdit") {
    if (!input.file_path) return;
    const requested = resolve(cwd, input.file_path);
    // auto memory は AI のみが読み込むため、natural-japanese の対象外である。リポジトリへの symlink で共有している memory がチェックされないよう、symlink を解決する前のパスで判定する。
    if (AUTO_MEMORY.test(requested)) return;
    const file = realPath(requested);
    if (!inRepository(file)) return;
    check(modeForPath(file), editedLines(input, readText(file)), file);
  } else if (tool === "Bash") {
    const command = input.command ?? "";
    if (!COMMIT_OR_GH.test(command)) return;
    const { texts, files, bodyInCommand } = commandTexts(
      command,
      process.env,
      cwd,
    );
    // 本文をファイルとして渡す引数。
    // 同じコマンド内のヒアドキュメントで作成されるファイルはまだ存在しないが、ヒアドキュメント自体はテキストとしてチェックされる。
    for (const path of files) {
      if (path.includes("$")) {
        errors.push(
          `本文のファイル (${path}) の変数を展開できません。変数は同じコマンドの中で代入してください`,
        );
      } else if (existsSync(path)) {
        check("text", readText(path));
      } else if (!bodyInCommand) {
        errors.push(`本文のファイル (${path}) を読み込めません`);
      }
    }
    // sed スクリプトや変数代入がテキストとして扱われないよう、コマンド全体ではなくメッセージ引数とヒアドキュメントのみをチェックする。
    check("text", texts.join("\n"));
  } else if (tool === "Artifact") {
    if ((input.action ?? "publish") !== "publish") return;
    check(
      "text",
      [input.title, input.description, input.label].filter(Boolean).join("\n"),
    );
    if (input.file_path) {
      const file = resolve(cwd, input.file_path);
      if (ARTIFACT_TEXT.test(file) && existsSync(file))
        check("text", readText(file));
    }
    for (const file of artifactFiles(input, cwd)) {
      if (existsSync(file)) check("text", readText(file));
    }
  } else if (tool === "ArtifactComments") {
    if (input.action !== "reply") return;
    check("text", input.text ?? "");
  } else if (tool.startsWith("mcp__")) {
    if (!isMcpWrite(tool) || isProjectReport(tool, input)) return;
    check("text", strings(input).join("\n"));
  } else {
    return;
  }

  const lines = [...new Set(unapproved)];
  if (lines.length === 0 && errors.length === 0) return;

  // 同じツール呼び出しが RETRY_MINUTES 以内に再送された場合は許可する。ハッシュにはツール名と入力全体が含まれるため、同じテキストを別の宛先に送信した場合は再度チェックされる。
  // これにより、既存テキストの引用やコピーしたログなど、skill の対象外のテキストを記述できるようになる。
  // 読み取れない本文ファイルは内容がチェックされていないため、常にブロックされる。
  if (errors.length === 0) {
    const denied = join(store, "denied");
    const marker = join(
      denied,
      createHash("sha256")
        .update(JSON.stringify([tool, input, lines]))
        .digest("hex"),
    );
    const expiry = Date.now() - RETRY_MINUTES * 60 * 1000;
    if ((modifiedAt(marker) ?? 0) > expiry) {
      rmSync(marker, { force: true });
      return;
    }
    mkdirSync(denied, { recursive: true });
    for (const name of readdirSync(denied)) {
      const path = join(denied, name);
      if ((modifiedAt(path) ?? Infinity) <= expiry)
        rmSync(path, { force: true });
    }
    writeFileSync(marker, "");
  }

  const retry =
    errors.length > 0
      ? errors.slice(0, 20).join("\n")
      : "既存の文の引用やログの転記など、skill の対象外の文だけであれば、同じ内容で再実行すると通ります。";
  const reason = [
    "natural-japanese で承認していない日本語が含まれています。natural-japanese skill の手順 (英語で書く、translate.sh で翻訳する、英語と照合する、finalize.sh で承認する) を通した最終稿を使ってください。",
    retry,
    "承認されていない行:",
    ...lines.slice(0, 20),
  ].join("\n");
  return {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: reason,
    },
  };
}

if (import.meta.main) {
  const store =
    process.env.NATURAL_JAPANESE_STORE ??
    join(process.env.HOME ?? "", ".cache/natural-japanese");
  let output: HookOutput | undefined;
  try {
    output = run(await Bun.stdin.text(), store);
  } catch (error) {
    output = {
      systemMessage: `natural-japanese-gate の判定に失敗したため、ブロックせずに通しました: ${error}`,
    };
  }
  if (output) process.stdout.write(JSON.stringify(output));
}
