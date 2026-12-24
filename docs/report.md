# Independent VFS implementation report

Recorded 24 December 2026. Candidate name: **text-vfs-probe** (provisional).
This is one independent implementation, not an integration or comparison with
other candidates. The local repository has no remote. No existing repository
was edited, no PR was opened, and nothing was published or pushed.

## Outcome and architecture

The acceptance slice is implemented and verified through the public package
entry point, a real browser playground, and a packed/installable npm tarball.
The key durability invariant passed both deterministic failure injection and
native Chromium quota exhaustion: a rejected overwrite of bundled text or
tombstone leaves the live tree and reopened tree equal, emits no success event,
and permits a later successful mutation. Subtree reset has the same guarantee.

The implementation has four TypeScript source files and **215 physical lines**
(including comments and blank lines). Library plus non-test runnable example,
benchmark and development-server code is **9 files / 394 physical lines**.
These counts exclude tests/type fixtures, test runners, HTML/CSS, documentation,
lockfile and generated output. `wc -l src/*.ts` reproduces the library count.
The playground HTML/CSS is separate; no framework or runtime package is needed.

The base and overlay are Maps keyed by canonical absolute path. Directories
are inferred. Each candidate mutation copies overlay state, derives and checks
the visible Map, serializes one versioned snapshot, checks for a stale store,
saves, then swaps the live Maps and emits an immutable event. There is one
durable `setItem` per logical mutation. Root/subtree reset is consequently
atomic without a transaction log or multiple-key rollback. Bundled text is never
copied into storage unless explicitly edited to a different visible value.

This deliberately trades throughput for a short, auditable commit boundary.
A per-file storage scheme would avoid full rewrites but would need multi-key
coordination for atomic subtree reset and structural changes. No such mechanism
was added. Directory checks scan visible paths; existing-file reads use Map
lookup after path normalization. Watches use a small registration-ordered Set
and a FIFO array; matching scans registered listeners. There is no event-bus
dependency or reactive graph.

## Public surface and decisions

```ts
const fs = createVfs({ files, store: webStorageStore(localStorage, 'editor') });
fs.read('/notes/a.txt');                     // string | undefined
fs.list('/notes');                          // immediate {path,name,kind}[]
fs.write('/notes/a.txt', 'text');            // boolean: changed
fs.rm('/notes/a.txt');                      // file-only; tombstone if bundled
fs.reset('/notes');                         // discard subtree overlay
const stop = fs.watch('/notes', onChange, { recursive: true });
stop();
```

Five runtime exports: `createVfs`, `normalizePath`, `memoryStore`,
`webStorageStore`, `VfsError`. Four type exports: inferred `Vfs`, `OverlayStore`,
`Change`, `WatchEvent`. `exists` is omitted; missing text is unambiguously
`undefined`, empty content is `''`, and `list` supplies directory/file kinds.
Consumers interpret JSON, validate settings and translate terminal commands.

The [complete contract](contract.md) defines all edges. The significant choices:

- Absolute, case-sensitive lexical paths. Repeated/trailing slashes and `.`
  normalize; `..` pops a segment but cannot escape root. ASCII C0/DEL and
  backslashes reject. Percent escapes and Unicode forms remain literal.
- Visible files cannot have visible descendants. Bundled canonical duplicates
  reject. Empty directories are absent; root always exists. Lists use UTF-16
  lexical ordering, independent of locale.
- Tombstones hide individual bundled files. Removing user-only text deletes
  its override. Reset is recursive by whole segments and restores defaults;
  a reset that would reveal a collision rejects before persistence. It is not
  recursive deletion.
- Same visible-value writes and missing removals are no-ops; resets with no
  selected overlay are no-ops. State-only resets still notify. Mutations return
  true only for committed overlay changes.
- Exact watches match changed file paths, including missing targets. Recursive
  watches match the exact path and segment descendants. Exact directory/root
  watches do not synthesize directory events. A matching listener receives the
  entire frozen batch. Changes are sorted, callbacks follow registration order.
- Reentrant writes commit immediately and queue notifications FIFO. Later
  observers of an older event can read newer live state; event values preserve
  the old commit. Unsubscribe cancels pending calls. Listener/reporting errors
  cannot convert durable success into an apparent mutation failure.
- One active writer per store. Raw-snapshot stale checks catch ordinary stale
  instances; they are not cross-tab compare-and-swap. No external storage events
  or automatic merge/retry.
- Prefix mounts and read-only mounts are deferred until a second concrete
  provider warrants them. All bundle paths are overlay-editable. Future mount
  dispatch would require longest whole-segment match. No adapters beyond memory
  and real synchronous Web Storage are claimed.

## Dependencies and skill

Zero runtime dependencies. Locked development dependencies are TypeScript
**7.1.2**, fast-check **5.0.1**, and Playwright **1.66.1**. Six packages including
transitives were installed by `npm ci`; no application dependencies were copied.
The package is ESM with generated declarations, `sideEffects: false`,
`private: true`, and `license: UNLICENSED`. Node 22+ is required for repository
tooling; browser runtime uses standard ES2022 features and no Node imports.

The repo-local [skill](../skills/vfs/SKILL.md) has agent-skill metadata, a concise
workflow and progressive references for practical usage, tests and pitfalls.
It is app-agnostic and ships in the npm tarball with its linked contract and
examples. The typed consumer demonstrates editor lifecycle, validated settings,
and terminal-like file commands without an application schema in the core.

