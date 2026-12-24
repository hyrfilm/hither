# Build and verify

Run commands from the repository root with the documented Node version. The lockfile fixes development dependencies; the runtime package has no third-party dependencies.

```sh
npm ci
npm run check
npm run bench
npm run demo
```

`npm run check` builds the package and runs Node tests, TypeScript consumer checks, real-browser checks, and an independent packed-package consumer smoke test. Browser execution needs a compatible Chromium installation; follow the repository README for browser setup and any executable-path option. Do not report the browser check as passed if it could not launch.

Use the smaller commands while iterating:

```sh
npm run build
npm test
npm run test:types
npm run test:browser
npm run test:consumer
```

The [consumer](../../../examples/consumer.ts) and [playground](../../../examples/playground/index.html) exercise the public entry point. Test through that boundary, including the npm tarball when changing exports or packaging.

## Required regression evidence

When changing storage, run both failure cases against a deterministic, stateful Storage implementation with a fail-before-write mode:

1. Fail an overwrite of bundled text. Confirm the old text remains live and on reopen, with no notification. Disable failure and confirm a successful overwrite persists and notifies once.
2. Fail deletion of a bundled file, which would persist a tombstone. Confirm the same unchanged/live/reopen/no-event behavior, then successful recovery.

Cover reset failure too. A fault injector must retain and return stored data; replacing methods with assertions or returning canned values does not test the durable-state invariant.

When changing paths or overlay semantics, include normalization idempotence, root traversal rejection, normalized collisions, segment boundaries, tombstones, reset collisions, sorted listing, and persistence round trips. Model-based property tests should compare against a simpler independent oracle, not reproduce the implementation line for line.

When changing watches, verify registration order, no-ops, batch order, exact versus recursive subscriptions, reentrant writes, unsubscribe during dispatch, listener additions, frozen event data, and throwing observers. Use event snapshots to verify older commits even if live state has advanced.

## Reporting

Record the exact commands and observed pass/fail results. The fixed benchmark is for local comparison; preserve raw timings and environment details and do not claim cross-machine equivalence. If a browser, consumer install, or storage failure case was not run, state that explicitly. The source archive, local npm tarball, and Git bundle are separate artifacts; packaging success does not imply publication.
