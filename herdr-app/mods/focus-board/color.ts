import type { Color } from "gpui-kit";

// A translucent tint of a theme color. Themes give colors as #rrggbb or #rrggbbaa; any other form is
// returned as it is, since appending to it would make an invalid color.
// An opaque blend: `weight` of `tint` laid over `surface`. A translucent tint over a dark surface reads as
// a murky shade; an opaque one keeps the surface's lightness. Only the first six digits of an
// #rrggbbaa color count, and any other form leaves the surface as it is.
export function mix(surface: string, tint: string, weight: number): Color {
  const hex = (c: string) => /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(c) ? c.slice(1, 7) : null;
  const a = hex(surface), b = hex(tint);
  if (!a || !b) return surface as Color;
  return "#" + [0, 2, 4].map(i => {
    const from = parseInt(a.slice(i, i + 2), 16), to = parseInt(b.slice(i, i + 2), 16);
    return Math.round(from + (to - from) * weight).toString(16).padStart(2, "0");
  }).join("") as Color;
}

export function withAlpha(color: string, alpha: string): Color {
  if (/^#[0-9a-f]{6}$/i.test(color)) return color + alpha as Color;
  if (/^#[0-9a-f]{8}$/i.test(color)) return color.slice(0, 7) + alpha as Color;
  return color as Color;
}
