// Extending hither by wrapping, without changing the library.
// Run: node examples/extension.mjs
import { createVfs, webStorage } from "hither"

// An overlay is three functions over file paths. A Map is one; so is anything that wraps one.

// 1. A new way of storing: send some paths to one place and the rest to another.
function routed(prefix, inside, outside) {
  const pick = path => (path.startsWith(prefix) ? inside : outside)
  return {
    *entries() {
      yield* inside.entries()
      yield* outside.entries()
    },
    set: (path, value) => pick(path).set(path, value),
    delete: path => pick(path).delete(path),
  }
}

// 2. Adding to what storing does: log every record written or dropped.
function logged(overlay, log) {
  return {
    entries: () => overlay.entries(),
    set(path, value) {
      log(value === null ? `hide ${path}` : `store ${path} (${value.length} characters)`)
      overlay.set(path, value)
    },
    delete(path) {
      log(`drop ${path}`)
      overlay.delete(path)
    },
  }
}

sessionStorage.clear()
const perTab = webStorage(sessionStorage, "extension-example")
const shared = new Map() // in a browser: webStorage(localStorage, "extension-example")
const fs = createVfs({
  files: { "/settings/size.json": "18" },
  overlay: logged(routed("/session/", perTab, shared), line => console.log("  overlay:", line)),
})

fs.write("/session/document.json", "{}")
fs.write("/documents/song.json", "[]")
fs.rm("/settings/size.json")
fs.reset("/settings/size.json")
console.log("kept per tab:", sessionStorage.length, "record | kept in the shared store:", [...shared.keys()])

// 3. Changing what an operation does: the handle is a plain object, so replace the function.
//    Here a write to a .json file must be JSON, and is refused before anything is stored.
const checked = {
  ...fs,
  write(path, text) {
    if (path.endsWith(".json")) JSON.parse(text)
    return fs.write(path, text)
  },
}
try {
  checked.write("/settings/size.json", "{ not json")
} catch (error) {
  console.log("refused:", error.name, "| the file still reads", fs.read("/settings/size.json"))
}
console.log("a valid write goes through:", checked.write("/settings/size.json", "24"))
sessionStorage.clear()
