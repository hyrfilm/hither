# hither

Hither is a small, synchronous filesystem for text in a browser. Give it the files your app ships. People can edit those files, hide them, add their own, and restore the originals. The same six calls work in memory, per tab, or across visits.

```ts
import { createVfs } from "hither"

const fs = createVfs({ files: { "/notes/welcome.txt": "Hello" } })

fs.read("/notes/welcome.txt")             // "Hello"
fs.write("/notes/welcome.txt", "Hi")      // true
fs.list("/notes")                         // [{ name: "welcome.txt", kind: "file", path: "/notes/welcome.txt" }]
fs.rm("/notes/welcome.txt")               // true
fs.read("/notes/welcome.txt")             // undefined
fs.reset("/notes/welcome.txt")            // true
fs.read("/notes/welcome.txt")             // "Hello"
```

## Install

Hither ships ES modules and TypeScript declarations with no runtime dependencies. Until a registry release, install it from GitHub with npm scripts enabled so the package can build.

```sh
npm install git+https://github.com/hyrfilm/hither.git
```

Import from `"hither"`. The [public entry point](src/index.ts) exports `createVfs`, `webStorage`, `routed` and `asStorage`. TypeScript consumers can also import the types `Vfs`, `Change` and `Overlay`.

## Keep edits between visits

`files` maps absolute paths to their original text. Hither reads it once at open. The **overlay** stores only edits, including a marker for a hidden original. Omit both options to start empty in memory.

```ts
import { createVfs, webStorage } from "hither"

const fs = createVfs({
  files: { "/settings/theme": "light" },
  overlay: webStorage(localStorage, "my-editor"),
})

const stop = fs.watch("/settings", ({ path, after }) => console.log(path, after))
fs.write("/settings/theme", "dark") // saved for the next visit
stop()
```

| Lifetime | What to pass as `overlay` |
| --- | --- |
| This handle | Omit the option |
| Until you discard a shared in-memory collection | A `new Map<string, string \| null>()` that you keep and pass again |
| This tab, including reloads | `webStorage(sessionStorage, "my-editor")` |
| Across visits on this origin | `webStorage(localStorage, "my-editor")` |

Use one writer per overlay or storage namespace. Each handle reads a snapshot on open. Edits through another handle or tab do not refresh it or fire its watchers. Concurrent writers can lose changes or create conflicting paths.

## Read and edit

| Call | Result |
| --- | --- |
| `read(path)` | The file's text, including `""` for an empty file, or `undefined` for a missing or hidden file. |
| `list(path = "/")` | Direct visible children in name order. Each has `name`, `kind` (`"file"` or `"directory"`) and absolute `path`. Empty or missing directories return `[]`. |
| `write(path, text)` | Create or replace a file. Writing the original text back removes the override. |
| `rm(path)` | Hide a bundled file, even if edited, or delete a user-created file. |
| `reset(path)` | Discard edits at or below the path. Bundled files return and user-created files disappear. `reset("/")` covers the whole tree. |
| `watch(path, listener)` | Follow changes at this path and below it. Returns a function that stops this subscription. |

`write`, `rm` and `reset` return `true` when they change the overlay. Writing identical visible text, removing a missing file or resetting an untouched path returns `false` and skips storage and notifications.

### Paths

- Start at `/`. Paths are case-sensitive. Repeated slashes and `.` collapse. `..` moves up one segment and cannot escape root. Hither resolves `/a//b/./c/..` to `/a/b` before looking in the tree.
- `read`, `write` and `rm` require a file path. Root and paths ending in `/`, `/.` or `/..` have directory syntax. `list`, `watch` and `reset` accept either spelling of a directory.
- A directory is listed while it contains a visible file somewhere below it. Hiding a bundled file reserves its place and its ancestors so a later reset can restore it.
- Names preserve whitespace and Unicode. Sorting uses JavaScript string order. For a user-supplied name containing `/`, encode the name as one segment with `encodeURIComponent` and reject empty names, `.` and `..`.

### Watch changes

Read once to get the initial value. A watcher receives a frozen `{ kind, path, before, after }` only when visible text changes. `kind` is `"write"`, `"rm"` or `"reset"`. `path` is the canonical file path. `before` and `after` use `undefined` for absence.

Watchers run synchronously after storage succeeds, starting at the file and moving up to root, in registration order at each path. A watcher on `/notes` also sees `/notes/draft` and skips `/notes-old`. A listener can write again. That write is readable immediately and its notification waits until the current one finishes. Use `after` for the value at the time of the event.

