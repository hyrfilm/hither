# Folio VFS evaluation

## Implementation

Folio is a standalone browser-native TypeScript package with no runtime dependencies. Updating live state before a storage operation can leave the live tree ahead of a reopened one when the write fails. This implementation uses immutable bundled text plus a sparse overlay. Each namespace has a single versioned storage record. All stored bytes for a mutation are accepted before the live view or subscriptions advance.

The runtime comes to **260 physical lines in four TypeScript files**, including comments and whitespace. The example adds 118 lines in four HTML/CSS/JS files. Five scripts add 121 lines for the demo server, Chromium launcher and benchmarks. Across those three code directories the total is **499 lines in 13 files**, excluding tests, declarations, build output, configuration, prose and generated data. The agent skill has one entry point and two short references. Direct development dependencies are TypeScript 5.9.3 for ESM/declarations, fast-check 4.3.0 for seeded properties and playwright-core 1.57.0 for browser automation. Tests use Node’s built-in runner and assertions.

```ts
const fs = openVfs({ files, persist: { namespace, storage } });
fs.read(path);                  // string | undefined
fs.list(dir);                   // { name, kind }[]
fs.write(path, text);           // boolean
fs.rm(path);                    // boolean
fs.reset(path);                 // boolean
const off = fs.watch(path, change => { /* change.op, path, before, after */ });
off();
```

Files live in two flat maps. A count of reserved leaves per ancestor answers directory and shape queries. Reads touch the path’s ancestors, then look up its overlay entry or bundled text. Listing scans both maps, collects direct children and sorts by UTF-16 name. For durable writes the code copies the overlay, encodes it and performs one Storage set/remove. The in-memory-only mode edits its private map directly. A path-indexed watcher registry captures recipients from the leaf up through root and drains reentrant changes iteratively.

This avoids nested mutable tree cloning, app-specific schemas, adapters per file kind, and coordination across multiple storage keys. The cost is write amplification proportional to total overlay size and listings proportional to the number of records. A queue of frozen event snapshots preserves order while a callback performs more edits. There is one namespace owner and no cross-tab subscription protocol.

## Semantics to compare

- Paths must be absolute. Slash, dot and dot-dot normalization happens lexically before lookup. Traversal above root is invalid. File/directory collisions are rejected in either insertion order. A hidden bundled file keeps its place in the tree. Empty bundled parent directories remain listable. Removing the last overlay-only file prunes its directories.
- Removing bundled text writes a tombstone. Reset removes the tombstone or override. Resetting an overlay-only file removes it. Identical writes, missing removals and empty resets return false. A successful layer edit returns true. Only changed visible text triggers a notification.
- Local read and list are deterministic snapshots. The subscriber on the exact file runs first, followed by each ancestor through root. Subscribers at a path run in registration order. Reentrant writes commit immediately and notifications queue in commit order. Unsubscription applies to future commits.
- A readable missing file returns `undefined`; listing a missing directory throws. `VfsError.code` distinguishes malformed paths, type conflicts, corrupt snapshots and stale writers. Storage and quota errors propagate unchanged. The full contract covers all codes, bundle upgrades and callback exceptions. [Contract](contract.md)

## Verification

| Entry point | Observed result |
| --- | --- |
| `npm test` | All 15 Node tests passed with zero failures or skips. Two properties ran 300 seeded operation histories and 500 generated canonical-path/alias cases. |
| `npm run build` | Strict ESM compilation and declaration emission passed. |
| `npm run test:install` | Packed the npm payload, installed it offline in a fresh external project, type-checked positive and negative consumer calls and ran the editor/console example by package name. |
| `npm run test:browser` | Headless Chromium passed editor save, console read/write, invalid JSON fallback, reload, deletion, reset, listener exceptions, both real quota failures and recovery. |
| `npm run bench` | Both backends completed one warm-up and five measured runs. Read checksums, directory counts and reopened content passed. |

The deterministic quota-backed Storage test starts with a bundled title and another persisted user file. It denies the overwrite and tombstone in separate test cases, checks exact storage bytes, live/reopened content and listings, and verifies zero watcher calls. It lifts the limit, repeats the operation and restores the default. Another test denies creation and removal of the final durable record. The real Chromium test fills an unrelated key to the largest accepted value in a disposable origin, repeats both denied mutations and recovers on the original handle.

## Benchmark

Debian 13.6, Linux 6.18.64 x64, AMD EPYC 9V74, five visible logical CPUs. Node 24.22.1, V8 13.6.233.17-node.58, npm 11.9.0, headless Chromium 156.0.8078.79. Both backends use the identical synchronous workload and persistence path. The Node column uses a fresh in-memory Storage area. The Chromium column uses an isolated real localStorage area. Browser times measure the main-thread Storage call and verification logic inside each operation. Filesystem flush latency is outside the measurement.

| Phase | Node memoryStorage, ms | Chromium localStorage, ms |
| --- | ---: | ---: |
| Initial open, 1,000 defaults | 2.050 | 1.900 |
| 1,000 warm reads | 1.107 | 1.300 |
| 1,000 writes | 87.743 | 171.000 |
| 100 deletes | 13.347 | 22.600 |
| 100 resets | 14.535 | 22.800 |
| List root and 10 directories | 1.263 | 1.500 |
| Reopen persisted overlay | 2.987 | 3.100 |

All numbers are **median elapsed milliseconds per batch** across five measured runs after one discarded full run. Each run starts with 1,000 short text files under 10 directories. It warms all reads once, measures another 1,000, overwrites 500 defaults, creates 250 files, overwrites those same 250, tombstones 100 defaults and resets those 100. Listing sees 1,250 files. Reopen applies 650 overlay entries. There are no subscribers during timing. Raw samples, environment and units are in [benchmark.json](benchmark.json). Run `npm run build && node scripts/bench.mjs` to print the same JSON structure. Compare candidates on the same host, browser and workload.

## Adoption limits

The editor and terminal example demonstrate shared text, validated settings and persistence without domain-specific code in the package. They do not measure complexity savings or latency in any host application. The snapshot format fits small human-edited settings and notes. Large text overlays, keystroke-rate durability, simultaneous tab writers and other browser engines need separate evaluation. The stale-snapshot check detects sequential stale writers. Web Storage offers no atomic cross-tab comparison and replacement, so overlapping writers can lose updates. Read-only mounts, devices, scheduling, actor bridges and asynchronous backends are deferred. The experiment leaves naming, licensing and publication open.
