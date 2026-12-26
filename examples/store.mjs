// Use 1: keep an app's whole document, saved in full on every change.
// Run: node examples/store.mjs   (or open it in a browser)
import { createVfs, webStorage } from "hither"

// sessionStorage keeps a working copy per tab; localStorage keeps it across visits; leave `overlay` out for memory only.
sessionStorage.clear()
const open = () => createVfs({ overlay: webStorage(sessionStorage, "store-example") })
const fs = open()

const PATH = "/session/document.json"
const save = document => fs.write(PATH, JSON.stringify(document))
const load = vfs => JSON.parse(vfs.read(PATH))

// A document of 7,560 numbers, about 230,000 characters as JSON.
const VALUES = 7560
const document = { version: 1, values: {} }
for (let index = 0; index < VALUES; index++) document.values[`track${index % 9}/step${Math.floor(index / 9)}/slot${index % 13}:${index}`] = index % 128
const keys = Object.keys(document.values)

// Change one number and save the whole document, many times over.
function measure(saves) {
  let serializing = 0
  let storing = 0
  for (let edit = 0; edit < saves; edit++) {
    document.values[keys[edit % VALUES]] = edit % 128
    const start = performance.now()
    const text = JSON.stringify(document)
    const serialized = performance.now()
    fs.write(PATH, text)
    serializing += serialized - start
    storing += performance.now() - serialized
  }
  return `${(serializing / saves).toFixed(2)} ms to serialize + ${(storing / saves).toFixed(2)} ms to store`
}

const SAVES = 200
save(document)
measure(20) // warm up
console.log(`document: ${fs.read(PATH).length} characters`)
console.log(`one save, nothing else stored:      ${measure(SAVES)}`)

// The cost of a save is the size of that one file, whatever is stored beside it.
const COPIES = 10
for (let copy = 0; copy < COPIES; copy++) fs.write(`/documents/copy-${copy}.json`, fs.read(PATH))
console.log(`one save, ${COPIES} more documents stored: ${measure(SAVES)}`)

// At the next load the document is read back.
const loaded = load(open())
console.log("read back equal:", JSON.stringify(loaded) === JSON.stringify(document))
sessionStorage.clear()
