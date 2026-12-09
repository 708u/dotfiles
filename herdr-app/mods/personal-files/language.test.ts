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

  test("takes the extension from the file name, not from a folder", () => {
    expect(previewLanguage("conf.d/settings")).toBe("txt");
    expect(previewLanguage("conf.d/app.toml")).toBe("yaml");
  });

  test("ignores the case of the extension", () => {
    expect(previewLanguage("README.TS")).toBe("js");
    expect(previewLanguage("NOTES.MD")).toBe("md");
  });

  test("does not take a property every object has as a language", () => {
    expect(previewLanguage("a.constructor")).toBe("constructor");
    expect(previewLanguage("a.toString")).toBe("tostring");
  });
});
