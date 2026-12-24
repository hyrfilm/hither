---
name: vfs
description: Use when integrating, testing, or changing the text-vfs-probe synchronous text filesystem, including bundled defaults, writable overlays, Web Storage persistence, reset, and path watches.
---

# Use the text VFS

This experimental package stores text behind a small synchronous API. Keep application schemas, JSON parsing, UI state, and domain actions in the consumer.

## Start here

1. Read the [contract](../../docs/contract.md) before choosing behavior for a consumer. Use the [usage reference](references/usage.md) for executable API shapes.
2. Choose `memoryStore()` for temporary data or `webStorageStore(localStorage, namespace)` for persistence. Give each independent data set its own namespace. Retain the same memory store to reopen it.
3. Pass immutable bundled text through `createVfs({ files, store })`. The constructor copies defaults; consumers cannot edit the base through this API.
4. Use absolute paths and handle `VfsError.code`. A missing `read` is `undefined`; an empty file is `''`. Directories are inferred from visible files.
5. Subscribe with `watch(path, callback)` for an exact file or `{ recursive: true }` for a subtree. Store and call the returned unsubscribe function when the consumer is disposed.
6. Run the relevant checks from [testing](references/testing.md). Include failure recovery when changing persistence or notification behavior.

## Preserve these invariants

- Save the complete overlay before publishing live state or notifications. A failed save must leave live and reopened states equal, with no success event.
- Preserve the store's synchronous, atomic-on-failure contract. Do not present an asynchronous backend as `OverlayStore`.
- Keep file contents as strings. Validate consumer settings before applying them; invalid text must not break startup.
- `rm` accepts files only. It hides bundled files with tombstones. `reset(path)` removes overrides and tombstones at that path and below it; it can restore a bundled file or reject a collision.
- Same-value writes, missing removals, and resets with no overlay entries are no-ops. Watches report overlay changes, including resets that leave visible text unchanged.
- Reentrant writes commit immediately; notifications queue in commit order. Use the event's frozen `before`/`after` values when processing that event.
- Use one active writer per store. Stale-snapshot checks are diagnostics, not cross-tab locking or synchronization.

Read [pitfalls](references/pitfalls.md) before changing path, snapshot, or watch behavior. The [consumer example](../../examples/consumer.ts) demonstrates editor/settings and terminal-like uses. The [playground](../../examples/playground/index.html) is a small inspectable browser entry point.

## Scope

The package has no mounts, device endpoints, event bus, route engine, binary files, asynchronous durability, schema registry, or cross-tab synchronization. Keep these out of routine integrations. The package and repository names are provisional; publication and adoption are separate decisions.
