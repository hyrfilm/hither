// Use 4: the user's preferences. Defaults ship with the app; what the user changes is kept.
// Run: node examples/preferences.mjs
import { createVfs, webStorage } from "hither"

const PATH = "/preferences.json"
const DEFAULTS = { theme: "light", showHelp: true }
// localStorage keeps preferences across visits; sessionStorage is used here so the example leaves nothing behind.
sessionStorage.clear()
const open = () => createVfs({ files: { [PATH]: JSON.stringify(DEFAULTS) }, overlay: webStorage(sessionStorage, "preferences-example") })

const fs = open()
const preferences = vfs => JSON.parse(vfs.read(PATH))
const update = change => fs.write(PATH, JSON.stringify({ ...preferences(fs), ...change }))

// Whoever shows a preference follows the file.
fs.watch(PATH, change => console.log("  now:", change.after))

console.log("defaults:", preferences(fs))
update({ theme: "dark" })
console.log("at the next visit:", preferences(open()))

// Setting everything back to the defaults leaves nothing stored.
update({ theme: "light" })
console.log("records kept after returning to the defaults:", sessionStorage.length)

update({ showHelp: false })
fs.reset(PATH)
console.log("after reset:", preferences(fs))
sessionStorage.clear()
