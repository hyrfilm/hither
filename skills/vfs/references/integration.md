# Integration recipes

The consumer receives a handle from its composition root. Views that should observe each other's edits must use that same handle.

```js
import { openVfs } from "folio-vfs-spike";

const fs = openVfs({
  files: { "/settings/theme": "light" },
  persist: { namespace: "editor/profile-a", storage: localStorage },
});
function apply(text) {
  if (text === "dark" || text === "light") document.documentElement.dataset.theme = text;
}
apply(fs.read("/settings/theme"));
const unsubscribe = fs.watch("/settings/theme", change => apply(change.after));
fs.write("/settings/theme", "dark");
fs.reset("/settings/theme");
unsubscribe();
```

For sessions that should vanish with the handle, omit `persist`. For deterministic tests that reopen the same namespace, use `memoryStorage()` once and pass that object to both opens.

A terminal can share `fs.list`, `fs.read` and `fs.write` with the editor. It owns command parsing, relative path resolution and presentation. A watcher can observe new files before they exist. A watcher on `/notes` includes `/notes/x/y` and excludes `/notes-old`.

The [runnable consumer](../../../examples/editor/session.js) puts JSON validation in the editor and implements five file commands. Its [UI](../../../examples/editor/ui.js) handles missing and invalid settings and reports failed saves.
