import { describe, expect, test } from "bun:test";
import { parse } from "./stats.js";

describe("parse", () => {
  test("turns the seven numbers into CPU, memory and disk use", () => {
    // idle 25.5 %, free 40 %, disk 1e9 KB with 2.5e8 KB available, 32 GiB of memory, 10 cores, load 3.456
    expect(parse("25.5 40 1000000000 250000000 34359738368 10 3.456\n")).toEqual([
      { label: "CPU", pct: 75, detail: "load 3.5 / 10 cores" },
      { label: "Mem", pct: 60, detail: "memory pressure · 32 GB" },
      { label: "Disk", pct: 75, detail: "768 / 1024 GB" },
    ]);
  });

  test("returns null unless there are exactly seven numbers", () => {
    expect(parse("")).toBeNull();
    expect(parse("1 2 3 4 5 6")).toBeNull();
    expect(parse("1 2 3 4 5 6 7 8")).toBeNull();
    expect(parse("1 2 3 4 5 6 x")).toBeNull();
  });
});
