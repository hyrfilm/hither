# Hither candidate C — GPT-6 Astra Ultra

Independent disposable prototype for comparison. The provisional npm package name and private package flag are intentionally retained. This draft is not a release or a merge recommendation.

# text-vfs-probe

A small browser-native, synchronous text filesystem: immutable bundled defaults,
editable overlay, deterministic directories, durable reset and path watches.
This is a **provisional experiment**, not a published package or an
adoption recommendation. Naming and licensing remain owner decisions.

```ts
import { createVfs, webStorageStore } from 'text-vfs-probe';

const fs = createVfs({
  files: { '/notes/welcome.txt': 'Welcome', '/settings/theme.json': '"light"' },
  store: webStorageStore(localStorage, 'my-editor'),
});

const stop = fs.watch('/notes', event => console.log(event.changes), { recursive: true });
fs.write('/notes/draft.txt', 'Hello');
fs.list('/notes'); // [{ path, name, kind }, ...], sorted immediate children
fs.read('/notes/draft.txt'); // 'Hello'; missing is undefined
fs.rm('/notes/welcome.txt'); // tombstone hides the bundled file
fs.reset('/notes'); // remove this subtree's overrides/tombstones; reveal defaults
stop();
```

Omit `store` for fresh memory, or retain `memoryStore()` to reopen its state.
The module never touches browser globals at import. JSON parsing and setting
validation belong to consumers. There are no runtime dependencies.

## Reproduce

Use Node 22+ and npm. The recorded environment used Node 24.22.1 and npm 11.9.0.

```sh
npm ci --cache .artifacts/npm-cache
npm run check
npm run bench
npm run demo
```

`check` runs build, 20 Node tests (including 1,300 seeded property cases), consumer
type checks, headless browser checks, and npm pack/install/import checks. Browser
tests use `CHROMIUM_PATH`, `/usr/bin/chromium` if present, or Playwright's installed
Chromium. If none is installed, first run:

```sh
npx playwright install chromium
# Or use an existing compatible installation:
CHROMIUM_PATH=/path/to/chromium npm run test:browser
```

The demo serves `http://127.0.0.1:3000/` with an editor, validated theme setting,
file console and event log. `PORT` and `HOST` are optional environment settings.
It uses only its `text-vfs-probe:playground-v1` localStorage key. The test runner
uses a separate, disposable browser context. Benchmark output and local npm
tarballs go in `.artifacts/`; retained measurements are in `docs/evidence/`.

For focused runs: `npm test`, `npm run test:types`, `npm run test:browser`, and
`npm run test:consumer`. `npm pack --cache .artifacts/npm-cache` builds a local
ESM tarball with declarations, documentation, examples and the skill. The
independent-consumer check installs that tarball and executes the typed
[editor/settings/file-command example](examples/consumer.ts).

## Contract and design

- [Complete behavior contract](docs/contract.md): paths, errors, persistence,
  reset, watch matching, reentry and no-ops.
- [Implementation report](docs/report.md): architecture, decisions, test
  evidence, measurements and limitations.
- [Agent skill](skills/vfs/SKILL.md): concise integration/change workflow with
  progressive references.
- [Reproduction and archive guide](docs/reproduce.md).

Every mutation builds and validates a candidate overlay, writes one snapshot,
then publishes live state and an immutable event. Native Web Storage failures
leave live and reopened views unchanged. Custom stores must uphold synchronous,
atomic-on-failure save semantics. One active writer per namespace is supported;
the stale-snapshot check is diagnostic, not cross-tab locking.

The design favors inspectable code over large-store throughput. It rewrites the
full overlay on every change. It has no mounts, binary files, schemas, device or
event endpoints, async storage, routing, actors, undo, or cross-tab synchronization.
It contains no application-specific paths or semantics in the library itself.
