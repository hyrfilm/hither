# hither

A small synchronous filesystem for text, for apps that run in the browser. The app ships a set of files; the user's edits sit in a layer on top and are kept in memory, `sessionStorage` or `localStorage`.

Saving a document, changing a setting, editing a bundled recipe and keeping a preference are then the same few calls: `read`, `write`, `list`, `rm`, `reset` and `watch`.

```ts
import { createVfs, webStorage } from "hither"

const fs = createVfs({
  files: { "/settings/theme.json": '"light"' },    // ships with the app
  overlay: webStorage(localStorage, "my-app"),     // where the user's edits are kept
})

const stop = fs.watch("/settings", change => console.log(change.path, change.after))

fs.read("/settings/theme.json")             // '"light"'
fs.write("/settings/theme.json", '"dark"')  // kept in localStorage; the watcher is called
fs.list("/settings")                        // [{ name: "theme.json", kind: "file", path: "/settings/theme.json" }]
fs.reset("/settings/theme.json")            // back to '"light"'
stop()
```

No runtime dependencies. ES modules with TypeScript declarations.

## Installing

hither is not published yet. Install it from GitHub:

```sh
npm install github:hyrfilm/hither
```

npm builds it as it installs, so the install needs scripts enabled (no `--ignore-scripts`).

## What it is for

Each of these is a short example you can run with `node examples/<name>.mjs`, or all at once with `npm run examples`.

| Use | Example |
| --- | --- |
| Keep an app's whole document, saved on every change | [`examples/store.mjs`](examples/store.mjs) |
| Settings as a file: a bundled default, edited by the user, re-read by a watcher | [`examples/config.mjs`](examples/config.mjs) |
| Content that ships with the app, with the user's own files beside it | [`examples/bundled.mjs`](examples/bundled.mjs) |
| The user's preferences | [`examples/preferences.mjs`](examples/preferences.mjs) |
| Extending it: another place to store, logging, refusing a write | [`examples/extension.mjs`](examples/extension.mjs) |

## The two layers

`files` is what the app ships: a record from path to text, read once when the filesystem opens. The **overlay** holds only what the user changed.

| The user… | The overlay holds | `read` returns |
| --- | --- | --- |
| changes nothing | nothing | the bundled text |
| writes a bundled file | the new text | the new text |
| writes a new file | its text | its text |
| removes a bundled file | a marker that hides it | `undefined` |
| removes their own file | nothing | `undefined` |
| writes the bundled text back | nothing | the bundled text |
| resets a file or directory | nothing, there | the bundled text |

Because only differences are kept, an app update reaches every file the user left alone, and a file reads as "changed by the user" exactly when its text differs from what was bundled.

## The calls

| Call | Does | Returns |
| --- | --- | --- |
| `read(path)` | Reads a file. | Its text, or `undefined` when there is no such file. |
| `list(path = "/")` | Lists a directory. | `{ name, kind, path }[]`, `kind` being `"file"` or `"directory"` and `path` the entry's full path, sorted by name. `[]` when nothing is there. |
| `write(path, text)` | Creates or replaces a file, creating directories as needed. | `false` when the file already had that text. |
| `rm(path)` | Removes the user's file, or hides a bundled one. | `false` when there was no such file. |
| `reset(path)` | Drops the user's edits to a file, or to every file in a directory. `reset("/")` drops them all. | `false` when there were none. |
| `watch(path, listener)` | Calls `listener` after each change to the file at `path` or to anything below it. | A function that stops it. |

Things worth knowing:

- **Paths** are absolute and case-sensitive. `/a//b/./c/..` is `/a/b`. A path cannot climb above `/`, and a file's path cannot end in a slash.
- **A name the user typed** can hold a slash. To keep it one file in one directory, encode it: `` `/songs/${encodeURIComponent(name)}` ``, and `decodeURIComponent(entry.name)` when listing. A name of `.` or `..` is then refused with `EINVAL`.
- **Directories** are not made or removed. One exists while a file is somewhere inside it.
- **A bundled file keeps its place** while removed: nothing can be written below its path, so `reset` can always bring it back.
- **A no-op is free.** Writing the text a file already has, removing a missing file and resetting an untouched one store nothing and call no listener.
- **A listener gets** a frozen `{ kind, path, before, after }`, where `kind` is `"write"`, `"rm"` or `"reset"`, and `before` and `after` are the text on each side (`undefined` for "no file"). A directory reset is one change per file, in path order.
- **Listeners run** after the change is stored: the file's own first, then each directory above it up to `/`. A listener that writes is fine; its change is stored at once and announced after the current one. Once the stop function returns, the listener is not called again.
- **A listener that throws** does not undo the write or stop the other listeners. Its error is thrown again from a microtask, so it surfaces as an uncaught error.

