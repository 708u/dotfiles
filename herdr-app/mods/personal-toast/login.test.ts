import { describe, expect, test } from "bun:test";
import { loginMachine } from "./login.js";

describe("loginMachine", () => {
  test("returns the machine that needs a login", () => {
    expect(loginMachine("dev-box_1.lan needs login; run hc machine login dev-box_1.lan")).toBe("dev-box_1.lan");
  });

  test("rejects a command for a different machine", () => {
    expect(loginMachine("a needs login; run hc machine login b")).toBeNull();
  });

  test("accepts names of up to 32 characters that start with a lowercase letter or digit", () => {
    const at = (name: string) => loginMachine(`${name} needs login; run hc machine login ${name}`);
    expect(at("a".repeat(32))).toBe("a".repeat(32));
    expect(at("a".repeat(33))).toBeNull();
    expect(at("-box")).toBeNull();
    expect(at("Box")).toBeNull();
  });

  test("rejects other text around the message", () => {
    expect(loginMachine("note: a needs login; run hc machine login a")).toBeNull();
    expect(loginMachine("a needs login; run hc machine login a now")).toBeNull();
  });

  test("returns null without a body", () => {
    expect(loginMachine(undefined)).toBeNull();
  });
});