A new listener only receives future changes. Stopping a subscription also cancels calls already queued for it. Catch errors in your listeners. A thrown error surfaces in a microtask after the other listeners run and the edit remains committed.

## Compose storage

Use `routed(routes, rest)` when files need different lifetimes. The most specific matching path wins, including the path itself and its descendants. The fallback handles everything else.

**Pre-release change.** Earlier versions sent paths covered only by a `/` route to `rest`. The root route now owns those paths. To keep earlier edits, copy the records you need from `rest` to the root overlay before opening.

```ts
import { asStorage, createVfs, routed, webStorage } from "hither"

const fs = createVfs({
  overlay: routed(
    { "/draft": webStorage(sessionStorage, "editor") },
    webStorage(localStorage, "editor"),
  ),
})

const storage = asStorage(fs)
storage.setItem("/draft", "working copy")   // this tab
storage.setItem("/draft-copy", "saved")     // across visits
storage.getItem("/missing")                 // null
storage.removeItem("/draft")
```

`asStorage(fs)` supplies just `getItem`, `setItem` and `removeItem` for libraries that persist a string under a key. Use an absolute file path as that key.

To use another synchronous store, pass an object with three functions. A Map already fits.

```ts
import type { Overlay } from "hither"

const edits = new Map<string, string | null>()
const overlay: Overlay = {
  entries: () => edits.entries(),
  set: (path, text) => edits.set(path, text),
  delete: path => edits.delete(path),
}
```

`entries()` supplies one record per canonical absolute file path on open. A string replaces the file and `null` hides a bundled file. `delete(path)` removes the edit, including any removal marker. Finish each operation synchronously or throw before changing the record. Returning a promise cannot defer a commit.

Overlay methods must never call `write`, `rm` or `reset` on the same filesystem while reading or storing edits. Use `watch` for follow-up writes after a change commits.

The [extension example](examples/extension.mjs) gives a single file its own read/write functions and validates input before saving. File formats, validation and caching stay in the consumer. Hither stores strings exactly as supplied.

## Failures and updates

A failed storage operation leaves that file unchanged and emits no event. Errors such as a browser's `QuotaExceededError` pass through unchanged. A directory reset selects edited paths once, then resets each in path order. It uses the current edit at each turn, skipping files that disappeared. A failure stops the reset and earlier changes stand.

Hither's own errors have a `code` you can check without matching message text.

| Code | Meaning |
| --- | --- |
| `EINVAL` | Invalid input, such as a relative path, backslash, ASCII control character, non-string content or missing namespace. |
| `EISDIR` | A file operation targets a directory. |
| `ENOTDIR` | A file blocks the path, or `list` targets a visible file. |
| `EEXIST` | Two bundled keys or two routes normalize to the same path. |
| `ECORRUPT` | A stored record has an invalid tag, key or value. |

Web Storage holds one key per edited file, such as `hither/v1:"editor":/draft`. A record is `=` followed by text, or `-` for a removal. Keep this namespace exclusive to Hither.

After an app update, saved edits still override new defaults. Reset clears an edit even if the new default matches it. Removal markers for files no longer bundled are ignored and left in storage. `routed` checks each stored key before choosing its owner. Valid records left behind by a route change stay in storage and are ignored. If a saved file now conflicts with a directory, open fails. Back up and migrate conflicting records before reopening.

## Examples and development

Start with [settings and validation](examples/config.mjs), [editable bundled content](examples/bundled.mjs), [preferences](examples/preferences.mjs) or [saving a whole document](examples/store.mjs). The document example times serialization and actual writes separately on your machine.

Use Node 24 and npm. For browser tests set `CHROMIUM` to your installed Chromium executable, or use Playwright's installed Chromium.

```sh
npm ci
npm run check
```

| Command | What it verifies |
| --- | --- |
| `npm run build` | TypeScript and declaration output |
| `npm test` | Vitest in Node, including generated file histories |
| `npm run test:browser` | Vitest Browser in Chromium with real localStorage, sessionStorage and the examples |
| `npm run examples` | All examples in Node |
| `npm run test:pack` | A separate TypeScript project installing and running the npm tarball |
| `npm run check` | All of the above |

For coding agents, the [Hither skill](skills/hither/SKILL.md) points to the public contract, examples and the relevant tests.
