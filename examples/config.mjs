// Use 2: settings as a file. A bundled default, edited by the user, re-read when it changes.
// Run: node examples/config.mjs
import { createVfs } from "hither"

const PATH = "/cfg/settings.json"
const DEFAULTS = JSON.stringify({ logging: "info", latencyMs: 20 }, null, 2)
const fs = createVfs({ files: { [PATH]: DEFAULTS } })

// The file is the user's to type in, so a broken edit falls back to the bundled settings.
function parse(text) {
  try {
    return JSON.parse(text)
  } catch {
    return JSON.parse(DEFAULTS)
  }
}

// Caching is an option: parse once, and again only when the file changes.
function cached(path) {
  let value = parse(fs.read(path))
  fs.watch(path, change => {
    value = parse(change.after ?? DEFAULTS)
  })
  return () => value
}
const settings = cached(PATH)

// The rest of the app asks for a setting; it never sees the file.
const logLevel = () => settings().logging
console.log("bundled:", logLevel())

// A console command or a settings screen writes the file. The watcher picks it up.
fs.write(PATH, JSON.stringify({ ...settings(), logging: "debug" }, null, 2))
console.log("after an edit:", logLevel())

fs.write(PATH, "{ not json")
console.log("after a broken edit:", logLevel(), "| the file still holds what was typed:", JSON.stringify(fs.read(PATH)))

fs.reset(PATH)
console.log("after reset to default:", logLevel())
