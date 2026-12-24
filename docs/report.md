# Folio VFS · implementation report

## Finding

For modest text files, a single per-file overlay is enough to support editable defaults, removal, reset, deterministic browsing and live settings. Both the capacity-limited test store and an actual full Chromium localStorage area rejected an overwrite and a tombstone without disturbing the current or reopened view. Clearing the capacity constraint allowed the same handle to recover.

The cost that matters most for adoption is synchronous persistence. In this environment a batch of 1,000 Web Storage writes ranged from 8.7 to 20.3 ms. Measure the actual payloads and save frequency before putting writes in a latency-sensitive UI path. This prototype does not establish application timing or integration benefits.

## Architecture and size

The private, provisional package `folio-vfs-local` builds to ES2022 ESM and TypeScript declarations. Its runtime consists of **4 TypeScript files, 261 physical lines** including comments and blanks, measured by `wc -l src/*.ts`. Excluding blank and comment-only lines leaves 222. Counts exclude tests, examples, tooling, documentation, dependencies and generated output. Unminified emitted JavaScript totals 9,254 bytes. The local project uses a lockfile. No license grant or package publication is implied.

| Module | Lines | Responsibility |
| --- | ---: | --- |
| `src/index.ts` | 147 | Open, validate and index the base and edits, perform mutations and prune unused directories |
| `src/path.ts` | 21 | Lexical path normalization and file syntax |
| `src/storage.ts` | 37 | Map-compatible per-file Web Storage persistence |
| `src/watch.ts` | 56 | Path subscriptions, listener snapshots and ordered dispatch |

There are no runtime dependencies. Direct development dependencies are TypeScript 5.9.3, fast-check 4.11.1 and playwright-core 1.66.1. Node supplies assertions, the test runner, pack harness and demo server. Playwright drives an installed browser.

The motivating persistence invariant is that a failed write must never change the live tree. This prototype takes a flat text record and builds nested Maps with one leaf for each file. Leaves retain a bundled string and an optional text edit or null tombstone. No mutable tree or payload escapes. A caller can use the built-in Map directly for memory. A small adapter converts the same edits to Web Storage keys and JSON string or null values.

Validation and no-op detection precede the single storage operation. Only after that succeeds does the implementation install the leaf, create or prune ancestors and enqueue notifications. No rollback code, second storage key or full-snapshot rewrite is needed. The design assumes an ordinary synchronous Map or Web Storage area with atomic operations on failure. Acceptance by the storage API is the durability boundary.

The library replaces consumer-specific overlay merging, namespacing, tombstone encoding, directory indexing and per-file observer registries where those behaviors are needed. Consumers still own validation, file formats, lifecycle, error reporting and when to save. No application was integrated or measured for code reduction.

## Public API and decisions

```ts
import { createVfs, webStorage, type Change } from "folio-vfs-local"

const fs = createVfs({ "/note": "draft" }, webStorage(localStorage, "editor"))
const stop = fs.watch("/", (event: Change) => console.log(event))
fs.write("/note", "edited")
fs.list()
fs.rm("/note")
fs.reset("/note")
fs.read("/note")
stop()
```

- **Paths.** Absolute and lexical. Collapse repeated slashes and `.`, resolve `..` and reject escapes. Preserve case, whitespace and Unicode code units. Reject backslashes, ASCII control characters, empty paths and trailing directory syntax for file operations. Root is a directory. Duplicate canonical defaults or crossing a file as an ancestor fail. A hidden file retains its reserved position.
- **Lookup.** `read` returns text or `undefined`. `list` returns direct names with a trailing slash for directories, sorted by UTF-16 code unit. Missing and empty directories both produce `[]`. File lookups distinguish empty text and absence, so no additional `exists` call is needed. Directories with only hidden bundled files remain. Removing the last user-only child prunes unneeded parents.
- **Edits.** `write` creates or replaces. `rm` hides a bundled file, even one that was edited. `reset` removes an override or tombstone to expose the bundle. Both delete a user-only file. Each returns a boolean. Same-text writes, missing removals and resets without an edit return false and skip persistence and notification. A reset that clears a stale record still emits, even if visible text is unchanged.
- **Errors.** TypeError covers malformed paths or data, RangeError covers collisions, SyntaxError covers malformed stored JSON. Storage errors propagate. Corrupt records stop opening the namespace without erasing any data.
- **Watch.** Exact file first, then recursive directory subscriptions from nearest ancestor through root. Registrations run in insertion order per target. A trailing slash selects a subtree, including future files. Each registration returns an independent, idempotent unsubscribe function. Frozen events contain canonical path, kind, before and after. Listeners are selected at commit. A nested mutation commits immediately and queues its notification in FIFO order. Microtask rethrows isolate synchronous subscriber failures from the completed mutation and the remaining listeners.
- **Complexity.** Lookups walk path segments. Listing visits one directory's children and sorts its visible results. A change uses one storage operation and walks only its path for the tree update. Reopen indexes the entire base and scans all keys in the shared storage area to find owned records. Both the base and overlay are held in memory.

