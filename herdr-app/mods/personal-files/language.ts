const LANG: Record<string, string> = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", toml: "yaml", jsonc: "json", svelte: "html", vue: "html" };

export function previewLanguage(path: string): string {
  const ext = path.includes(".") ? path.split(".").pop() : "txt";
  return LANG[ext] ?? ext;
}
