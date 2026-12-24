# Behavior contract (format version 1)

This contract describes the public ESM entry point of `text-vfs-probe`. Contents
are arbitrary JavaScript strings, including empty strings and embedded NUL.
Contents are never parsed, encoded or normalized by the VFS.

## API

```ts
createVfs({ files?, store?, onWatchError? } = {})
// files: Readonly<Record<string, string>>; copied immutable defaults
// store: OverlayStore; default is a fresh memoryStore()
// onWatchError: (error: unknown) => void; default console.error

fs.read(path): string | undefined
fs.list(path = '/'): { path: string; name: string; kind: 'file' | 'directory' }[]
fs.write(path, text): boolean
fs.rm(path): boolean
fs.reset(path = '/'): boolean
fs.watch(path, callback, { recursive = false } = {}): () => void

normalizePath(path): string
memoryStore(): OverlayStore
webStorageStore(storage, namespace): OverlayStore
// storage needs getItem and setItem; localStorage/sessionStorage both qualify
// OverlayStore = { load(): string | null; save(snapshot: string): undefined }
```

Runtime exports: the four functions above and `VfsError`. Type exports:
`Vfs` (inferred from the factory), `OverlayStore`, `Change`, `WatchEvent`.
Internal modules are not package exports. `exists` is omitted: callers can
distinguish missing files from empty files with `read`, and inspect child types
with `list`. No separate stat/open/handle abstractions are supplied.

## Paths and hierarchy

Paths must be absolute strings starting with `/`. Repeated/trailing slashes
collapse and `.` disappears. `..` pops a segment, but any traversal above root
throws, even if later segments would reenter it. Canonicalization is lexical,
before tree lookup: `/file/../other` means `/other` even if `/file` is a file.
Root is `/`. Backslash, ASCII C0 controls U+0000–U+001F and DEL U+007F are rejected.
Other characters, spaces, Unicode forms, `%` encodings, `?`, `#`, `__proto__`
and `constructor` are literal case-sensitive names. There is no URL decoding,
Unicode normalization, relative working directory, path length limit, symlink
resolution, permissions, or platform-native path parsing. This is a namespace,
not an OS filesystem boundary.

Canonical duplicates in bundled input are rejected, even when values agree.
Files cannot occupy root. A visible file cannot have visible descendants.
Directories are inferred from visible files; there is no mkdir or empty
directory. Root always exists. A hidden last child hides its implicit directory.
A trailing slash does not assert directory type: reading `/a.txt/` reads `/a.txt`.
The bundled tree itself must be structurally valid independently of overlay data.

`list` returns immediate children in JavaScript UTF-16 lexical order using `<`
and `>`, independent of locale and insertion order. Each path is absolute; names
are single segments; directory paths have no trailing slash. Returned arrays
and entries are fresh copies. Sorting does not prioritize directories.

| Operation / target | File | Directory (including root) | Missing |
| --- | --- | --- | --- |
| `read` | Text | `IS_DIRECTORY` | `undefined` |
| `list` | `NOT_DIRECTORY` | Sorted immediate children | `NOT_FOUND` |
| `write` | Replace text | `COLLISION` (`IS_DIRECTORY` for root) | Create unless visible ancestor is a file |
| `rm` | Remove/hide | `IS_DIRECTORY` | `false` |
| `reset` | Remove selected overlay entries | Remove subtree overlay entries | May clear hidden overlay entries; otherwise `false` |

A lookup below a visible file is missing: `read('/file/child')` is `undefined`
and `list('/file/child')` throws `NOT_FOUND`. Writing there throws `COLLISION`.
Boundary violations fail before persistence. Non-string contents throw `TEXT`.

## Layers, no-ops, reset

Construction copies the supplied record's own enumerable entries. The caller's
later edits cannot change defaults. The base is never persisted. Reopen requires
the intended bundle again; overlay state belongs to the store.

An overlay entry is either text or a `null` tombstone. Text replaces a base file
or adds a user file. A tombstone hides exactly that bundled file; it is not a
recursive whiteout. Removing a user-only file deletes its override, leaving no
tombstone. The visible merge is validated for file/directory collisions.

Writes equal to current visible text return `false`, do not create an override,
do not save, and do not notify. Removing an already missing file is also a no-op.
Mutation methods return `true` only for an overlay change committed successfully.

