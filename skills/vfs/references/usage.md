# Consumer patterns

## Make saved settings recoverable

Parse user text at startup and on future writes. Keep the raw file editable on failure. Select a safe application default when the setting is hidden or invalid. This example accepts integer sizes from 12 to 32.

```ts
import { createVfs } from "folio-vfs-local"

const path = "/editor/size.json"
const fs = createVfs({ [path]: "18" })
function apply(raw: string | undefined) {
  let n: unknown
  try { n = JSON.parse(raw ?? "18") } catch { n = undefined }
  const valid = typeof n === "number" && Number.isInteger(n) && n >= 12 && n <= 32
  console.log("editor size", valid ? n : 18)
  if (!valid) console.warn("Edit or reset", path)
}
apply(fs.read(path))
const stop = fs.watch(path, event => apply(event.after))
fs.write(path, "{")
fs.reset(path)
stop()
```

When storage access itself fails, tell the user that persistent edits are unavailable. Choose a temporary in-memory session only as a deliberate consumer policy. Preserve malformed records for inspection. Never call `storage.clear()` on a shared origin.

## Map terminal operations directly

| Input | Call |
| --- | --- |
| `ls /notes` | `fs.list("/notes")` |
| `cat /notes/a.txt` | `fs.read("/notes/a.txt") ?? "(missing)"` |
| `write /notes/a.txt hello` | `fs.write("/notes/a.txt", "hello")` |
| `rm /notes/a.txt` | `fs.rm("/notes/a.txt")` |
| `reset /notes/a.txt` | `fs.reset("/notes/a.txt")` |

For the runnable example, inspect `examples/consumer/editor.mjs` in the source or packed project. The terminal deliberately accepts space-free paths. In the source playground, open a path, save a draft and reload. Remove it, then use reset to restore the original. A user-only file disappears on reset. Use a canonical absolute file path in the editor and a trailing slash for directory watches.
