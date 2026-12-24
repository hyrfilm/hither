# Hither candidate B — GPT-6.2 Astra Ultra

Independent disposable prototype for comparison. The provisional npm package name and private package flag are intentionally retained. This draft is not a release or a merge recommendation.

# Folio VFS

A small synchronous filesystem for browser applications that ship text defaults and let people edit them. A settings form, a text editor and a console can all use the same path. The app owns the meaning of the text.

`folio-vfs-spike` is a provisional, private ESM package for local evaluation. The source archive includes a local Git bundle. Publication, licensing and a permanent name remain owner decisions.

```ts
import { openVfs } from "folio-vfs-spike";

const fs = openVfs({
  files: { "/notes/hello.txt": "Welcome" },
  persist: { namespace: "notebook", storage: localStorage },
});
const stop = fs.watch("/notes", ({ path, after }) => console.log(path, after));
fs.write("/notes/hello.txt", "Edited");
fs.list("/notes");              // [{ name: "hello.txt", kind: "file" }]
fs.rm("/notes/hello.txt");      // hides the default
fs.read("/notes/hello.txt");    // undefined
fs.reset("/notes/hello.txt");   // reveals "Welcome"
stop();
```

Omit `persist` for ephemeral use. Supply the same `memoryStorage()` instance to two opens to exercise durable round trips without a browser. Use one editing handle per namespace. Storage errors throw before local state or watcher delivery changes.

## Reproduce

Use Node 22+ and npm. The measured versions are in the [evaluation report](docs/evaluation.md). From the extracted project directory, run:

```sh
npm ci
npm test
npm run test:install
npm run test:browser
npm run bench
npm run demo
```

`npm test` runs the declaration-producing TypeScript build and the Node contract, fault and property tests. `npm run test:install` packs the built package, installs it offline in a separate consumer with its own node_modules, checks the declarations, and runs editor and terminal calls through the package name. Run `npm pack` to produce an installable local tarball yourself. The package has zero runtime dependencies.

The browser test and benchmark use a fresh headless Chromium context. Set `CHROMIUM_PATH` to your browser executable or use system Chromium at `/usr/bin/chromium`. Without either, install the matching Playwright browser with `npx playwright-core install chromium`. On Linux the browser requires its normal system libraries.

Open **http://127.0.0.1:4173/** after `npm run demo`. Set `PORT` to choose another local port. Edit the welcome note, save and read it with `cat /notes/welcome.txt`. Run `put /settings/editor.json {"theme":"dark"}` and reload to see the persisted setting. A malformed settings draft remains editable. The current session keeps its last valid theme and a new session starts with the fallback.

## Repository guide

- [Contract](docs/contract.md) covers paths, directory behavior, errors, persistence, watcher order and limitations.
- [Evaluation](docs/evaluation.md) records architecture, test outcomes, benchmark method and cost.
- [Agent skill](skills/vfs/SKILL.md) links to integration and verification recipes. Point a consuming repository’s agent instructions to this file.
- [Independent consumer](examples/editor/session.js) imports the package by its public name. The browser resolves that import through a small import map.
- [Benchmark data](docs/benchmark.json) contains five raw samples for each backing area. Re-run the exact workload with `npm run --silent bench` or `npm run build && node scripts/bench.mjs`.

To restore the committed checkout from the outer release directory, run `git clone folio-vfs.bundle restored-folio`, then `cd restored-folio` and use the commands above. The sibling `folio-vfs/` directory already contains the same source tree.
