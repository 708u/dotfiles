// Builds the .js files herdr-app loads from each mod's .ts sources, and type-checks the mods.
//   bun mods.ts build   writes mods/*/*.js
//   bun mods.ts watch   rebuilds a .js each time its .ts changes
//   bun mods.ts check   runs tsc on every mod that has a tsconfig.json
import tsBlankSpace from "ts-blank-space";
import { existsSync, watch } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const modsDir = join(import.meta.dir, "mods");

const isSource = (name: string) => name.endsWith(".ts") && !name.endsWith(".d.ts");

async function modDirs(): Promise<string[]> {
  const entries = await readdir(modsDir, { withFileTypes: true });
  return entries.filter((e) => e.isDirectory()).map((e) => join(modsDir, e.name));
}

async function sources(): Promise<string[]> {
  const lists = await Promise.all(
    (await modDirs()).map(async (dir) => (await readdir(dir)).filter(isSource).map((name) => join(dir, name))),
  );
  return lists.flat();
}

// ts-blank-space replaces types with whitespace of the same length, so a line and column the app
// reports for the .js points at the same place in the .ts.
async function build(path: string): Promise<boolean> {
  const source = await readFile(path, "utf8");
  const unsupported: string[] = [];
  const js = tsBlankSpace(source, (node) => {
    const { line, character } = node.getSourceFile().getLineAndCharacterOfPosition(node.getStart());
    unsupported.push(`${path}:${line + 1}:${character + 1}: syntax that cannot be erased: ${node.getText().split("\n")[0]}`);
  });
  if (unsupported.length > 0) {
    console.error(unsupported.join("\n"));
    return false;
  }
  const out = path.replace(/\.ts$/, ".js");
  // Herdr reloads a mod on every write, so an unchanged output is not rewritten.
  if (existsSync(out) && (await readFile(out, "utf8")) === js) return true;
  await writeFile(out, js);
  return true;
}

async function buildAll(): Promise<boolean> {
  const results = await Promise.all((await sources()).map(build));
  return results.every(Boolean);
}

async function check(): Promise<boolean> {
  const tsc = join(import.meta.dir, "node_modules", ".bin", "tsc");
  const dirs = (await modDirs()).filter((dir) => existsSync(join(dir, "tsconfig.json")));
  const codes = await Promise.all(
    dirs.map(async (dir) => {
      const proc = Bun.spawn([tsc, "-p", dir, "--pretty", "false"], { stdout: "pipe", stderr: "pipe" });
      const output = (await new Response(proc.stdout).text()) + (await new Response(proc.stderr).text());
      const code = await proc.exited;
      if (output.trim()) console.log(output.trimEnd());
      return code;
    }),
  );
  return codes.every((code) => code === 0);
}

function watchSources() {
  watch(modsDir, { recursive: true }, (_event, name) => {
    if (!name || !isSource(name)) return;
    const path = join(modsDir, name);
    if (!existsSync(path)) return;
    build(path).then((ok) => ok && console.log(`built ${name.replace(/\.ts$/, ".js")}`));
  });
  console.log(`watching ${modsDir}`);
}

const command = Bun.argv[2];
if (command === "build") {
  if (!(await buildAll())) process.exit(1);
} else if (command === "watch") {
  await buildAll();
  watchSources();
} else if (command === "check") {
  if (!(await check())) process.exit(1);
} else {
  console.error("usage: bun mods.ts build|watch|check");
  process.exit(2);
}
