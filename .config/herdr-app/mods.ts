// Builds the .js files herdr-app loads from each mod's .ts sources, and type-checks the mods.
//   bun mods.ts build   writes mods/*/*.js
//   bun mods.ts watch   rebuilds a .js each time its .ts changes
//   bun mods.ts check   runs tsc on every mod that has a tsconfig.json
import tsBlankSpace from "ts-blank-space";
import { existsSync, watch } from "node:fs";
import { copyFile, lutimes, readdir, readFile, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

const modsDir = join(import.meta.dir, "mods");
const installedModsDir = join(Bun.env.HERDR_APP_HOME ?? join(Bun.env.HOME ?? "", ".config", "herdr-app"), "mods");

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

// Herdr does not watch the target of a mod's symlink, so the symlink itself is touched to reload
// the mod. Only a symlink that resolves to this checkout is touched, not one a worktree shares.
async function reload(dir: string) {
  const link = join(installedModsDir, basename(dir));
  try {
    if ((await realpath(link)) !== (await realpath(dir))) return;
  } catch {
    return;
  }
  const now = new Date();
  await lutimes(link, now, now);
}

// ts-blank-space replaces types with whitespace of the same length, so a line and column the app
// reports for the .js points at the same place in the .ts.
// Resolves whether the .js was rewritten, or false when the .ts has syntax that cannot be erased.
async function build(path: string): Promise<"written" | "unchanged" | false> {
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
  if (existsSync(out) && (await readFile(out, "utf8")) === js) return "unchanged";
  await writeFile(out, js);
  return "written";
}

async function buildAll(): Promise<boolean> {
  const paths = await sources();
  const results = await Promise.all(paths.map(build));
  const rewritten = new Set(paths.filter((_, i) => results[i] === "written").map((path) => dirname(path)));
  await Promise.all([...rewritten].map(reload));
  return results.every(Boolean);
}

// gpui-kit.d.ts is written by the app into the installed mod and is not committed, so a worktree
// takes it from the installed copy of the same mod.
async function ensureTypes(dir: string): Promise<boolean> {
  const types = join(dir, "gpui-kit.d.ts");
  if (existsSync(types)) return true;
  const installed = join(installedModsDir, basename(dir), "gpui-kit.d.ts");
  if (!existsSync(installed)) {
    console.error(`${types} is missing. Herdr writes it when it loads the mod.`);
    return false;
  }
  await copyFile(installed, types);
  return true;
}

async function check(): Promise<boolean> {
  const tsc = join(import.meta.dir, "node_modules", ".bin", "tsc");
  const dirs = (await modDirs()).filter((dir) => existsSync(join(dir, "tsconfig.json")));
  const codes = await Promise.all(
    dirs.map(async (dir) => {
      if (!(await ensureTypes(dir))) return 1;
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
    build(path).then(async (result) => {
      if (result !== "written") return;
      await reload(dirname(path));
      console.log(`built ${name.replace(/\.ts$/, ".js")}`);
    });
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
