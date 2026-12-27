// Ship a set of templates. Let a user edit, hide or add to them.
// Run with node examples/bundled.mjs
import { createVfs } from "hither"

const templates = {
  "/templates/letter.txt": "Dear reader,",
  "/templates/note.txt": "Remember to",
}
const fs = createVfs({ files: templates })

function showTemplates() {
  for (const { name, path } of fs.list("/templates")) {
    const text = fs.read(path)
    const source = text === templates[path] ? "bundled" : "custom"
    console.log(name, source, text)
  }
}

fs.write("/templates/letter.txt", "Hello,")
fs.write("/templates/invitation.txt", "Please join us")
showTemplates()

fs.rm("/templates/note.txt")
console.log("After removal", fs.read("/templates/note.txt")) // undefined

fs.reset("/templates/note.txt")
console.log("After reset", fs.read("/templates/note.txt")) // "Remember to"

// Resetting the entire directory also drops the user's invitation.
fs.reset("/templates")
showTemplates()
