---
name: vfs
description: Use when integrating or modifying the Folio text VFS, including bundled defaults, namespaced Web Storage, reset, change subscriptions and persistence-failure tests.
---

# Integrate the text VFS

1. Collect bundled text in a plain record keyed by absolute file path. Give each application or profile its own storage namespace. Open one writable handle for that namespace.
2. Use `fs.read(path)` for text and `fs.list(dir)` for direct children. Test missing text with `=== undefined`. The empty string is a file.
3. Save text with `write`, hide a file with `rm`, and restore the bundled value with `reset`. A directory accepts only listing and watching. Mutations can throw synchronously. Show storage errors before telling the user a change was saved.
4. Initialize a setting from a read, subscribe to future changes and retain the unsubscribe function. Parse and validate text at the consumer. Use the event’s `before` and `after` when writes can occur inside callbacks.
5. Exercise the package entry point and reopen with the same backing area. Confirm failed saves preserve both the current view and a fresh view and emit zero events.

Read [the contract](../../docs/contract.md) when changing paths, overlay format, error codes or delivery order. See [integration recipes](references/integration.md) for editor and terminal examples, and [verification](references/verification.md) for exact commands and fault coverage.
