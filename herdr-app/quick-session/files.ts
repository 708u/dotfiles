// A pasted file. A temporary one was written by the panel and is removed once it is delivered.
export interface PastedFile {
  path: string;
  temporary: boolean;
}

// What stands for a pasted file in the prompt, in the order of the files.
export const PLACE = String.fromCharCode(0xfffc);

// hc takes at most 8 MB on stdin, which a screenshot of a large screen can pass.
export const PART = 4 * 1024 * 1024;

// Adds stdin to a file of its own for the session, and prints its path. Old ones go at the same time.
export const RECEIVE_SCRIPT = 'umask 077; d="$HOME/.cache/quick-session"; mkdir -p "$d" || exit; ' +
  'find "$d" -type f -mtime +30 -delete 2>/dev/null; cat >> "$d/$1" && printf %s "$d/$1"';

// A name that needs no quoting anywhere and does not meet that of another session.
export function deliveredName(path: string, now: number, index: number): string {
  const name = path.split("/").pop() ?? "";
  return now + "-" + index + "-" + name.replace(/[^\p{L}\p{N}._-]+/gu, "-");
}

// Whether a mention can hold the path. A quote or a line break would end it, and the rest of the
// name would be read as part of the prompt.
export const mentionable = (path: string) => !/["\\\p{Cc}\p{Zl}\p{Zp}]/u.test(path);

// Claude Code reads a mentioned file, an image too, before its first answer. The quotes and the
// spaces keep the text around a mention from being taken as part of the path.
export function withMentions(prompt: string, paths: string[]): string {
  if (!paths.every(mentionable)) throw new Error("prompt に書けない名前のファイルがある");
  const [first, ...rest] = prompt.split(PLACE);
  return rest.reduce((text, part, i) => {
    const before = text === "" || /\s$/.test(text) ? "" : " ";
    const after = part === "" || /^\s/.test(part) ? "" : " ";
    return text + before + '@"' + paths[i] + '"' + after + part;
  }, first);
}
