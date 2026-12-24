---
name: vfs
description: Use Folio's synchronous text VFS from an editor, settings loader, or terminal. Diagnose persistence, path, reset, and watch behavior or change the package and verify its contract.
---

# Use the text VFS

Import `createVfs` and, for persistence, `webStorage` from `folio-vfs-local`. This private prototype uses a provisional name. Resolve it from an installed tarball or the repo's package self-reference. Keep the whole `skills/vfs` directory together if linking this skill from another project.

```ts
import { createVfs, webStorage } from "folio-vfs-local"

const base = { "/notes/first.txt": "starter" }
const fs = createVfs(base, webStorage(localStorage, "my-editor"))
const stop = fs.watch("/notes/", ({ path, after }) => console.log(path, after))
fs.write("/notes/first.txt", "draft")
fs.rm("/notes/first.txt")     // now absent
fs.reset("/notes/first.txt")  // starter
stop()
```

1. Choose one writer and one namespace. For a fresh in-memory instance omit the second argument. Reuse a `Map<string, string | null>` to test reopening.
2. Keep paths absolute. Read text with `read`, check `undefined` for absence, and use `list` for direct children. An empty string is a file. Interpret and validate formats in the consumer.
3. Choose `rm` to hide a default or delete a user file. Choose `reset` to discard the user layer at one file. A false result means no change. Handle thrown storage errors at the calling boundary.
4. Subscribe to `/file` for one file or `/dir/` for descendants. Read once at startup and unsubscribe on teardown. Use the event's `after` to process the committed value even when another listener writes again.
5. For a change to this package, add a reproducer at the public import. Check the original instance, a reopened instance and the event log after failures. Run `npm ci` and `npm run check` at the source root with Chromium installed.

## Open only what you need

- [Contract](references/contract.md) covers canonical paths, collisions, edits, failures, event order and compatibility.
- [Consumer patterns](references/usage.md) shows validation, file commands, and safe handling of bad saved state.
- [Verification](references/verification.md) maps failures to tests and includes build, browser, benchmark and pack commands.
