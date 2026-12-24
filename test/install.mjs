import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, copyFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const dir = await mkdtemp(join(tmpdir(), "folio-consumer-"));
const cache = join(dir, "cache");
function run(bin, args, cwd) {
  return execFileSync(bin, args, { cwd, encoding: "utf8", env: { ...process.env, npm_config_cache: cache } });
}
try {
  const [pack] = JSON.parse(run("npm", ["pack", "--json", "--ignore-scripts", "--pack-destination", dir], root));
  const paths = pack.files.map(f => f.path);
  for (const path of ["dist/index.d.ts", "dist/index.js", "skills/vfs/SKILL.md", "examples/editor/session.js", "docs/contract.md"]) {
    assert.ok(paths.includes(path), path);
  }
  const consumer = join(dir, "consumer");
  await mkdir(consumer);
  await writeFile(join(consumer, "package.json"), JSON.stringify({ private: true, type: "module" }));
  run("npm", ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", join(dir, pack.filename)], consumer);
  await copyFile(join(root, "examples/editor/session.js"), join(consumer, "session.js"));
  await writeFile(join(consumer, "consumer.mts"), `
import { openVfs, memoryStorage, type Change } from "folio-vfs-spike";
const fs = openVfs({ files: { "/test": "text" }, persist: { storage: memoryStorage(), namespace: "smoke" } });
const text: string | undefined = fs.read("/test");
const changed: boolean = fs.write("/test", "edit");
const unsubscribe: () => void = fs.watch("/", (change: Change) => change.after);
const kind: "file" | "directory" = fs.list()[0].kind;
// @ts-expect-error Only text is writable.
fs.write("/test", 42);
unsubscribe();
`);
  run(process.execPath, [join(root, "node_modules/typescript/bin/tsc"), "--noEmit", "--strict", "--target", "es2022",
    "--module", "nodenext", "--moduleResolution", "nodenext", "consumer.mts"], consumer);
  const smoke = `
import assert from "node:assert/strict";
import { memoryStorage } from "folio-vfs-spike";
import { openEditor, command, readTheme, settingsPath } from "./session.js";
const persist = { storage: memoryStorage(), namespace: "consumer" };
const fs = openEditor(persist);
command(fs, 'put /settings/editor.json {"theme":"dark"}');
assert.equal(readTheme(openEditor(persist).read(settingsPath)), "dark");
assert.equal(command(fs, "ls /"), "notes/\\nsettings/");
assert.equal(command(fs, "cat /notes/welcome.txt"), "A line starts here.");
`;
  run(process.execPath, ["--input-type=module", "-e", smoke], consumer);
  console.log("Packed " + pack.filename + " (" + pack.size + " bytes). Offline install, declarations and independent editor/console imports passed.");
} finally {
  await rm(dir, { recursive: true, force: true });
}
