# Reproduction and artifact layout

The source archive is a self-contained experiment. It contains source, tests,
lockfile, examples/playground, benchmark, docs, skill, retained evidence, a local
npm tarball and a Git bundle. It excludes dependencies, caches, browser profiles,
unrelated source and credentials. The npm tarball is a consumer distribution;
the source archive and Git bundle contain the complete test/build repository.

After unpacking, enter the project directory:

```sh
npm ci --cache .artifacts/npm-cache
# If Chromium is not already available:
npx playwright install chromium
npm run check
npm run bench
npm run demo
```

Browser tests auto-detect `/usr/bin/chromium`; override with `CHROMIUM_PATH`.
The benchmark runs once as warmup and five recorded samples per backend. Node
data goes to `.artifacts/benchmark-node.json`; browser data is part of
`.artifacts/browser-results.json`. Their copies in `docs/evidence/` record the
delivered run. Measurements include local scheduling/GC noise and are not
cross-machine rankings. No network is needed after dependencies/browser exist.

The demo is at `http://127.0.0.1:3000/`. It writes a dedicated localStorage key.
The browser runner starts its own ephemeral loopback server and isolated browser
context, so its quota tests never touch your normal browsing profile. The native
quota check deliberately fills that disposable origin and removes its filler.

Restore committed history from the bundle at the archive root:

```sh
git clone text-vfs-probe.bundle restored-text-vfs
cd restored-text-vfs
git log -1 --oneline
npm ci --cache .artifacts/npm-cache
npm run check
```

To try the packed module in another throwaway project:

```sh
mkdir consumer
cd consumer
npm init -y
npm install /absolute/path/to/text-vfs-probe-0.0.0-experiment.tgz
node --input-type=module -e "import {createVfs} from 'text-vfs-probe'; const fs=createVfs(); fs.write('/hello','world'); console.log(fs.read('/hello'));"
```

The private package flag prevents accidental npm publication. The original independent experiment had no configured remote. Publishing, licensing, naming, and
integration are separate owner decisions. Do not copy application recipes or
schemas into the library when evaluating it.
