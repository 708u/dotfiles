import type { Color } from "gpui-kit";

// A translucent tint of a theme color. Themes give colors as #rrggbb or #rrggbbaa; any other form is
// returned as it is, since appending to it would make an invalid color.
export function withAlpha(color: string, alpha: string): Color {
  if (/^#[0-9a-f]{6}$/i.test(color)) return color + alpha as Color;
  if (/^#[0-9a-f]{8}$/i.test(color)) return color.slice(0, 7) + alpha as Color;
  return color as Color;
}
