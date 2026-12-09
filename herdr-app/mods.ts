// Builds the herdr-app mods from mods/<name>/ into the folder the app loads them from, and type-checks them.
//   bun mods.ts build   writes ../.config/herdr-app/mods/<name>/
//   bun mods.ts watch   rebuilds a mod's file each time it changes in mods/<name>/
//   bun mods.ts check   runs tsc on every mod that has a tsconfig.json, and on its tests with tsconfig.test.json
import tsBlankSpace from "ts-blank-space";
import { existsSync, watch } from "node:fs";
import { copyFile, lutimes, mkdir, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

const sourceDir = join(import.meta.dir, "mods");
const outDir = join(import.meta.dir, "..", ".config", "herdr-app", "mods");
const installedModsDir = join(Bun.env.HERDR_APP_HOME ?? join(Bun.env.HOME ?? "", ".config", "herdr-app"), "mods");

// The type-checker's files and the tests stay in the source, and the app writes its own files into the built mod.
const sourceOnly = new Set(["tsconfig.json", "tsconfig.test.json", "gpui-kit.d.ts"]);
const isTest = (name: string) => name.endsWith(".test.ts");
const appWritten = (name: string) => name.startsWith(".") || name.endsWith(".d.ts") || name === "jsconfig.json";
const isSource = (name: string) => name.endsWith(".ts") && !name.endsWith(".d.ts") && !isTest(name);
const isAsset = (name: string) => !name.startsWith(".") && !name.endsWith(".ts") && !sourceOnly.has(name);
const outName = (name: string) => (isSource(name) ? name.replace(/\.ts$/, ".js") : name);

async function mods(): Promise<string[]> {
  const entries = await readdir(sourceDir, { withFileTypes: true });
  return entries.filter((e) => e.isDirectory()).map((e) => e.name);
}

async function files(dir: string): Promise<string[]> {
  if (!existsSync(dir)) return [];
  const entries = await readdir(dir, { withFileTypes: true });
  return entries.filter((e) => e.isFile()).map((e) => e.name);
}

// Herdr does not watch the target of a mod's symlink, so the symlink itself is touched to reload
// the mod. Only a symlink that resolves to this checkout is touched, not one a worktree shares.
async function reload(mod: string) {
  const link = join(installedModsDir, mod);
  try {
    if ((await realpath(link)) !== (await realpath(join(outDir, mod)))) return;
  } catch {
    return;
  }
  const now = new Date();
  await lutimes(link, now, now);
}

// ts-blank-space replaces types with whitespace of the same length, so a line and column the app
// reports for the .js points at the same place in the .ts.
// Resolves whether the output was rewritten, or false when the .ts has syntax that cannot be erased.
async function buildFile(mod: string, name: string): Promise<"written" | "unchanged" | false> {
  const path = join(sourceDir, mod, name);
  let content: string | Buffer;
  if (isSource(name)) {
    const unsupported: string[] = [];
    content = tsBlankSpace(await readFile(path, "utf8"), (node) => {
      const { line, character } = node.getSourceFile().getLineAndCharacterOfPosition(node.getStart());
      unsupported.push(`${path}:${line + 1}:${character + 1}: syntax that cannot be erased: ${node.getText().split("\n")[0]}`);
    });
    if (unsupported.length > 0) {
      console.error(unsupported.join("\n"));
      return false;
    }
  } else {
    content = await readFile(path);
  }
  const out = join(outDir, mod, outName(name));
  // Herdr reloads a mod on every write, so an unchanged output is not rewritten.
  if (existsSync(out) && Buffer.compare(await readFile(out), Buffer.from(content)) === 0) return "unchanged";
  await writeFile(out, content);
  return "written";
}

async function buildMod(mod: string): Promise<boolean> {
  await mkdir(join(outDir, mod), { recursive: true });
  const names = (await files(join(sourceDir, mod))).filter((name) => isSource(name) || isAsset(name));
  const results = await Promise.all(names.map((name) => buildFile(mod, name)));
  // A file removed or renamed in the source would otherwise stay in the built mod.
  const built = new Set(names.map(outName));
  const stale = (await files(join(outDir, mod))).filter((name) => !built.has(name) && !appWritten(name));
  await Promise.all(stale.map((name) => rm(join(outDir, mod, name))));
  if (stale.length > 0 || results.includes("written")) await reload(mod);
  return results.every(Boolean);
}

async function buildAll(): Promise<boolean> {
  const results = await Promise.all((await mods()).map(buildMod));
  return results.every(Boolean);
}

// gpui-kit.d.ts is written by the app into the installed mod, so the type-checker takes a copy of
// it, which also brings a worktree the copy that the main checkout's build received.
async function ensureTypes(mod: string): Promise<boolean> {
  const types = join(sourceDir, mod, "gpui-kit.d.ts");
  const installed = [join(installedModsDir, mod, "gpui-kit.d.ts"), join(outDir, mod, "gpui-kit.d.ts")].find(existsSync);
  if (installed) {
    await copyFile(installed, types);
    return true;
  }
  if (existsSync(types)) return true;
  console.error(`${types} is missing. Herdr writes it into the mod when it loads the mod.`);
  return false;
}

async function check(): Promise<boolean> {
  const tsc = join(import.meta.dir, "node_modules", ".bin", "tsc");
  const checked = (await mods()).filter((mod) => existsSync(join(sourceDir, mod, "tsconfig.json")));
  const codes = await Promise.all(
    checked.map(async (mod) => {
      if (!(await ensureTypes(mod))) return [1];
      // The tests get Bun's types, which the mod's own tsconfig.json leaves out because the app has no Bun.
      const projects = ["tsconfig.json", "tsconfig.test.json"].map((name) => join(sourceDir, mod, name)).filter(existsSync);
      return Promise.all(
        projects.map(async (project) => {
          const proc = Bun.spawn([tsc, "-p", project, "--pretty", "false"], { stdout: "pipe", stderr: "pipe" });
          const output = (await new Response(proc.stdout).text()) + (await new Response(proc.stderr).text());
          const code = await proc.exited;
          if (output.trim()) console.log(output.trimEnd());
          return code;
        }),
      );
    }),
  );
  return codes.flat().every((code) => code === 0);
}

function watchSources() {
  watch(sourceDir, { recursive: true }, (_event, path) => {
    const [mod, name, ...rest] = (path ?? "").split("/");
    if (!mod || !name || rest.length > 0 || !(isSource(name) || isAsset(name))) return;
    const source = join(sourceDir, mod, name);
    const done = existsSync(source)
      ? buildFile(mod, name).then((result) => result === "written")
      : rm(join(outDir, mod, outName(name)), { force: true }).then(() => true);
    done.then(async (changed) => {
      if (!changed) return;
      await reload(mod);
      console.log(`built ${mod}/${outName(name)}`);
    });
  });
  console.log(`watching ${sourceDir}`);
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
