import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, copyFile, readdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const artifacts = resolve(root, '.artifacts'); await mkdir(artifacts, { recursive: true });
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const env = { ...process.env, npm_config_cache: resolve(artifacts, 'npm-cache') };
const command = (file, args, cwd) => execFileSync(file, args, { cwd, env, encoding: 'utf8', stdio: 'pipe' });
command(npm, ['pack', '--pack-destination', artifacts], root);
const tarball = (await readdir(artifacts)).find(name => name === 'text-vfs-probe-0.0.0-experiment.tgz');
if (!tarball) throw Error('npm pack did not produce expected tarball');
const consumer = await mkdtemp(resolve(artifacts, 'independent-consumer-'));
try {
  await writeFile(resolve(consumer, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
  command(npm, ['install', '--ignore-scripts', '--no-audit', '--no-fund', resolve(artifacts, tarball)], consumer);
  await copyFile(resolve(root, 'examples/consumer.ts'), resolve(consumer, 'consumer.ts'));
  await copyFile(resolve(root, 'examples/types.ts'), resolve(consumer, 'types.ts'));
  await writeFile(resolve(consumer, 'tsconfig.json'), JSON.stringify({ compilerOptions: { strict: true, target: 'ES2022', module: 'NodeNext', moduleResolution: 'NodeNext', outDir: 'output', lib: ['ES2022', 'DOM'] }, include: ['*.ts'] }));
  command(process.execPath, [resolve(root, 'node_modules/typescript/lib/tsc.js'), '-p', 'tsconfig.json'], consumer);
  await writeFile(resolve(consumer, 'smoke.mjs'), `import assert from 'node:assert/strict';
import { createVfs, memoryStore } from 'text-vfs-probe';
import { openWorkspace, connectSettings, connectEditor, runFileCommand } from './output/consumer.js';
const fs = openWorkspace(); const themes = []; const content = [];
const stop = connectSettings(fs, value => themes.push(value));
const editor = connectEditor(fs, '//notes/./welcome.txt', value => content.push(value));
editor.save('edited'); assert.equal(content.at(-1), 'edited');
assert.equal(runFileCommand(fs, 'cat', '/notes/welcome.txt'), 'edited');
fs.write('/settings/theme.json', '"dark"'); fs.write('/settings/theme.json', 'broken');
assert.deepEqual(themes, ['light', 'dark', 'light']);
editor.reset(); assert.equal(content.at(-1), 'Welcome to your workspace.');
stop(); editor.unsubscribe();
const store = memoryStore(); createVfs({ store }).write('/persist', 'yes');
assert.equal(createVfs({ store }).read('/persist'), 'yes');
console.log('Installed tarball: ESM import, declarations, editor/settings/terminal and reopen passed.');
`);
  console.log(command(process.execPath, ['smoke.mjs'], consumer).trim());
} finally { await rm(consumer, { recursive: true, force: true }); }
