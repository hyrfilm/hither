// Keep settings current while someone edits the file.
// Run with node examples/config.mjs
import { createVfs } from "hither"

const path = "/settings.json"
const defaults = { logging: "info" }
const fs = createVfs({ files: { [path]: JSON.stringify(defaults) } })

// Fall back on missing, malformed or unsupported settings. Leave the text
// untouched so the user can correct it.
function settings(text) {
  if (text === undefined) return defaults
  try {
    const value = JSON.parse(text)
    if (["info", "debug"].includes(value?.logging)) return value
  } catch {
    // An unfinished edit may be invalid JSON.
  }
  return defaults
}

// Read once when opening the file. A watch only reports subsequent changes.
let current = settings(fs.read(path))
const stop = fs.watch(path, ({ after }) => {
  current = settings(after)
})

console.log("Default", current.logging)
fs.write(path, JSON.stringify({ logging: "debug" }))
console.log("After an edit", current.logging)

fs.write(path, "{")
console.log("While editing", current.logging, "with the file still holding", fs.read(path))

fs.reset(path)
console.log("After reset", current.logging)
stop()
