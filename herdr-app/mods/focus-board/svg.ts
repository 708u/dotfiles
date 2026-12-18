// Free-form figures Claude draws as SVG. The board file may be written by any process, so the mod checks
// a figure again before drawing it.

// NOTE: the same rules as the svg check in the focus-board skill's ops.ts.
export const SVG_MAX_LENGTH = 16000;
export const SVG_MAX_HEIGHT = 560;

// Anything that runs code, pulls in another document or reaches outside the figure.
const FORBIDDEN: [RegExp, string][] = [
  [/<script/i, "<script"],
  [/<style/i, "<style"],
  [/<foreignObject/i, "<foreignObject"],
  [/<image/i, "<image"],
  [/<!ENTITY/i, "<!ENTITY"],
  [/<!DOCTYPE/i, "<!DOCTYPE"],
  [/javascript:/i, "javascript:"],
];
// oxlint-disable-next-line no-control-regex
const CONTROL_BUT_NEWLINE = /[\x00-\x09\x0b-\x1f\x7f-\x9f]/;

export interface ViewBox { width: number; height: number }

export function viewBox(source: string): ViewBox | null {
  const root = source.trim().match(/^<svg\b[^>]*>/i)?.[0];
  const value = root?.match(/\bviewBox\s*=\s*["']([^"']*)["']/i)?.[1];
  const numbers = value?.trim().split(/[\s,]+/).map(Number);
  if (!numbers || numbers.length !== 4 || !numbers.every(Number.isFinite)) return null;
  const [, , width, height] = numbers;
  return width > 0 && height > 0 ? { width, height } : null;
}

// Why the figure can't be drawn, or null when it can.
export function svgProblem(source: string): string | null {
  if (source.length > SVG_MAX_LENGTH) return "too long";
  const trimmed = source.trim();
  if (!/^<svg\b/i.test(trimmed) || !/<\/svg>$/i.test(trimmed)) return "not an <svg> element";
  if (CONTROL_BUT_NEWLINE.test(source)) return "control character";
  for (const [pattern, name] of FORBIDDEN) if (pattern.test(source)) return name;
  if (/\son[a-z]+\s*=/i.test(source)) return "event attribute";
  for (const m of source.matchAll(/\bhref\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi)) {
    const value = m[1].replace(/^["']|["']$/g, "").trim();
    if (!value.startsWith("#")) return "external href";
  }
  if (!viewBox(source)) return "no usable viewBox";
  return null;
}

const TOKENS: Record<string, string> = {
  fg: "foreground", muted: "muted", dim: "dim", border: "border", surface: "raised",
  bg: "background", accent: "accent", done: "done", blocked: "blocked", working: "working",
};

// The figure in the person's theme: @fg and the other tokens, and currentColor, become theme colors.
// A token only counts as a whole word, so @fgcolor stays as it is.
export function themeSvg(source: string, colors: Record<string, string>): string {
  return source
    .replace(/@([a-z]+)(?![\w-])/g, (whole, name: string) => (TOKENS[name] && colors[TOKENS[name]]) || whole)
    .replace(/\bcurrentColor\b/g, colors.foreground ?? "currentColor");
}

// A file name for the drawn figure (cyrb53); it only has to tell figures apart.
export function svgHash(text: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, "0");
}

// Full width, with the height the viewBox asks for, but never taller than SVG_MAX_HEIGHT.
export function figureSize(box: ViewBox, room: number): { width: number; height: number } {
  const width = Math.max(0, room);
  const height = width * box.height / box.width;
  if (height <= SVG_MAX_HEIGHT) return { width, height };
  return { width: SVG_MAX_HEIGHT * box.width / box.height, height: SVG_MAX_HEIGHT };
}

// Which drawn figures to delete so that at most `keep` remain, least recently used first.
export function staleFigures(files: string[], used: Record<string, number>, keep: number): string[] {
  const figures = files.filter(f => /^svg-[0-9a-f]+\.svg$/.test(f));
  if (figures.length <= keep) return [];
  const at = (f: string) => used[f.slice(4, -4)] ?? 0;
  return [...figures].sort((a, b) => at(a) - at(b)).slice(0, figures.length - keep);
}
