// Save a whole document on each edit. Measure serialization and storage separately.
// Run with node --experimental-webstorage examples/store.mjs
import { createVfs, webStorage } from "hither"

const path = "/draft.json"
const overlay = webStorage(sessionStorage, "hither-example-store")
const open = () => createVfs({ overlay })
const fs = open()

// About 235,000 characters of JSON.
const draft = { version: 1, values: {} }
for (let i = 0; i < 7560; i++) {
  const key = `group${i % 9}/item${Math.floor(i / 9)}/cell${i % 13}:${i}`
  draft.values[key] = i % 128
}
const keys = Object.keys(draft.values)

// Return the average time per edit in this environment.
function measure(saves) {
  let serializing = 0
  let storing = 0
  for (let i = 0; i < saves; i++) {
    draft.values[keys[i % keys.length]]++
    const start = performance.now()
    const text = JSON.stringify(draft)
    const serialized = performance.now()
    const changed = fs.write(path, text)
    storing += performance.now() - serialized
    serializing += serialized - start
    if (!changed) throw new Error("Expected every edit to change the document")
  }
  return `${(serializing / saves).toFixed(2)} ms to serialize + ${(storing / saves).toFixed(2)} ms to store`
}

// Only reset this example's namespace, leaving other session data alone.
fs.reset("/")
try {
  fs.write(path, JSON.stringify(draft))
  measure(20) // Warm up.
  console.log("Document length", fs.read(path).length)
  console.log("One document", measure(200))

  for (let i = 0; i < 10; i++) fs.write(`/copies/${i}.json`, fs.read(path))
  console.log("With ten more documents", measure(200))

  const loaded = JSON.parse(open().read(path))
  if (JSON.stringify(loaded) !== JSON.stringify(draft)) throw new Error("Reopened document differs")
  console.log("Reopened the saved document")
} finally {
  fs.reset("/")
}
