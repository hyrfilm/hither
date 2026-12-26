// Use 3: content that ships with the app, with the user's own files beside it.
// Run: node examples/bundled.mjs
import { createVfs } from "hither"

// In a bundler this record comes from the files themselves, for example Vite's
// import.meta.glob("./recipes/*.txt", { eager: true, query: "?raw", import: "default" }).
const bundled = {
  "/recipes/arpeggio.txt": "up, up, down",
  "/recipes/shuffle.txt": "swap neighbours",
  "/recipes/thin-out.txt": "drop every third",
}
const fs = createVfs({ files: bundled })
const names = () => fs.list("/recipes").map(entry => entry.name).join(", ")
// A file is the user's own, or changed by the user, when it differs from what was bundled.
const changed = path => fs.read(path) !== bundled[path]

console.log("bundled:           ", names())

fs.write("/recipes/my-own.txt", "something new")
console.log("with a user's file:", names())

fs.write("/recipes/shuffle.txt", "swap every pair")
console.log("shuffle changed by the user?", changed("/recipes/shuffle.txt"), "| arpeggio?", changed("/recipes/arpeggio.txt"))

fs.rm("/recipes/thin-out.txt")
console.log("a bundled one removed:", names())

fs.reset("/recipes/thin-out.txt")
console.log("and brought back:  ", names())

fs.reset("/recipes")
console.log("everything reset:  ", names(), "| shuffle reads:", fs.read("/recipes/shuffle.txt"))
