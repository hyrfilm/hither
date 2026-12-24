import { webStorage } from "folio-vfs-local"
import { editor, terminal, welcomePath } from "../consumer/editor.mjs"

const $ = id => document.getElementById(id)
const path = $("path")
const body = $("body")
const tree = $("tree")
const log = $("log")

const { fs } = editor(webStorage(localStorage, "folio-demo"), (size, valid) => {
  body.style.fontSize = size + "px"
  $("warning").hidden = valid
})

function print(line) {
  log.textContent += "\n" + line
  log.scrollTop = log.scrollHeight
}

function render(dir = "/", depth = 0) {
  if (!depth) tree.replaceChildren()
  for (const name of fs.list(dir)) {
    const folder = name.endsWith("/")
    const row = document.createElement(folder ? "div" : "button")
    row.textContent = name
    row.style.paddingLeft = 8 + depth * 14 + "px"
    tree.append(row)
    if (folder) render(dir + name, depth + 1)
    else {
      if (dir + name === path.value) row.setAttribute("aria-current", "true")
      row.onclick = () => open(dir + name)
    }
  }
}

function open(target) {
  const text = fs.read(target)
  path.value = target
  body.value = text ?? ""
  $("result").textContent = text === undefined ? "Missing file" : "Opened"
  render()
}

function attempt(task) {
  try { task() } catch (error) {
    $("result").textContent = "Failed"
    print(error.message)
  }
}

fs.watch("/", ({ kind, path: file, after }) => {
  print(kind + "  " + file)
  if (file === path.value) body.value = after ?? ""
  render()
})

open(welcomePath)
$("load").onclick = () => attempt(() => open(path.value))
for (const [id, mutate] of [
  ["save", () => fs.write(path.value, body.value)],
  ["remove", () => fs.rm(path.value)],
  ["reset", () => fs.reset(path.value)],
]) {
  $(id).onclick = () => attempt(() => {
    const changed = mutate()
    open(path.value)
    $("result").textContent = changed ? "Done" : "Unchanged"
  })
}

document.querySelector("form").onsubmit = event => {
  event.preventDefault()
  const line = $("command").value
  print("$ " + line)
  attempt(() => print(terminal(fs, line)))
  $("command").select()
}
