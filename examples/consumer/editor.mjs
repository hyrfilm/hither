import { createVfs } from "folio-vfs-local"

export const sizePath = "/editor/size.json"
export const welcomePath = "/notes/welcome.txt"

const defaults = {
  [sizePath]: "18",
  [welcomePath]: "Welcome to Folio.\n\nEdit this note and save it, then reload the page.\nRemove hides the original. Reset brings it back.\n\nTry changing the editor size in the terminal below.",
  "/notes/todo.txt": "Pick a title\nCollect sources\nDraft the introduction",
}

export function editor(overlay, apply) {
  const fs = createVfs(defaults, overlay)
  function refresh() {
    // Invalid settings stay editable. Always have a safe value at startup.
    const raw = fs.read(sizePath)
    let size
    try { size = JSON.parse(raw ?? defaults[sizePath]) } catch { /* invalid JSON */ }
    const valid = Number.isInteger(size) && size >= 12 && size <= 32
    apply(valid ? size : Number(defaults[sizePath]), valid)
  }
  refresh()
  return { fs, close: fs.watch(sizePath, refresh) }
}

// A tiny command grammar, no shell execution. Paths here cannot contain spaces.
export function terminal(fs, line) {
  const [cmd, path, ...words] = line.split(" ")
  switch (cmd) {
    case "ls": return fs.list(path).join("  ") || "(empty)"
    case "cat": return fs.read(path) ?? "(missing)"
    case "write": return fs.write(path, words.join(" ")) ? "saved" : "unchanged"
    case "rm": return fs.rm(path) ? "removed" : "unchanged"
    case "reset": return fs.reset(path) ? "reset" : "unchanged"
    default: throw new Error("Use ls, cat, write, rm or reset")
  }
}
