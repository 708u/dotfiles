import { describe, expect, test } from "bun:test";
import { address, localSpaceId, machineOf } from "./address.js";

describe("address", () => {
  test("leaves a terminal on this machine as it is", () => {
    expect(address("t1", null)).toBe("t1");
  });

  test("prefixes a terminal on another machine once", () => {
    expect(address("t1", "srv")).toBe("srv/t1");
    expect(address("srv/t1", "srv")).toBe("srv/t1");
  });

  test("prefixes a terminal whose name only starts with the machine's", () => {
    expect(address("srv2", "srv")).toBe("srv/srv2");
  });
});

describe("machineOf", () => {
  test("reads the machine before the first slash", () => {
    expect(machineOf("srv/t1")).toBe("srv");
  });

  test("returns null for a terminal on this machine", () => {
    expect(machineOf("t1")).toBeNull();
  });
});

describe("localSpaceId", () => {
  test("drops the machine prefix", () => {
    expect(localSpaceId("srv/s1", "srv")).toBe("s1");
  });

  test("keeps an id on this machine or under another prefix", () => {
    expect(localSpaceId("s1", null)).toBe("s1");
    expect(localSpaceId("other/s1", "srv")).toBe("other/s1");
  });
});
