# Pitfalls and invariants

## Paths and directories

- Paths must be absolute strings. Repeated and trailing slashes collapse; `.` disappears and `..` removes one segment. Traversing above root throws `PATH`.
- Backslashes, ASCII control characters, and DEL are rejected. Names are case-sensitive; Unicode and percent escapes are literal. The VFS does not URL-decode or normalize Unicode.
- The root is always a directory. Empty directories are not stored. Removing the last visible file removes its inferred parent directories.
- A trailing slash does not assert directory type: `/note.txt/` normalizes to `/note.txt`.
- A visible file cannot also be an ancestor of another visible file. Bundled normalized duplicates are invalid. Do not rely on object-key iteration order for listings.
- `read` on a directory throws `IS_DIRECTORY`; `list` on a file throws `NOT_DIRECTORY`; listing a missing directory throws `NOT_FOUND`.
- `rm` is not recursive. Use file-by-file removal when that is the intended operation. `reset` is recursive by segment and has different meaning: discard selected overlay state to restore defaults.

## Overlay and storage

The base is copied at construction. Writes affect only the overlay; a same-value write does not create an override. Removing a bundled file stores a tombstone; removing a user-only file drops its overlay entry.

Reset can expose a collision. For example, bundle `/a/x`, remove it, write `/a`, then reset `/a/x`. Restoring `/a/x` would make `/a` both a file and directory. Reset throws `COLLISION` before storage or live state changes. Resetting `/a` removes the conflicting overlay subtree as one mutation. Changed bundled defaults can similarly make an existing snapshot invalid at reopen; the library does not migrate it.

All mutations prepare and validate the next view, serialize the full overlay, save, then publish. An `OverlayStore` must implement synchronous `load(): string | null` and `save(snapshot: string): undefined`; if `save` throws, it must leave the previous stored value intact. The explicit `undefined` return prevents assigning an async save function in TypeScript. A backend that writes and then throws violates this contract. Do not implement IndexedDB, network, or delayed flushing behind this synchronous interface.

Storage errors become `VfsError` with code `STORAGE` and the original error in `cause`. Bad snapshots throw `SNAPSHOT`; they are not erased automatically. A pre-save equality check rejects a changed stored snapshot with `STALE`, but it is not compare-and-swap. Use one active writer per store. There is no storage-event subscription, cross-tab lock, merge, or crash/fsync guarantee beyond the browser's own Web Storage behavior.

The snapshot contains the entire overlay. Each mutation copies, validates, and serializes state, making this deliberately unsuitable for high-frequency timing loops or large files without measurement. Namespace isolation is naming isolation, not access control or encryption.

## Watches

One successful logical mutation emits one frozen event with a sorted `changes` array, an operation, the requested canonical path, and an instance-local revision. Revisions start at zero on open and first emit as one. They are not persisted IDs.

Notifications run synchronously in registration order. Reentrant mutations commit immediately and queue their notifications after the current event. A later listener processing an older event may read newer live state; event `before`/`after` values retain the original commit's facts.

Recipients are selected at commit time. A listener added during dispatch does not receive an already-queued event. Unsubscription is idempotent and suppresses callbacks that have not yet run, including queued ones. Stop subscriptions when consumer lifetimes end.

Listener exceptions go to `onWatchError` (default: `console.error`). Exceptions from that handler are also contained so a completed durable write cannot appear to fail because an observer threw. Provide a reporting handler when silent application failures would be hard to diagnose.

Do not treat every event as a text difference. Clearing an override that equals a changed bundled default, or clearing an obsolete tombstone, can emit a reset event with equal `before` and `after`. No-op operations emit nothing. Avoid unconditional writes inside a watcher: no-op detection stops identical writes, not an endlessly alternating update loop.
