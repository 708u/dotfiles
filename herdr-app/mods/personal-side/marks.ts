import type { SpaceInfo } from "herdr";

export const PALETTE = [
  ["ansi6", "Cyan"], ["ansi3", "Yellow"], ["ansi4", "Blue"],
  ["ansi5", "Magenta"], ["ansi2", "Green"], ["ansi1", "Red"],
];
export const DEFAULT_COLOR = PALETTE[0][0];

// Keep the whole leading emoji in the avatar (same rule in spaces and picker).
// Newer pictographs such as 🖥 may be drawn as emoji without VS16. A trailing
// selector, modifier or joiner can signal that we matched only part of a glyph.
export const EMOJI = /^(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|(?:\p{Emoji_Presentation}|(?=[\u{1F000}-\u{1FFFF}])\p{Extended_Pictographic}|\p{Extended_Pictographic}(?=\uFE0F)|\p{Emoji_Modifier_Base}(?=\p{Emoji_Modifier}))\uFE0F?[\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)(?![\p{Grapheme_Extend}\p{Emoji_Modifier}\u200D])/u;

// Gives each space without a color, other than home ("~"), the least used one, the first in PALETTE
// on a tie. Returns whether it gave any.
export function assignColors(colors: Record<string, string>, sp: SpaceInfo[]): boolean {
  let changed = false;
  const counts = new Map<string, number>(PALETTE.map(([token]) => [token, 0]));
  for (const color of Object.values(colors)) if (counts.has(color)) counts.set(color, counts.get(color) + 1);
  for (const p of sp) {
    if (colors[p.id] || p.name === "~") continue;
    let color = DEFAULT_COLOR;
    for (const [token, count] of counts) if (count < counts.get(color)) color = token;
    colors[p.id] = color;
    counts.set(color, counts.get(color) + 1);
    changed = true;
  }
  return changed;
}