The complete contract, namespace encoding, consumer guidance and testing instructions live in `skills/vfs/`.

## Verification

The source command `npm run check` passed on Node 24.22.1, npm 11.9.0 and headless Chromium 156.0.8078.79. No failing or skipped tests remained.

| Check | Evidence |
| --- | --- |
| Build and public API | Strict TypeScript compilation, declarations, `npm pack`, offline tarball install in a separate project, positive and negative consumer type checks, runnable ESM editor and terminal |
| Node | 20 passing tests, covering inputs, collisions, persistence, rollback-free failure handling, namespaces, reset, migration edge cases, watcher order, reentry and unsubscribe |
| Properties | 675 seeded fast-check cases across path aliases and text round-trips, file/descendant conflicts in both orders, and 15–75 step random histories checked against an independent flat model |
| Faults | A capacity-limited, enumerable storage implementation rejected bundled overwrites and tombstones. Tests checked unchanged lists, text, reopened state, no notifications and successful retry. Additional checks covered failed additions, removals, resets and nested failures. |
| Browser | Interacted with the built editor, terminal, reload, hidden files, reset, invalid saved settings and a 375 px viewport. Filled a disposable real localStorage area, observed both quota exceptions, verified the unchanged values and event count, released space and verified recovery. Also exercised a throwing subscriber. |

## Fixed benchmark

Run `npm run bench` and `npm run bench:browser` from the source checkout after `npm ci`. Both run `scripts/workload.mjs` with three discarded warm-up rounds and eleven measured rounds. `docs/timings.json` includes every sample and the median per batch. These timings are local observations. They are unsuitable for comparing hardware, drawing engine-independent conclusions or estimating durable disk flush latency.

The machine was a shared Linux x64 guest running Debian 13, kernel 6.18.64, five visible CPUs on AMD EPYC 9V74 hardware. Node used a fresh Map. Headless Chromium used localStorage in a fresh isolated browser context with the test origin cleared before each round. The browser reports coarse times. No watchers were registered.

| Batch | Node Map median ms | Chromium localStorage median ms |
| --- | ---: | ---: |
| Open 1,000 bundled files | 0.7281 | 1.3 |
| 1,000 warm reads | 0.4641 | 0.8 |
| 1,000 writes including overwrites | 1.1899 | 10.3 |
| 100 deletes | 0.0843 | 0.9 |
| 100 resets | 0.0675 | 0.9 |
| 11 listings | 0.1570 | 0.2 |
| Reopen with 400 edits | 1.1994 | 2.2 |

The input is 1,000 bundled files under ten directories with 64 ASCII characters per file. After an untimed full read, read every file again. Write 250 bundled overrides and 250 user files, then replace those 500 with distinct text. Hide 100 overridden bundled files and reset those tombstones. List root and all ten directories, visiting 1,260 entries. Reopen and check the restored, overridden and added values. Inputs are prepared outside timed batches. The code checks every mutation's success inside its batch.

## Boundaries and next decisions

One active writer must own the overlay. Reopening snapshots shared records. There is no cross-tab synchronization, multi-file transaction, recursive reset or async durability. Older edits continue to shadow new defaults. Orphan tombstones reserve their paths until reset. Consumers should plan migrations for hierarchy changes. Listener feedback loops can keep the synchronous drain busy indefinitely.

Every path is editable through one overlay. Bundled data is immutable. Prefix mounts and per-path read-only policy are deferred until an actual second provider needs routing. A future mount table should choose the longest matching whole-segment prefix and define read-only failures before accepting writes. Devices, event endpoints, routing, timing, IndexedDB, OPFS and application schemas remain outside the experiment.

Only Chromium was exercised as a browser. Firefox, Safari, crash recovery, concurrent writers, actual product integration and large document workloads remain unverified. For evaluation, the source ZIP also provides the Git bundle and installable tarball. The owner retains all repository, naming, release and licensing decisions.
