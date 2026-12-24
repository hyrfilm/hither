# Filesystem contract

## API

`openVfs({ files?, persist? } = {})` returns six synchronous methods. `files` is a same-realm plain object or null-prototype record. Its own enumerable string keys name files and values must be strings. Opening copies the entries. A consumer can reuse the record without sharing mutable VFS state.

| Method | Result |
| --- | --- |
| `list(dir = "/")` | Fresh array of direct children with `{ name, kind: "file" \| "directory" }`. Names sort together by JS UTF-16 code unit order. |
| `read(path)` | Text, including the empty string, or `undefined` for a missing leaf. |
| `write(path, text)` | Create or replace a file and create implicit parent directories. |
| `rm(path)` | Hide a bundled file with a tombstone. Remove an overlay-only file. |
| `reset(path)` | Drop the overlay entry. The current bundled text, or absence, becomes visible. |
| `watch(path, fn)` | Subscribe to committed visible file changes at or below a canonical path. Returns an idempotent unsubscribe function. |

`write`, `rm` and `reset` return true when the overlay changed. A write of the existing text, removal of an absent file and reset without an overlay entry return false. A no-op performs no durable write and produces no notification. Writing the current bundled text after a different edit releases the override. An existing override that happens to match a *new* bundle stays in place on an identical write. Reset releases it.

`memoryStorage()` creates an isolated in-memory implementation of the Storage methods, `length` and indexed `key(i)` enumeration. Use the method API. Named property access is outside the contract. `VfsError` exposes a stable `code`. The sole exported TypeScript-only name is `Change`. Infer the handle type with `ReturnType<typeof openVfs>`.

## Names and hierarchy

All paths are absolute and case-sensitive. Normalize lexically before any lookup. Collapse repeated slashes, trailing slashes and `.`. A `..` pops one segment. Climbing above root throws. For example, `/a//./b/../c/` becomes `/a/c`, even when `b` does not exist. Reject relative or empty paths, nonstrings, backslashes, ASCII controls U+0000 through U+001F and U+007F. Preserve whitespace, Unicode spelling and percent escapes. `__proto__` and `constructor` are ordinary names.

Root always exists as a directory. Only files can be written, removed or reset. Directories are implicit. Root and every ancestor of a reserved leaf are listable, including a bundled directory whose files have all been hidden. A bundled file retains its place in the hierarchy even when tombstoned. Its path cannot become a directory. An overlay-only file vacates its place when removed or reset. Ancestors are pruned once their last reserved descendant disappears. Bundle paths that normalize to the same file, a file with a child, and a directory replaced by a file are rejected. Directory operations are nonrecursive. No empty directory can be created explicitly.

## Persistence and failure

`persist: { storage, namespace }` accepts a real `localStorage` or `sessionStorage`, or an object implementing synchronous, atomic-on-failure `getItem`, `setItem` and `removeItem`. The namespace is a nonempty string matched exactly. Only the key `folio-vfs:1:<namespace>` belongs to this handle. The package never scans or clears the storage area. Omitting `persist` uses private in-process state.

The versioned snapshot is `[1, [[canonicalPath, textOrNull], ...]]`. Null is a tombstone. Missing means “use the bundle.” Entries are written only for edits. Removing the last one removes the storage key. Each durable edit prepares the next map, writes one record, then updates the live map and directory counts and delivers notifications. Storage exceptions propagate unchanged, including quota and denied-access exceptions. On a rejected write, retry on the same handle after fixing the cause. Successful return reflects acceptance by the Storage API. Browser privacy settings, eviction and physical disk flush are controlled by the browser.

On open, malformed format, noncanonical or duplicate entries and shape conflicts fail the entire open. The raw record is left in place for inspection. Current bundled text fills unmodified paths. An override wins across a bundle text update. A tombstone on a retired path remains reserved until reset so it still hides that file if reintroduced. A new bundle conflicting with saved file/directory structure requires an explicit migration or a fresh namespace.

Use one writable handle per namespace. Independent opens capture independent views and subscription sets. Before even a no-op, a structurally valid mutation checks the stored string against the handle’s last snapshot. A mismatch raises `ESTALE`. Reopen and reconcile the user's edit. Web Storage has no cross-tab compare-and-set. Simultaneous writers can race between comparison and replacement. Applications that permit concurrent editing must coordinate exclusive writes themselves. External storage events do not update a handle. No background listeners or locks are installed.

## Change delivery

The callback receives a frozen `{ op, path, before, after }` containing the canonical file path and text on each side of the change. Missing text is `undefined`. A file appearing through reset has `op: "reset"`. Layer-only resets after a bundle upgrade skip notification when the visible text is identical. Notifications concern file text. Implicit directory creation or pruning does not create separate events.

A subscription covers the exact path and all whole-segment descendants. Subscribe before creation if desired. Scope is lexical and can survive a path changing kind. The exact path runs first, then its nearest ancestor, continuing through root. Listeners at one path run in registration order. Registering the same callback twice creates two subscriptions. Opening, reading, listing and subscribing do not emit an initial event.

Dispatch captures recipients at commit time. Unsubscribing affects later commits. Earlier captured events still reach their recipients. Reentrant mutations commit immediately and queue delivery behind all callbacks for the current event. The outermost mutation drains the queue synchronously in commit order. A later listener can therefore read newer text than its event describes. Use the event payload for historical values. Callbacks that throw are reported as uncaught errors in separate microtasks. Remaining callbacks run and the write still returns success. Callbacks are synchronous and their return values are ignored.

## Errors

| Code | Trigger |
| --- | --- |
| `EINVAL` | Malformed path, nontext content, invalid bundled record, persistence configuration or watcher callback. |
| `ENOENT` | Listing a missing directory, including a tombstoned leaf. |
| `EISDIR` | Reading or mutating a directory as a file, or placing a file at a reserved directory. |
| `ENOTDIR` | Listing a visible file or traversing through a reserved file, including a tombstone. |
| `EEXIST` | Two bundled entries normalize to the same file. |
| `ECORRUPT` | A saved snapshot cannot be decoded into this bundle. The cause carries the decode or shape error. |
| `ESTALE` | The durable snapshot changed since this handle opened or committed. |

Native errors from the backing Storage methods pass through. The library treats storage as a synchronous data store. Custom methods that perform VFS mutations recursively or change bytes and then throw violate that storage contract.

## Scope

Read and typed listing cover the example’s existence checks. Add an `exists` method if an actual caller needs one cross-kind probe. Every file here has a writable overlay. Prefix mounts and individually read-only subtrees can wait for a second provider with a concrete need. Binary content, recursive deletion, transactions across multiple files, device streams, event routing, actor integration, scheduling, remote providers, IndexedDB and OPFS sit outside this synchronous text interface.
