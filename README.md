# Hither

Hither is a synchronous text filesystem for browser apps. Ship files with your app, let users edit or hide them, and restore the originals with `reset`.

```ts
import { createVfs } from "hither"

const path = "/notes/welcome.txt"
const fs = createVfs({ files: { [path]: "Hello" } })

fs.read(path)         // "Hello"
fs.write(path, "Hi")  // true
fs.read(path)         // "Hi"
fs.rm(path)           // true
fs.read(path)         // undefined
fs.reset(path)        // true
fs.read(path)         // "Hello"
```

![A Node session reads Hello, writes Hi, hides the file and resets it to Hello.](examples/files.gif)

## Install

```sh
npm install git+https://github.com/hyrfilm/hither.git
```

The Git install runs `prepare`, so enable npm scripts. Hither ships ES modules and TypeScript declarations with no runtime dependencies. Import `createVfs`, `webStorage`, `routed` and `asStorage` from `"hither"`. The same entry point exports the types `Vfs`, `Overlay` and `Change`.

## Files and directories

`createVfs()` starts empty in memory. Pass `{ files, overlay }` to supply bundled text and saved edits. Hither reads both once when you open it. `files` maps paths to strings. The [overlay](#overlays) holds only edits, including removal markers for hidden files.

A path starts at `/`, the root directory. In `/notes/welcome.txt`, `notes` is a directory and `welcome.txt` is a file. Writing a file creates its parent directories. `fs.list("/notes")` returns its immediate children.

| `Vfs` method | Result |
| --- | --- |
| `read(path)` | File text, including `""` for an empty file. Missing and hidden files return `undefined`. |
| `list(path = "/")` | Visible direct children in name order as `{ name, kind, path }`. The kind is `"file"` or `"directory"` and the path is absolute. Empty or missing directories return `[]`. |
| `write(path, text)` | Create or replace a file. Changing the text back to the bundled value removes the edit. |
| `rm(path)` | Hide a bundled file, even if edited, or delete a user-created file. |
| `reset(path)` | Drop edits at and below the path. Bundled files reappear and user-created files disappear. `reset("/")` covers the whole tree. |
| `watch(path, listener)` | Subscribe to visible changes at and below the path. Returns an unsubscribe function. |

`write`, `rm` and `reset` return `true` when the overlay changes. Writing identical visible text, removing a missing file or resetting an untouched path returns `false` and skips storage and notifications.

### Paths

- Paths are case-sensitive. Repeated slashes collapse. `.` means the current directory and `..` means its parent. You cannot move above root. Hither resolves `/a//b/./c/..` to `/a/b` before looking in the tree.
- `read`, `write` and `rm` require file paths. Root and paths ending in `/`, `/.` or `/..` have directory syntax. `list`, `watch` and `reset` accept directories with or without a trailing slash.
- A directory appears in listings while it has visible descendants. A hidden bundled file reserves its path and ancestors so reset can restore it.
- Names preserve whitespace and Unicode. Sorting uses JavaScript string order. To store a user-supplied name containing `/` as one segment, use `encodeURIComponent` and reject empty names, `.` and `..`.

## Overlays

| Lifetime | `overlay` |
| --- | --- |
| One handle | Omit the option |
| Across opens in memory | Reuse a `Map<string, string \| null>` |
| This tab, including reloads | `webStorage(sessionStorage, "editor")` |
| Across visits on this origin | `webStorage(localStorage, "editor")` |

Use one writer per overlay or Web Storage namespace. An open handle never refreshes from another handle or tab. Concurrent writes can lose edits or create path conflicts.

### Routing and store integration

`routed(routes, rest)` chooses where to store an edit. A route for `/draft` covers `/draft` and `/draft/notes` but skips `/draft-copy`. The longest matching path wins. The selected overlay receives the full absolute path. Unmatched paths go to `rest`.

```ts
import { asStorage, createVfs, routed, webStorage } from "hither"

const fs = createVfs({
  overlay: routed(
    { "/draft": webStorage(sessionStorage, "editor") },
    webStorage(localStorage, "editor"),
  ),
})

const storage = asStorage(fs)
storage.setItem("/draft", "working copy") // this tab
storage.setItem("/draft-copy", "saved")  // across visits
storage.getItem("/missing")              // null
storage.removeItem("/draft")
```

`asStorage(fs)` needs only `read`, `write` and `rm`. It exposes `getItem`, `setItem` and `removeItem` for a store that persists strings. Keys must be absolute file paths.

**Pre-release change.** Earlier versions sent paths covered only by a `/` route to `rest`. The root route now owns those paths. Copy any earlier edits you need from `rest` to that overlay before opening.

### Custom storage

A `Map` already satisfies `Overlay`. For another synchronous store, implement these three methods.

| Method | Contract |
| --- | --- |
| `entries()` | Yield one `[path, value]` pair per edit on open. Keys must be canonical absolute file paths. |
| `set(path, value)` | Store a string to override a file or `null` to hide a bundled file. |
| `delete(path)` | Remove the edit or removal marker. |

Finish each operation synchronously or throw before changing the record. Hither commits as soon as the method returns. Keep overlay methods free of calls that mutate the same filesystem. Use `watch` for follow-up writes.

The [extension example](examples/extension.mjs) routes a file to an existing resource, rejects descendants and checks input before saving. File formats, validation and caching belong to the caller.

## Watches

```ts
import { createVfs } from "hither"

const fs = createVfs({ files: { "/settings/theme": "light" } })
const stop = fs.watch("/settings", ({ path, after }) => console.log(path, after))
fs.write("/settings/theme", "dark") // logs /settings/theme dark
stop()
```

Read the initial value separately. Each visible change produces a frozen `Change` with `{ kind, path, before, after }`. The kind is `"write"`, `"rm"` or `"reset"`. The path is the canonical file path. Absent values are `undefined`.

Listeners run synchronously after storage succeeds, from the file up to root and in registration order at each path. A watch on `/notes` covers `/notes/draft` and skips `/notes-old`. Nested writes take effect immediately. Their events queue behind the current event, so use `after` for the value at the time of the change.

New subscriptions receive future events only. Unsubscribing cancels queued calls for that subscription. A listener exception surfaces in a microtask after the remaining listeners run. The edit stays committed.

## Failures and updates

Storage errors such as `QuotaExceededError` propagate unchanged. A failed operation leaves that file unchanged and emits no event. A directory reset selects edited paths once and visits them in path order, using each current edit and skipping files that disappeared. A failure stops the reset. Earlier commits stand.

Hither errors carry a `code`.

| Code | Meaning |
| --- | --- |
| `EINVAL` | Invalid input, such as a relative path, backslash, ASCII control character, non-string content or missing namespace. |
| `EISDIR` | A file operation targets a directory. |
| `ENOTDIR` | A file blocks the path, or `list` targets a visible file. |
| `EEXIST` | Two bundled keys or two routes normalize to the same path. |
| `ECORRUPT` | A stored record has an invalid tag, key or value. |

Web Storage uses one key per edit, such as `hither/v1:"editor":/draft`. A record is `=` followed by text, or `-` for removal. Reserve the namespace for Hither.

- Saved edits override updated defaults. If a new default equals an existing edit, `reset` clears the edit and returns `true` without emitting a change.
- Removal markers for files no longer bundled stay in storage and are ignored. A saved file that now conflicts with a directory prevents opening. Back up and migrate conflicting records before reopening.
- `routed` checks keys before selecting their owner. Valid records left in a previous owner's storage after a route change are ignored.

## Examples and development

See [settings validation](examples/config.mjs), [editable bundled files](examples/bundled.mjs), [preferences across opens](examples/preferences.mjs) and [whole-document persistence](examples/store.mjs). The last example times serialization and storage separately.

In a source checkout, `src/index.ts` defines the public exports. Use Node 24 and npm. Set `CHROMIUM` to an installed executable or run `npx playwright install chromium` after `npm ci`.

```sh
npm ci
npm run check
```

`npm run check` builds the package, runs Vitest in Node and Chromium, executes the examples and tests a packed install in a separate TypeScript project. For individual checks use `npm run build`, `npm test`, `npm run test:browser`, `npm run examples` or `npm run test:pack`.

`npm run coverage` runs the Node and Chromium suites together. Open `coverage/lcov-report/index.html` locally. CI sends `coverage/lcov.info` to Codecov only for public repositories. Protected branches may require a [`CODECOV_TOKEN` secret](https://docs.codecov.com/docs/codecov-tokens). The upload is nonblocking, so check its step separately from the tests.

[Hither agent skill](skills/hither/SKILL.md)
