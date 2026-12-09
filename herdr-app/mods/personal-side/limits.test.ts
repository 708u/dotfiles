import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import { parse, rateColor, resetAt, resetIn } from "./limits.js";

describe("parse", () => {
  test("reads a percentage and a reset time per limit, in column order", () => {
    expect(parse("12 1767000000\t40 1767500000\n7 1768000000\n")).toEqual([
      { key: "5h", label: "Session", short: "5h", pct: 12, reset: 1767000000 },
      { key: "7d", label: "Weekly", short: "1w", pct: 40, reset: 1767500000 },
      { key: "Fable", label: "Weekly · Fable", short: "Fable", pct: 7, reset: 1768000000 },
    ]);
  });

  test("leaves a value that is not a whole number, or missing, as null", () => {
    expect(parse("12.5 abc - 1767500000").map(l => [l.pct, l.reset])).toEqual([[null, null], [null, 1767500000], [null, null]]);
  });

  test("keeps every limit, without values, when there is no cache", () => {
    for (const text of [null, "", "  \n"]) {
      expect(parse(text).map(l => [l.key, l.pct, l.reset])).toEqual([["5h", null, null], ["7d", null, null], ["Fable", null, null]]);
    }
  });
});

describe("rateColor", () => {
  test("turns yellow at 50 and red at 80", () => {
    expect([49, 50, 79, 80].map(rateColor)).toEqual(["#98c379", "#e5c07b", "#e5c07b", "#e06c75"]);
  });
});

describe("resetAt", () => {
  const epoch = (minute: number, second: number) => Math.floor(new Date(2026, 0, 5, 9, minute, second).getTime() / 1000);

  test("shows the local time rounded to the nearest 5 minutes", () => {
    expect(resetAt(epoch(2, 29))).toBe("1/5 09:00");
    expect(resetAt(epoch(2, 30))).toBe("1/5 09:05");
  });
});

describe("resetIn", () => {
  const now = 1767000000;
  afterEach(() => { setSystemTime(); });

  test("counts down in days and hours, hours and minutes, or minutes", () => {
    setSystemTime(now * 1000);
    expect(resetIn(now + 2 * 86400 + 3 * 3600 + 10 * 60)).toBe("Resets in 2d 3h");
    expect(resetIn(now + 3600)).toBe("Resets in 1h 0m");
    expect(resetIn(now + 90 * 60)).toBe("Resets in 1h 30m");
    expect(resetIn(now + 45 * 60)).toBe("Resets in 45m");
  });

  test("rounds the reset time to 5 minutes before counting", () => {
    setSystemTime(now * 1000);
    expect(resetIn(now + 150)).toBe("Resets in 5m");
    expect(resetIn(now + 149)).toBe("Resets soon");
  });

  test("says soon once the reset time has passed", () => {
    setSystemTime(now * 1000);
    expect(resetIn(now - 600)).toBe("Resets soon");
  });
});
