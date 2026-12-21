import { expect, test } from "bun:test";
import { PLACEHOLDERS } from "./placeholders.ts";

test("has no duplicates", () => {
  expect(new Set(PLACEHOLDERS.map((p) => p.text)).size).toBe(PLACEHOLDERS.length);
});

test("fits the width of the prompt", () => {
  // Full-width characters are as wide as the 18 px font, others about half.
  const width = (s: string) => [...s].reduce((w, c) => w + (c.charCodeAt(0) < 0x80 ? 11 : 18), 0);
  expect(PLACEHOLDERS.filter((p) => width(p.text) > 575)).toEqual([]);
});

test("names hours and days that exist", () => {
  for (const { hours = [0, 24], days = [] } of PLACEHOLDERS) {
    expect(hours.every((h) => Number.isInteger(h) && h >= 0 && h <= 24)).toBe(true);
    expect(hours[0]).not.toBe(hours[1]);
    expect(days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)).toBe(true);
  }
});
