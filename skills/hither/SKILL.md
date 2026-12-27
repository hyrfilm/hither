---
name: hither
description: Use Hither's synchronous text filesystem in a browser app or maintain its public API. Covers bundled files, overlays, Web Storage, routing, reset, watchers and tests.
---

# Work with Hither

Read the [README](../../README.md) for the contract. Import only from `"hither"`. The package exports `createVfs`, `webStorage`, `routed` and `asStorage` plus the types `Vfs`, `Overlay` and `Change`.

```ts
import { createVfs } from "hither"

const fs = createVfs({ files: { "/welcome": "Hello" } })
const stop = fs.watch("/welcome", ({ after }) => console.log(after))
fs.write("/welcome", "Hi")
fs.rm("/welcome")     // hide
fs.reset("/welcome")  // restore
stop()
```

## Choose the smallest integration

- Start in memory. To reopen, keep a `Map<string, string | null>` or use `webStorage(sessionStorage, "editor")` or `webStorage(localStorage, "editor")` as `overlay`. Give a namespace one active writer.
- Use `read(path) === undefined` to detect absence. Respect empty text. Use each listing's `entry.path` for the next operation.
- Read initial state before watching. A watch covers the path and descendants. Use `change.after` when nested writes are possible. Stop watching on teardown.
- Parse and validate in the consumer. Leave invalid edits recoverable. See [settings](../../examples/config.mjs) and [preferences](../../examples/preferences.mjs).
- Use `asStorage(fs)` for a store expecting string keys and `getItem`, `setItem` and `removeItem`. Each key must be an absolute path.
- Use `routed` for different storage lifetimes or a single-file resource. The [extension example](../../examples/extension.mjs) handles descendants, hidden files and cleared edits. An overlay must finish synchronously or throw before changing storage.

## Verify changes in the source checkout

Keep the public boundary in `src/index.ts`. Prefer tests that import `"hither"` as consumers do. Keep application policies, codecs, timing and async persistence outside the core.

Run `npm ci` then `npm run check` with Node 24 and Chromium. Set `CHROMIUM` to the executable if Playwright has no installed browser.

- Path and listing changes belong in `test/paths.test.mjs`, `test/files.test.mjs` and `test/list.test.mjs`.
- Use `test/overlay.test.mjs` and `test/webStorage.browser.test.mjs` for storage faults. Check the live handle, reopened state, notifications and retry.
- For reentry or order, run `test/watch.test.mjs`. The generated histories in `test/properties.test.mjs` compare public behavior with a flat model.
- Run `npm run test:pack` to check declarations and imports from a fresh consumer. Run `npm run examples` to try every example in Node.
