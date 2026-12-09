import { describe, expect, test } from "bun:test";
import { machineOf, terminalAddress } from "./address.js";

describe("machineOf", () => {
  test("is null for a terminal on this computer", () => {
    expect(machineOf("t1")).toBeNull();
  });

  test("names the machine of a remote terminal", () => {
    expect(machineOf("server/t1")).toBe("server");
  });
});

describe("terminalAddress", () => {
  test("adds the machine to a remote terminal id", () => {
    expect(terminalAddress("server", "t1")).toBe("server/t1");
  });

  test("leaves a local or already addressed terminal as it is", () => {
    expect(terminalAddress(null, "t1")).toBe("t1");
    expect(terminalAddress("server", "server/t1")).toBe("server/t1");
  });
});