## Verification actually performed

Final clean command: `npm ci --cache .artifacts/npm-cache && npm run check`.
Exit status **0**. [Retained command output](evidence/check.log).

| Check | Observed result |
| --- | --- |
| TypeScript build and declarations | Passed |
| Node contract tests | 15 passed, 0 failed |
| Property tests | 5 passed; 1,300 seeded generated cases; 0 failed |
| Consumer type checks | Passed, including rejected non-string contents and async stores |
| Actual headless Chromium playground | 8 groups passed; no page errors; 390px overflow check passed |
| Native localStorage failed overwrite | `QuotaExceededError`; unchanged live/reopened default, zero event, recovery passed |
| Native localStorage failed tombstone | `QuotaExceededError`; unchanged live/reopened default, zero phantom event, recovery passed |
| npm pack/install/import | Passed in a separate temporary consumer with no runtime dependencies |
| Installed typed example | Editor update/reset/disposal, valid/invalid settings, terminal read, reopen all passed |

The deterministic `Storage` implementation stores actual data in a Map and
injects one failure before mutation. It is not a mock/spying framework. Tests
also cover failed reset/load, namespace isolation, corrupt snapshots, stale
instances, reset/reopen collisions, immutable bundles/events, sorted lists,
whole-segment matching, watcher registration/unsubscribe/reentry/error behavior,
and 2,500 bounded reentrant commits without recursive stack growth.

The property oracle represents six independent file cells as inherited,
edited or removed states. It compares operation returns, event batches,
hierarchical listing and reopened content after each generated operation.
Other properties vary arbitrary strings, normalization, traversal, segment
boundaries and collision/recovery sequences. Seeds and run counts are in source.

The browser uses the actual playground and public ESM entry, isolated from any
user profile. Its quota test finds the native limit by binary search (5,242,817
filler characters in the recorded run), then verifies rejected tombstone
persistence and recovery after freeing space. [Raw browser evidence](evidence/browser-results.json).

Earlier verification attempts exposed and fixed a fast-check namespace import
change and the demo's module URL when served at `/`. The environment's default
npm cache was unwritable; using an explicit project cache resolved installation
and packing. All final checks passed. These were observed failures, not skipped
tests or remaining blockers.

## Fixed benchmark

One full unrecorded warmup, then five independent samples per backend. Each has
1,000 bundled text files under 10 directories, 1,000 untimed warm reads followed
by 1,000 measured reads, 1,000 writes (500 bundled overwrites and 500 new files),
100 deletes, 100 resets, root plus 10 directory lists, and one reopen. No watches,
forced GC or batch writes. `bench/workload.mjs` is shared by Node and Chromium.
The checksum is 33,290 and final overlay is 33,925 JavaScript characters in every
sample. Raw data retains all samples and environment metadata.

Environment: Linux 6.18.64 x64, AMD EPYC 9V74, 5 logical CPUs exposed,
18,882,637,824 bytes reported memory; Node v24.22.1, npm 11.9.0; headless
Chromium **156.0.8078.79**. These are local observations on a shared Cloud
environment, not cross-machine comparisons or a ranking of other candidates.

Median total elapsed **milliseconds per workload phase**:

| Backend | Open | 1,000 reads | 1,000 writes | 100 deletes | 100 resets | 11 lists | Reopen |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Node memory | 1.239 | 0.827 | 410.529 | 75.760 | 67.621 | 0.750 | 2.013 |
| Node deterministic Storage | 1.347 | 0.709 | 449.050 | 90.498 | 79.936 | 0.583 | 2.338 |
| Chromium localStorage | 1.400 | 0.700 | 617.400 | 89.900 | 86.500 | 0.900 | 1.800 |

Memory writes ranged 373.265–519.730 ms for 1,000; Chromium writes ranged
555.100–695.500 ms. Browser timer resolution and scheduling noise affect small
phases. The deterministic Storage numbers measure the facade and in-memory data
structure, not disk or native browser persistence. No latency percentile or
power-loss claim is inferred from these phase totals.
[Node raw samples](evidence/benchmark-node.json),
[Chromium raw samples](evidence/browser-results.json).

These measurements support this implementation as a small settings/text workspace
experiment. Full-overlay copying, sorting and serialization make repeated large
writes expensive; this is unsuitable for real-time timing paths or unmeasured
large datasets. It has not demonstrated reduced application code or production
adoption value because no integration was authorized or attempted.

## Provenance, limitations and delivery

This independent implementation was evaluated against a common behavioral brief. The original source reference was unavailable during the experiment; the persist-after-mutation failure mode was treated as a required regression. No wholesale code port or comparison claim is made. The skill is independent.

Unverified/unsupported: Firefox and WebKit, browser process crash/power loss,
concurrent writers, private-mode/storage policies across browsers, huge files,
application integration, and a real product workload. File/namespace isolation
does not provide access control or encryption. JavaScript custom stores must
honor the synchronous, non-reentrant, atomic-on-failure contract. No mounts,
async storage, IndexedDB/OPFS, device endpoints, routing, timing, document state,
actors or unrelated functions were implemented.

Delivery contains complete source, tests, lockfile, examples, docs, skill,
retained evidence, a locally packed npm module and Git bundle. The archive's
`ARTIFACTS.json` records the commit and inner artifact checksums. Follow
[reproduction instructions](reproduce.md). The archive excludes node_modules,
caches, secrets, and all source and history from unrelated repositories.
