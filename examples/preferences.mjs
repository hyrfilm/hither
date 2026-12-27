// Keep a preference across opens. Use localStorage instead to keep it across visits.
// Run with node --experimental-webstorage examples/preferences.mjs
import { createVfs, webStorage } from "hither"

const path = "/preferences.json"
const files = { [path]: JSON.stringify({ theme: "light", showHelp: true }) }
const overlay = webStorage(sessionStorage, "hither-example-preferences")
const open = () => createVfs({ files, overlay })
const preferences = fs => JSON.parse(fs.read(path))

function update(fs, change) {
  const next = { ...preferences(fs), ...change }
  fs.write(path, JSON.stringify(next))
}

const first = open()
first.reset(path) // Start each run at the default without clearing unrelated storage.
console.log("Defaults", preferences(first))
update(first, { theme: "dark" })

const next = open()
console.log("On reopening", preferences(next))
update(next, { theme: "light" })
console.log("Edits after writing the defaults back", [...overlay.entries()]) // []

update(next, { showHelp: false })
next.reset(path)
console.log("After reset", preferences(next))
