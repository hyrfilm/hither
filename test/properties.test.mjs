import fc from "fast-check"
import { expect, test } from "vitest"
import { createVfs, webStorage } from "hither"

const segment = fc.oneof(
  fc.stringMatching(/^[a-z0-9][a-z0-9._-]{0,7}$/),
  fc.constantFrom("...", "a ", "__proto__", "length", "😀", "a:b", "é", "!"),
)
const segments = fc.array(segment, { minLength: 1, maxLength: 6 })
const text = fc.oneof(fc.string(), fc.constantFrom("", "x", "-", "=", "null", "\n\0", "\ud800"))

test("different spellings of one path share a file, an overlay record and a watch", () => {
  fc.assert(fc.property(segments, text, (names, value) => {
    const path = "/" + names.join("/")
    const alias = "//./" + names.join("/detour/..//")
    const overlay = new Map()
    const fs = createVfs({ overlay })
    const heard = []
    fs.watch(path, change => heard.push(change))

    expect(fs.write(alias, value)).toBe(true)
    expect(fs.write(path, value)).toBe(false)
    expect(fs.read(path)).toBe(value)
    expect([...overlay]).toEqual([[path, value]])
    expect(heard).toStrictEqual([{ kind: "write", path, before: undefined, after: value }])
  }), { numRuns: 300 })
})

test("a file and a descendant cannot both be stored, in either order", () => {
  fc.assert(fc.property(segments, segment, fc.boolean(), (names, child, fileFirst) => {
    const file = "/" + names.join("/")
    const below = file + "/" + child
    const [first, second] = fileFirst ? [file, below] : [below, file]
    const overlay = new Map()
    const fs = createVfs({ overlay })
    fs.write(first, "kept")

    expect(() => fs.write(second, "refused")).toThrowError(
      expect.objectContaining({ code: fileFirst ? "ENOTDIR" : "EISDIR" }),
    )
    expect([...overlay]).toEqual([[first, "kept"]])
    expect(createVfs({ overlay }).read(first)).toBe("kept")
  }), { numRuns: 200 })
})

// Reuse a small set of paths so edits collide, including neighbours with the same prefix.
const files = { "/notes/a": "x", "/notes/drafts/b": "", "/notes-old/a": "x" }
const paths = ["/notes/a", "/notes/ab", "/notes/drafts/b", "/notes/drafts/c", "/notes-old/a", "/other/a", "/z"]
const directories = ["/", "/notes", "/notes/drafts", "/notes-old", "/other"]
const step = fc.oneof(
  fc.record({ kind: fc.constant("write"), path: fc.constantFrom(...paths), text }),
  fc.record({ kind: fc.constant("rm"), path: fc.constantFrom(...paths) }),
  fc.record({ kind: fc.constant("reset"), path: fc.constantFrom(...paths, ...directories) }),
  fc.constant({ kind: "reopen" }),
)

// Our model keeps only visible text. A reset puts back what the bundle supplied.
function apply(model, { kind, path, text }) {
  const targets = kind === "reset"
    ? paths.filter(file => path === "/" || file === path || file.startsWith(path + "/")).sort()
    : [path]
  const changes = []
  for (const file of targets) {
    const before = model.get(file)
    const after = kind === "write" ? text : kind === "rm" ? undefined : files[file]
    if (before === after) continue
    if (after === undefined) model.delete(file)
    else model.set(file, after)
    changes.push({ kind, path: file, before, after })
  }
  return changes
}

// Infer direct children from the visible paths without building a tree.
function listing(model, directory) {
  const prefix = directory === "/" ? "/" : directory + "/"
  const children = new Map()
  for (const file of model.keys()) {
    if (!file.startsWith(prefix)) continue
    const [name, ...rest] = file.slice(prefix.length).split("/")
    children.set(name, rest.length ? "directory" : "file")
  }
  return [...children.keys()].sort().map(name => ({ name, kind: children.get(name), path: prefix + name }))
}

function checkHistory(steps, overlay) {
  const model = new Map(Object.entries(files))
  const all = []
  const notes = []
  function open() {
    const fs = createVfs({ files, overlay })
    fs.watch("/", change => all.push(change))
    fs.watch("/notes", change => notes.push(change))
    return fs
  }

  let fs = open()
  for (const step of [...steps, { kind: "reopen" }]) {
    const { kind, path, text } = step
    const changes = kind === "reopen" ? [] : apply(model, step)
    if (kind === "reopen") {
      fs = open()
    } else {
      const changed = kind === "write" ? fs.write(path, text) : fs[kind](path)
      expect(changed).toBe(changes.length > 0)
    }
    expect(all.splice(0)).toStrictEqual(changes)
    expect(notes.splice(0)).toStrictEqual(changes.filter(change => change.path.startsWith("/notes/")))
    expect(paths.map(fs.read)).toStrictEqual(paths.map(path => model.get(path)))
    expect(directories.map(fs.list)).toStrictEqual(directories.map(dir => listing(model, dir)))

    // Only differences from the bundle are stored. A missing bundled file leaves a null marker.
    const edits = new Map()
    for (const file of paths) {
      if (model.get(file) !== files[file]) edits.set(file, model.get(file) ?? null)
    }
    expect(new Map(overlay.entries())).toStrictEqual(edits)
  }
}

test("writes, removals, resets and reopens agree with a flat model after every step", () => {
  const browser = typeof window !== "undefined"
  const overlay = browser ? webStorage(sessionStorage, "hither-history") : new Map()
  const history = fc.array(step, { minLength: 1, maxLength: 60, size: "max" })
  const property = fc.property(history, steps => checkHistory(steps, overlay)).afterEach(() => {
    // Isolate each generated run without clearing anyone else's browser storage.
    for (const [path] of [...overlay.entries()]) overlay.delete(path)
  })
  fc.assert(property, { numRuns: browser ? 50 : 300 })
})
