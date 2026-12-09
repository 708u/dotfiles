import type { Color } from "gpui-kit";

export interface Limit { key: string; label: string; short: string; pct: number | null; reset: number | null }

// NOTE: same columns, in the same order, as statusline.sh writes to the cache.
const LIMITS = [
  { key: "5h", label: "Session", short: "5h" },
  { key: "7d", label: "Weekly", short: "1w" },
  { key: "Fable", label: "Weekly · Fable", short: "Fable" },
];

// Same thresholds as the Claude Code statusline; below the first the bar stays neutral.
export const rateColor = (pct: number): Color => pct < 50 ? "#98c379" : pct < 80 ? "#e5c07b" : "#e06c75";

// Rounded to 5 minutes like the statusline, to absorb /usage dropping the seconds.
const rounded = (epoch: number) => Math.floor((epoch + 150) / 300) * 300;

export function resetAt(epoch: number) {
  const at = new Date(rounded(epoch) * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${at.getMonth() + 1}/${at.getDate()} ${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

export function resetIn(epoch: number) {
  const minutes = Math.round((rounded(epoch) - Date.now() / 1000) / 60);
  if (minutes <= 0) return "Resets soon";
  const d = Math.floor(minutes / 1440), h = Math.floor(minutes % 1440 / 60), m = minutes % 60;
  return `Resets in ${d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`}`;
}

export function parse(text: string | null): Limit[] {
  const v = text?.trim() ? text.trim().split(/\s+/) : [];
  const num = (s: string) => /^\d+$/.test(s ?? "") ? Number(s) : null;
  return LIMITS.map((limit, i) => ({ ...limit, pct: num(v[i * 2]), reset: num(v[i * 2 + 1]) }));
}
