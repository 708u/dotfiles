// Links written in the text of a board: [name](url), or a bare url shown as it is.

export type Segment = { text: string; url?: string };

// An absolute http or https URL whose host is a name or an IP address. Credentials before the host are
// refused, since they let the start of a URL look like a host it doesn't go to.
// NOTE: the same rules as the link parsing in the focus-board skill's ops.ts.
const URL_SHAPE = /^https?:\/\/(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*|\[[0-9a-f:.]+\])(?::\d{1,5})?(?:[/?#]\S*)?$/i;
// A bare url runs over printable ASCII but < > and ".
const LINK = /\[([^\]]+)\]\(([^)\s]+)\)|https?:\/\/[\x21\x23-\x3b\x3d\x3f-\x7e]+/g;
// Punctuation that ends a sentence more often than a bare url.
const TRAILING = /[.,;:!?)\]']+$/;

export const linkUrl = (url: string) => URL_SHAPE.test(url) && /^https?:/.test(url) ? url : null;

// The text in order, with each link a segment of its own. A link that isn't a valid URL stays as text.
export function segments(text: string): Segment[] {
  const out: Segment[] = [];
  const plain = (s: string) => {
    if (!s) return;
    const last = out.at(-1);
    if (last && last.url === undefined) last.text += s;
    else out.push({ text: s });
  };
  let at = 0;
  LINK.lastIndex = 0;
  for (let m = LINK.exec(text); m; m = LINK.exec(text)) {
    plain(text.slice(at, m.index));
    if (m[1] !== undefined) {
      const url = linkUrl(m[2]);
      if (url) out.push({ text: m[1], url });
      else plain(m[0]);
      at = m.index + m[0].length;
      continue;
    }
    const raw = m[0].replace(TRAILING, "");
    const url = linkUrl(raw);
    if (url) out.push({ text: url, url });
    else plain(raw);
    at = m.index + raw.length;
    LINK.lastIndex = at;
  }
  plain(text.slice(at));
  return out.length ? out : [{ text }];
}

export const hasLink = (text: string) => segments(text).some(s => s.url !== undefined);

// Every ASCII punctuation character can be escaped in Markdown, so escaping all of them keeps the text
// from turning into emphasis, lists, headings or HTML.
const escapeText = (s: string) => s.replace(/[!-/:-@[-`{-~]/g, "\\$&");
const escapeUrl = (s: string) => s.replace(/[\\()<>]/g, "\\$&");

// The segments as Markdown that shows the same text, with each link inline. A line break stays a line break.
export const markdownOf = (parts: Segment[]) => parts
  .map(p => p.url === undefined ? escapeText(p.text) : `[${escapeText(p.text)}](${escapeUrl(p.url)})`)
  .join("")
  .replace(/\n/g, "  \n");
