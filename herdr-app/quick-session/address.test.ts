import { describe, expect, test } from "bun:test";
import { terminalAddress } from "./address.ts";

describe("terminalAddress", () => {
  test("adds the machine to a remote terminal id", () => {
    expect(terminalAddress("server", "t1")).toBe("server/t1");
  });

  test("leaves a local or already addressed terminal as it is", () => {
    expect(terminalAddress(null, "t1")).toBe("t1");
    expect(terminalAddress("server", "server/t1")).toBe("server/t1");
  });
});