`reset(path)` deletes overlay entries at the exact canonical path and below it
by whole segments. `/a` does not select `/ab`. Root resets the entire overlay in
one save/event; it does not erase the bundle or clear the storage namespace's
other application keys. Hidden paths can be reset. A reset without selected
overlay entries returns `false`. A state-only reset (e.g. override equals a new
bundle's default, or an obsolete tombstone) still commits and notifies even when
visible text does not change.

Reset can reveal a collision: base `/a/x`; remove `/a/x`; write `/a`; then
`reset('/a/x')` throws `COLLISION`. All state stays unchanged. `reset('/a')` removes
both conflicting overlay entries atomically and restores the subtree. Reopening
with new bundled defaults can similarly throw `COLLISION`; migrations are a
consumer responsibility. Renames and multi-write transactions are absent.

## Persistence and failure

The overlay is serialized as one JSON document:

```json
{"version":1,"entries":[["/hidden.txt",null],["/notes/a.txt","text"]]}
```

Writes sort entries lexically. Reopen accepts unsorted valid entries but rejects
unknown versions/fields, malformed JSON/shapes, noncanonical or duplicate paths,
root entries, and non-string/non-null values. Data is never automatically cleared
or repaired. A valid snapshot that creates a structural collision throws
`COLLISION`. JSON duplicate object member names follow `JSON.parse`'s last-member
semantics; the format is not a security or authentication layer.

`webStorageStore` owns exactly `text-vfs-probe:<namespace>`. Namespace must be a
nonempty string after trimming and have no ASCII C0/DEL; whitespace is otherwise
preserved. Distinct namespace strings remain distinct. The adapter needs only
`getItem` and `setItem`, and never scans or clears unrelated keys. Reset persists
the empty format; it does not call `removeItem`. The module is safe to import
without `window`. Accessing a browser's `localStorage` property may itself throw
before it reaches this API; catch that at the consumer boundary.

Commit order is prepare → validate → serialize → stale check → **save** → swap
live state → notify. Store operations throwing become `STORAGE` with the original
exception in `cause`. Failed saves must leave the previous stored value intact.
Native Web Storage and `memoryStore` uphold this atomic-on-failure requirement;
a custom store that writes and then throws, returns a promise, or reenters the
VFS violates the adapter contract. The explicit `undefined` save return rejects
async save functions in TypeScript. JavaScript callers must honor this contract.
No stronger disk-flush, power-loss, or browser data-retention guarantee is made.

The constructor loads once. Instances are snapshots plus their own commits;
they do not observe external changes. Immediately before a non-no-op save,
`store.load()` must still equal the last loaded/saved raw snapshot, otherwise
`STALE` is thrown. Reopen and use the new instance to recover. This comparison
is **not compare-and-swap**, does not solve concurrent tabs or ABA, and is skipped
for no-ops. One active writer per store/namespace is supported. There is no
automatic retry, merge, external storage-event watch, lock or synchronization.

## Watches

An exact watch matches only a changed overlay file path, whether it exists at
subscription time or not. An exact watch on a directory does not observe child
changes or inferred directory creation/removal. Pass `{ recursive: true }` to
match the exact path and all segment descendants. Thus `watch('/', cb)` never
fires (root is not a file), while `watch('/', cb, { recursive: true })` observes
all mutations. There is no initial/replay notification or separate directory
event. A subtree reset produces one batch, not one callback per file.

Each matched callback receives the **whole** immutable event, including paths
outside its own match if part of the same reset batch:

```ts
{
  revision: 1,                 // instance-local, starts anew on reopen
  operation: 'write',          // 'write' | 'rm' | 'reset'
  path: '/notes/a.txt',        // canonical requested target
  changes: [{ path: '/notes/a.txt', before: undefined, after: 'text' }]
}
```

Change records, array and event are frozen. Changes are sorted by canonical path
and include each changed overlay entry once. Absent text is `undefined`; deletions
and state-only resets are explicit through before/after. Revisions increment
only after successful saves and are not durable IDs.

Callbacks run synchronously in registration order. Recipient membership is
captured at commit. Adding a listener during dispatch does not give it an older
queued event. Unsubscribe is idempotent and suppresses any callback not yet run,
including already queued deliveries. Reentrant mutations commit immediately;
their events queue FIFO behind the current event. The outermost mutation returns
after draining the queue. An inner mutation returns before its queued callbacks.
Later callbacks for an older event may read newer live data; use event values to
process that commit. There is no recursive JS stack growth for bounded chains,
but an endlessly mutating listener can keep the synchronous drain busy forever.

Listener exceptions go to `onWatchError` (default `console.error`); exceptions
from that reporting handler are contained too. Remaining listeners still run.
Observer failure cannot make a successfully persisted operation appear failed.
No-ops and rejected mutations never enqueue events.

## Errors and scope

`VfsError` extends `Error` and exposes a stable `code`:

| Code | Meaning |
| --- | --- |
| `PATH` | Invalid path or storage namespace |
| `TEXT` | Non-string file content |
| `BUNDLE` | Invalid bundle container, normalized duplicate, or root file |
| `COLLISION` | A visible file blocks descendants |
| `IS_DIRECTORY` | Operation requires file; root cannot be written |
| `NOT_DIRECTORY` | Listing a file |
| `NOT_FOUND` | Listing a missing directory |
| `SNAPSHOT` | Invalid persistent representation; original retained |
| `STORAGE` | Store load/save threw; original error in `cause` |
| `STALE` | Store differs from the instance's last snapshot |

Messages are diagnostic, not stable API. Invalid callbacks/recursive options
throw `TypeError`. Misconfigured JS option containers can also throw native
`TypeError`; TypeScript is the supported configuration surface. Watcher errors
are delivered to the error hook instead of being mutation errors.

Mounts are deferred: no proven second provider warrants a mount table, read-only
mount API or longest-prefix dispatch yet. The bundle is immutable, but any
bundled path can receive an overlay edit; there is no per-path read-only flag.
If mounts are introduced later, matching must use longest whole-segment prefixes.
Also deferred: asynchronous stores, IndexedDB/OPFS, devices, events, routing,
timing, binary data, actor integration, schemas and application migrations.
