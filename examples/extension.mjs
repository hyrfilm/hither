// Compose storage and validation around the public API.
// Run with node --experimental-webstorage examples/extension.mjs
import { createVfs, routed, webStorage } from "hither"

// Suppose an existing resource stores just one value. Its synchronous read and
// write functions must distinguish text, null (hidden) and undefined (no edit).
let saved
const resource = {
  read: () => saved,
  write(value) { saved = value },
}

function mountFile(path, resource, rest) {
  function set(key, value) {
    // A route includes descendants. This resource only handles its own file.
    if (key !== path) throw new Error(`Expected the single file ${path}`)
    resource.write(value)
  }
  const overlay = {
    *entries() {
      const value = resource.read()
      if (value !== undefined) yield [path, value]
    },
    set,
    delete: key => set(key, undefined),
  }
  return routed({ [path]: overlay }, rest)
}

// Log successful changes wherever they are stored.
function logged(overlay) {
  return {
    entries: () => overlay.entries(),
    set(path, text) {
      overlay.set(path, text)
      console.log(text === null ? "Hidden" : "Stored", path)
    },
    delete(path) {
      overlay.delete(path)
      console.log("Dropped edit", path)
    },
  }
}

const draft = "/draft.json"
const perTab = webStorage(sessionStorage, "hither-example-extension")
const overlay = mountFile(draft, resource, perTab)
const fs = createVfs({ files: { [draft]: "{}" }, overlay: logged(overlay) })

// This consumer only writes JSON. Validate before asking the filesystem to save.
const checked = {
  ...fs,
  write(path, text) {
    JSON.parse(text)
    return fs.write(path, text)
  },
}

checked.write("/settings.json", '{"size":18}')
checked.write(draft, '{"title":"First draft"}')
console.log("In the resource", resource.read())
console.log("In the tab", [...perTab.entries()])

try {
  checked.write(draft, "{")
} catch (error) {
  if (!(error instanceof SyntaxError)) throw error
  console.log("Invalid JSON refused. The draft still reads", fs.read(draft))
}

fs.rm(draft)
console.log("After removal", resource.read()) // null
fs.reset(draft)
console.log("After reset", resource.read(), fs.read(draft)) // undefined, "{}"
fs.reset("/settings.json")
