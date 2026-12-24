# Hither candidate A — GPT-6.3 Astra Ultra

Independent disposable prototype for comparison. The provisional npm package name and private package flag are intentionally retained. This draft is not a release or a merge recommendation.

# Folio VFS

A small synchronous filesystem for text in a browser. Ship a record of defaults, edit individual files in memory or Web Storage, and subscribe to committed changes. No runtime dependencies. The ESM package `folio-vfs-local` is private and experimental. Its npm package name, licensing and release are undecided.

```ts
import { createVfs, webStorage } from "folio-vfs-local"

const defaults = { "/notes/first.txt": "starter" }
const fs = createVfs(defaults, webStorage(localStorage, "editor"))
const stop = fs.watch("/notes/", ({ kind, path, after }) => {
  console.log(kind, path, after)
})

fs.write("/notes/first.txt", "draft")
fs.list("/")                     // ["notes/"]
fs.list("/notes")                // ["first.txt"]
fs.rm("/notes/first.txt")
fs.read("/notes/first.txt")      // undefined
fs.reset("/notes/first.txt")
fs.read("/notes/first.txt")      // "starter"
stop()
```

Omit the second argument for private memory. Pass a `new Map<string, string | null>()` and retain it to reopen in memory. Treat an overlay as owned exclusively by one active writer.

## Try it locally

The delivery ZIP contains the `folio-vfs/` source directory, a Git bundle and a ready-to-install npm tarball. Either enter the source directory or run `git clone folio-vfs.bundle folio-history` and enter the clone. The bundle is optional.

Use Node 24, npm 11 and an installed Chromium. The browser scripts check `CHROMIUM`, then `/usr/bin/chromium` and `/usr/bin/google-chrome`, then Playwright's local browser installation. To use a different installation, run `export CHROMIUM=/absolute/path/to/chromium`. No browser binary is bundled.

```sh
npm ci
npm run check
npm run demo
```

Open [the loopback playground](http://127.0.0.1:4173) while the demo runs. Save a draft and reload. Try **Remove** and **Reset**. Run `write /editor/size.json 25` in the terminal to change the editor size, then try invalid JSON and reload. The editor uses a safe fallback and leaves the invalid text available for correction. Stop with Ctrl+C.

## Use from a separate project

From the **unpacked ZIP's outer directory**, with the supplied `.tgz` alongside `folio-vfs/`, run the following in a fresh directory.

```sh
cp -R folio-vfs/examples/consumer my-consumer
cd my-consumer
npm install --offline --ignore-scripts --no-audit --no-fund ../folio-vfs-local-0.0.0-experiment.tgz
npm start
```

To rebuild the tarball run `npm ci` and `npm pack` inside the source checkout. `prepack` compiles the ES2022 modules and declarations. Install that local file by path. The example uses only the package entry point.

## Contract at a glance

| Call | Behavior |
| --- | --- |
| `read("/a")` | Text or `undefined` for a missing or hidden file. Empty strings are valid. |
| `list("/dir")` | Fresh direct child names sorted by UTF-16 code unit. Directory names end in `/`. Defaults to root. Missing directories return `[]`. |
| `write("/a", text)` | Create or replace. A change back to the bundled text removes the edit. |
| `rm("/a")` | Hide a bundled file with a tombstone or delete a user file. |
| `reset("/a")` | Discard an override or tombstone. User-only files disappear. |
| `watch(target, fn)` | Exact file or recursive subtree with trailing slash. Returns unsubscribe. |

Paths are absolute and case-sensitive. Repeated slashes and `.` collapse. `..` resolves lexically and cannot escape root. File operations reject directory syntax, collisions and non-text payloads. Changes return `true` for a committed edit and `false` for a no-op. Storage failures propagate without changing the live tree or notifying listeners.

Each event carries frozen `kind`, `path`, `before` and `after` fields. File listeners run before enclosing directory listeners. Callbacks run in registration order within a path. Nested writes commit immediately and queue delivery behind the current event. Use the event's values if a later read could see a newer edit.

Read the [full contract](skills/vfs/references/contract.md) before relying on migration behavior, listener failures, tombstones or namespace conventions.

## Development

| Command | Result |
| --- | --- |
| `npm run build` | Strict TypeScript build with declarations in `dist/` |
| `npm test` | Build and run Node contract, failure and property tests |
| `npm run test:pack` | Pack, install offline in a temporary external project, type-check and run it |
| `npm run test:browser` | Build and drive the editor in headless Chromium, including real quota failure |
| `npm run check` | All three test suites |
| `npm run bench` | Node memory workload and raw samples |
| `npm run bench:browser` | Same workload with real Chromium localStorage |

The [implementation report](docs/report.md) includes tradeoffs, scope and measurements. The [repo-local agent skill](skills/vfs/SKILL.md) links to the API contract, usage examples and verification notes. Refer to it from another checkout by linking or copying the whole `skills/vfs` directory.
