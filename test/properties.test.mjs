import test from "node:test"
import assert from "node:assert/strict"
import fc from "fast-check"
import { createVfs } from "hither"

const segment = fc.oneof(fc.stringMatching(/^[a-z0-9][a-z0-9._-]{0,7}$/), fc.constantFrom("...", "a ", "__proto__", "length", "😀", "a:b", "é", "!"))
const segments = fc.array(segment, { minLength: 1, maxLength: 6 })
const anyText = fc.oneof(fc.string(), fc.constantFrom("", "-", "=", "null", "\n\0", "\ud800"))

test("however a path is spelled, it names one file", () => {
  fc.assert(fc.property(segments, anyText, (names, text) => {
    const fs = createVfs()
    fs.write("//./" + names.join("/detour/..//"), text)
    assert.equal(fs.read("/" + names.join("/")), text)
  }), { numRuns: 300 })
})

test("a file and something below it cannot both be stored, in either order", () => {
  fc.assert(fc.property(segments, segment, fc.boolean(), (names, child, fileFirst) => {
    const file = "/" + names.join("/")
    const below = `${file}/${child}`
    const [first, second] = fileFirst ? [file, below] : [below, file]
    const overlay = new Map()
    const fs = createVfs({ overlay })
    fs.write(first, "kept")
    assert.throws(() => fs.write(second, "refused"), RangeError)
    assert.deepEqual([...overlay], [[first, "kept"]])
  }), { numRuns: 200 })
})

// The model is a flat map from path to visible text. It knows nothing of trees, edits or removals.
const BUNDLED = { "/a/x": "x", "/a/b/y": "", "/aa/x": "x" }
const PATHS = ["/a/x", "/a/xy", "/a/b/y", "/a/b/z", "/aa/x", "/c/x", "/z"]
const DIRECTORIES = ["/", "/a", "/a/b", "/aa", "/c"]
const step = fc.oneof(
  fc.record({ kind: fc.constant("write"), path: fc.constantFrom(...PATHS), text: fc.constantFrom("x", "y", "", "-") }),
  fc.record({ kind: fc.constant("rm"), path: fc.constantFrom(...PATHS) }),
  fc.record({ kind: fc.constant("reset"), path: fc.constantFrom(...PATHS, ...DIRECTORIES) }),
  fc.record({ kind: fc.constant("reopen") }),
)

const within = (path, scope) => scope === "/" || path === scope || path.startsWith(scope + "/")

// What `list` should say about a directory, worked out from the flat model alone.
function listing(model, directory) {
  const prefix = directory === "/" ? "/" : directory + "/"
  const kinds = new Map()
  for (const path of model.keys()) {
    if (!path.startsWith(prefix)) continue
    const [name, ...rest] = path.slice(prefix.length).split("/")
    kinds.set(name, rest.length ? "directory" : "file")
  }
  return [...kinds].map(([name, kind]) => ({ name, kind, path: prefix + name })).sort((a, b) => (a.name < b.name ? -1 : 1))
}

test("any history of writes, removals, resets and reopens agrees with a flat model", () => {
  fc.assert(fc.property(fc.array(step, { minLength: 1, maxLength: 60 }), steps => {
    const overlay = new Map()
    const model = new Map(Object.entries(BUNDLED))
    const heard = []
    const open = () => {
      const fs = createVfs({ files: BUNDLED, overlay })
      fs.watch("/", change => heard.push(change))
      return fs
    }
    let fs = open()
    for (const { kind, path, text } of steps) {
      if (kind === "reopen") {
        fs = open()
      } else {
        // A directory reset goes through its files in path order.
        const touched = kind === "reset" ? PATHS.filter(file => within(file, path)).sort() : [path]
        const expected = []
        for (const file of touched) {
          const before = model.get(file)
          const after = kind === "write" ? text : kind === "rm" ? undefined : BUNDLED[file]
          if (after === undefined) model.delete(file)
          else model.set(file, after)
          if (before !== after) expected.push({ kind, path: file, before, after })
        }
        const changed = kind === "write" ? fs.write(path, text) : fs[kind](path)
        assert.equal(changed, expected.length > 0)
        assert.deepEqual(heard.splice(0), expected)
      }
      for (const file of PATHS) assert.equal(fs.read(file), model.get(file))
      for (const directory of DIRECTORIES) assert.deepEqual(fs.list(directory), listing(model, directory))
    }
  }), { numRuns: 300 })
})