## Errors

Errors that hither raises carry a `code`:

| `code` | When |
| --- | --- |
| `EINVAL` | A malformed path, a file path ending in a slash, text that is not a string, a listener that is not a function. |
| `EISDIR` | A file call on a directory. |
| `ENOTDIR` | A path that runs through a file, or `list` on a file. |
| `EEXIST` | Two bundled paths that name the same file. |
| `ECORRUPT` | A stored record that hither did not write. The message names its key. |

Errors from the storage underneath pass through untouched. The one worth handling is a full storage area, which the browser reports as a `DOMException` named `QuotaExceededError`. When storing fails, nothing has changed: the file reads as before and no listener is called, so the same call can be made again.

## Where edits are kept

The overlay is the one extension point:

```ts
type Overlay = {
  entries(): Iterable<readonly [path: string, text: string | null]>   // null hides a bundled file
  set(path: string, text: string | null): void
  delete(path: string): void
}
```

- Leave `overlay` out and edits last as long as the handle.
- Pass a `Map<string, string | null>` and keep hold of it to open the same edits again.
- `webStorage(storage, namespace)` keeps them in `localStorage` or `sessionStorage`, one record per file under the key `hither/v1:"<namespace>":<path>`. A write stores that one file, however much else is kept.
- `routed(routes, rest)` keeps them in more than one place. Each route is a path and an overlay: the file at that path, and everything below it, is kept there, and every other file in `rest`. Adding a route later does not bring along what was saved for that path before: the old record is left unread, so copy it over once if it should be kept.

```ts
// The working document lasts as long as the tab; everything else is kept for good.
overlay: routed({ "/app/document.json": webStorage(sessionStorage, "my-app") }, webStorage(localStorage, "my-app"))
```

Anything else is a wrapper around one of those: logging, or refusing a write before it is stored. And since the handle is a plain object of functions, changing what a call does is replacing that function. [`examples/extension.mjs`](examples/extension.mjs) does each in a few lines.

## Persisting a store

Libraries that persist a store ask for somewhere to keep it, in the shape of `getItem`, `setItem` and `removeItem`. `asStorage(fs)` is that shape, with a file path as the key, so the store is saved as a file like everything else:

```ts
persist({ name: "/app/document.json", storage: asStorage(fs) })
```

## Limits

- **Text only.** Parse and validate it yourself: hither does not know JSON from prose.
- **Synchronous.** Everything is in memory once open. Storage that can only be reached asynchronously does not fit behind this interface.
- **One writer per namespace.** A second open handle on the same storage, such as another tab, does not see the first one's edits, and the last one to save a file wins.
- **One file at a time.** There is no way to save two files as one step.
- **When the app's files change shape.** If a later version bundles a directory where the user had saved a file, or the other way round, opening throws and names the path. Remove that record from the overlay (`overlay.delete(path)`, or the storage key for `webStorage`) and open again.

## What a save costs

`examples/store.mjs` saves a document of 235,000 characters in full on every change, 200 times. In Chromium 159 with `sessionStorage`:

| | Serializing (`JSON.stringify`) | Storing (`fs.write`) |
| --- | ---: | ---: |
| Nothing else stored | 1.6 ms | 0.05 ms |
| Ten more documents stored beside it | 1.6 ms | 0.05 ms |

Storing costs the size of the file being written and nothing more. `node examples/store.mjs` prints the same table for Node, and `npm run test:browser` for Chromium.

## Development

| Command | Does |
| --- | --- |
| `npm test` | Builds, then runs the tests in Node. The Web Storage tests use Node's own `sessionStorage`. |
| `npm run examples` | Runs every example in Node. |
| `npm run test:browser` | Runs every example in Chromium. Set `CHROMIUM` to a browser's path if Playwright's is not installed. |
| `npm run check` | All three. |

Node 22 or later.
