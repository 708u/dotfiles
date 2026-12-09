const LANG = new Map(Object.entries({ ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", toml: "yaml", jsonc: "json", svelte: "html", vue: "html" }));

// The extension of the file name, in lower case, names the language unless LANG maps it to another.
export function previewLanguage(path: string): string {
  const name = path.split("/").pop();
  const ext = name.includes(".") ? name.split(".").pop().toLowerCase() : "txt";
  return LANG.get(ext) ?? ext;
}
