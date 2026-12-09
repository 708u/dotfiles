import { describe, expect, test } from "bun:test";
import { previewLanguage } from "./language.js";

describe("previewLanguage", () => {
  test("maps extensions without their own grammar to a close one", () => {
    expect(previewLanguage("src/main.ts")).toBe("js");
    expect(previewLanguage("Cargo.toml")).toBe("yaml");
    expect(previewLanguage("App.vue")).toBe("html");
  });

  test("uses the last extension", () => {
    expect(previewLanguage("a.test.tsx")).toBe("js");
  });

  test("passes other extensions through", () => {
    expect(previewLanguage("main.rs")).toBe("rs");
  });

  test("falls back to plain text without an extension", () => {
    expect(previewLanguage("Makefile")).toBe("txt");
  });
});
