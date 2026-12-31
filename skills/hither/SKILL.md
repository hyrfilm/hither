---
name: hither
description: Integrate or maintain Hither's synchronous text filesystem. Use for bundled defaults, durable edits, routing, reset, watch delivery or store persistence.
---

# Hither

Import from `"hither"`. Check the installed [public API](../../README.md#files-and-directories) before changing a consumer. Keep serialization, validation and application commands in the caller.

## Choose the integration

- **Files.** Open bundled strings with `createVfs({ files })`. Use absolute paths and reuse `entry.path` from listings. Distinguish `undefined` from empty text. For a user edit, choose between hiding a file with `rm` and dropping the edit with `reset`. See [bundled files](../../examples/bundled.mjs).
- **Persistence.** Choose [one overlay per lifetime](../../README.md#overlays). Use `webStorage` for browser persistence and `routed` to select overlays by path. Give each namespace a single writer. For a store accepting `getItem`, `setItem` and `removeItem`, pass `asStorage(fs)` and use absolute file keys.
- **Custom storage.** Check the [overlay contract](../../README.md#custom-storage) and [single-file example](../../examples/extension.mjs). Routes include descendants and preserve the full path. A failed operation must throw before changing the record.
- **Subscriptions.** Read initial state separately, use `change.after` for the event value and unsubscribe on teardown. Make follow-up writes from [watch listeners](../../README.md#watches), outside storage callbacks. See [settings validation](../../examples/config.mjs).

## Verify the affected behavior

Reopen with the same overlay after an edit, removal and reset. For a failed storage operation, compare the live and reopened values, check for zero notifications and retry. For nested writes, assert event order independently of the current text.

In a source checkout, keep exports in `src/index.ts` and test through `"hither"`. Write focused tests in `test/` as usage examples. Exercise invariants across generated operation histories in `test/properties.test.mjs`. Run the [full check](../../README.md#examples-and-development) for browser tests, examples and a packed TypeScript consumer.
