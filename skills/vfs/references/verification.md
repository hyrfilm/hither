# Verification guide

Run these commands from the **source project** with Node 24, npm 11 and a Chromium executable. If auto-discovery fails, set `CHROMIUM` to its absolute path. A tarball installed as a dependency contains the runtime, declarations, skill, examples and docs. Use the source checkout for the tests and scripts.

```sh
npm ci
npm run build
npm test
npm run test:pack
npm run test:browser
npm run demo
```

`npm run check` runs all automated checks above. Stop the local demo with Ctrl+C. Run `npm run bench` and `npm run bench:browser` separately for timings.

| Symptom | Start with | Verify |
| --- | --- | --- |
| Wrong lookup or missing directory | `test/files.test.mjs` | Normalization before traversal, collisions in both orders, hidden slots, pruning |
| Edit lost on reload | `test/storage.test.mjs` | Same namespace and base, original value after a rejected write, fresh reopen and retry |
| Event out of order | `test/watch.test.mjs` | File before ancestors, commit-time selection, nested writes, unsubscribe |
| Subtle edit history | `test/property.test.mjs` | Change the generated sequence, preserve the reported seed and shrink path |
| Import or declaration mismatch | `scripts/pack.mjs` and `test/consumer.ts` | Real tarball installed offline in a separate project, positive and negative type checks |
| Browser-only failure | `scripts/browser.mjs` | Use an isolated browser context for quota tests and drive the editor, including reload |

Record a regression against the public package import. Use a real `Map` or `CapacityStorage` with a deterministic limit. On each injected failure check both old and reopened handles, listing, zero notifications, and the next successful operation. Verify accepted writes are visible inside listeners. Keep browser quota tests confined to a disposable origin.
