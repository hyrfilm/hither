# Public contract

The ESM entry exports `createVfs` and `webStorage` at runtime and `Change` as a type. Infer a handle with `ReturnType<typeof createVfs>`. There are no package globals.

## Paths and hierarchy

Absolute strings begin at `/`. Reject empty or relative paths, backslashes, ASCII C0 controls and DEL with `TypeError`. Collapse repeated slashes and remove `.`. Resolve `..` by popping one segment. Reject traversal above root, even if later segments would lead inside. This is purely lexical. For example, `/a/file/../b` resolves to `/a/b` before checking the tree. Never use a raw string prefix as a confinement check.

A final slash, final `.` or final `..` indicates directory intent. Root always denotes a directory. File operations and bundled keys reject these forms with `TypeError`. Names are case-sensitive with whitespace, Unicode code units and percent signs preserved. There is no URL decoding, trimming or Unicode normalization. Prototype names are ordinary names.

Directories are implicit. `list()`, `list("/")` and `list("//.")` select root. `list("/a")` and `list("/a/")` are equivalent. Results are fresh arrays of direct child names. Only directories have a trailing slash. Sort the rendered strings in ascending UTF-16 code unit order. Missing and empty directories both return `[]`. No operation creates an empty directory on demand.

`read` returns a string or `undefined` for absence, including a tombstone. `list` on a file, file operations on an existing directory, or crossing a file as an ancestor throw `RangeError`. Hidden files still reserve their positions, so restoring them cannot collide with a descendant. Ancestor directories remain visible even if all bundled children are hidden. Removing the last user-only child prunes empty ancestors.

## Opening and changing files

`createVfs(base?, overlay?)` copies own enumerable string-keyed entries of a plain object or null-prototype record. Each entry maps one path to text. No references to editable input objects are retained as file contents. A duplicate normalized path within the base, or a file/directory collision in either layer, throws `RangeError` in either insertion order. An overlay file at the same path as a bundled file is intentional.

A fresh `Map` is the default overlay. To reopen, retain a `Map<string, string | null>` or use `webStorage(storage, namespace)` over `localStorage` or `sessionStorage`. Use an explicit nonblank namespace. One owner must control that namespace. The live handle is a snapshot with its own writes. Retire it when reopening. There is no cross-tab locking, refresh, merge or notification.

| Operation | Existing bundle | No bundle |
| --- | --- | --- |
| `write(p, s)` | Store text over the bundled value. Returning to the bundled text clears the override. | Create or replace text, creating ancestors as needed. |
| `rm(p)` | Hide the file using a null tombstone, even if overridden. | Remove the user file. |
| `reset(p)` | Delete the overlay entry, revealing the bundle. | Delete the user file or an obsolete tombstone. |

A mutation returns `true` exactly when it changed the user layer. Writing identical visible text, removing a missing file and resetting a path without an edit all return `false`. No-op calls skip storage and watchers. These operations are file-only. There is no recursive removal, implicit subtree reset or transaction.

After a bundle upgrade, stored overrides win, even if the new bundle now matches the override. Tombstones for removed defaults stay hidden and reserve the path until reset. `reset` removes these records and emits an event even when visible text is unchanged. Renames, incompatible shapes and migrations are consumer responsibilities. Use a fresh namespace or explicitly migrate offline when changing hierarchy.

## Storage and errors

A Web Storage key is `"folio/v1:" + JSON.stringify(namespace) + ":" + canonicalAbsolutePath`. Its value is a JSON string containing the entire file text or the JSON token `null`. A file containing the four letters `null` is stored as a quoted string. A missing key inherits the base. The quoted namespace keeps overlapping names disjoint.

Opening enumerates the area's keys and reads only this namespace. Invalid JSON throws `SyntaxError`. Malformed input, invalid records, noncanonical overlay keys, non-text values or non-callable watchers throw `TypeError`. A key disappearing between enumeration and retrieval throws `Error`. Storage exceptions propagate unchanged. Nothing is silently repaired, discarded or downgraded to memory on open.

Each change validates and determines the new edit first. A single `setItem` or `removeItem` must succeed before the new file or ancestors become visible. A thrown operation leaves live values, lists and subscriptions unchanged, and emits no success. This assumes synchronous, non-reentrant, atomic-on-failure storage such as the supplied Map and Web Storage choices. Async implementations, externally mutated stores and stores that mutate then throw are unsupported. Successful return means acceptance by the storage API. There is no physical disk flush guarantee.

## Subscriptions

`watch(target, fn)` registers without checking existence or firing initially. Directory intent selects recursive descendants on segment boundaries. `/a` selects only the file, `/a/` includes `/a/b/c` and excludes `/ab/c`, and `/` receives every change. Paths may be watched before creation. There are no synthetic directory events.

Each successful mutation produces one frozen `{ kind, path, before, after }` with canonical file path, kind `write`, `rm` or `reset`, and text or `undefined` on each side. Dispatch goes to exact-file listeners first, then nearest enclosing directory up through root. Within each group, registration order wins. Each registration has its own idempotent unsubscribe function.

Recipients are captured at commit. Adding or removing a listener affects future commits only. Reentrant mutations commit immediately. Their events queue in commit order behind the current event. The outermost call drains the queue synchronously. A later listener may read newer data than the event's `after`. Guard against feedback loops. Synchronous subscriber exceptions are rethrown in separate microtasks after dispatch, leaving the commit intact and other listeners running. Catch errors inside listeners, including asynchronous rejections. Listener return values are ignored.
