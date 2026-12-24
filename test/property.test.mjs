import test from "node:test"
import assert from "node:assert/strict"
import fc from "fast-check"
import { createVfs, webStorage } from "folio-vfs-local"
import { CapacityStorage } from "./storage.mjs"

const segment = fc.oneof(fc.stringMatching(/^[a-z0-9][a-z0-9._-]{0,7}$/),
  fc.constantFrom("...", "a ", "__proto__", "length", "😀", "a:b", "é", "é", "!"))
const parts = fc.array(segment, { minLength: 1, maxLength: 6 })
const body = fc.oneof(fc.string(), fc.constantFrom("", "null", "\n\0", "\ud800", "🔥"))

test("aliases round-trip through real serialization, siblings stay isolated and order is stable", () => {
  fc.assert(fc.property(parts, body, body, (names, a, b) => {
    const parent = "/" + names.join("/")
    const alias = "//./" + names.join("/discard/..//") + "/./"
    const area = new CapacityStorage()
    const open = () => createVfs({}, webStorage(area, "aliases"))
    const fs = open()
    fs.write(alias + "a", a)
    fs.write(parent + "/aa", b)
    const next = open()
    assert.equal(next.read(parent + "/a"), a)
    assert.equal(next.read(alias + "aa"), b)
    assert.deepEqual(next.list(alias), ["a", "aa"])
    next.rm(parent + "/a")
    assert.equal(open().read(alias + "aa"), b)
    assert.equal(open().read(alias + "a"), undefined)
    assert.throws(() => next.write(parent + "/..".repeat(names.length + 1) + "/x", ""), TypeError)
  }), { seed: 1301, numRuns: 300 })
})

test("a file and a descendant conflict in either order, even after reopening", () => {
  fc.assert(fc.property(parts, segment, body, fc.boolean(), (names, child, content, reverse) => {
    const path = "/" + names.join("/")
    const nested = path + "/" + child
    const [first, second] = reverse ? [nested, path] : [path, nested]
    const edits = new Map()
    const fs = createVfs({}, edits)
    fs.write(first, content)
    assert.throws(() => fs.write(second, ""), RangeError)
    assert.equal(createVfs({}, edits).read(first), content)
    assert.throws(() => createVfs({ [second]: "base" }, edits), RangeError)
    assert.deepEqual([...edits], [[first, content]])
  }), { seed: 1302, numRuns: 200 })
})

// Independent flat model of visible text. No knowledge of the representation
// of tombstones, topology indexes or the wire format is needed.
test("random edits, no-ops, reset and reopen agree with a flat visible-file model", () => {
  const paths = ["/a/x", "/a/xy", "/aa/x", "/b/x", "/b/y", "/z"]
  const op = fc.record({
    kind: fc.constantFrom("write", "write", "rm", "reset"),
    path: fc.constantFrom(...paths),
    text: fc.constantFrom("x", "y", "", "null"),
    reopen: fc.boolean(),
  })
  fc.assert(fc.property(fc.array(op, { minLength: 15, maxLength: 75 }), steps => {
    const area = new CapacityStorage()
    const base = { "/a/x": "x", "/aa/x": "" }
    const model = new Map(Object.entries(base))
    const events = []
    function open() {
      const fs = createVfs(base, webStorage(area, "files"))
      fs.watch("/", event => events.push(event))
      return fs
    }
    let fs = open()
    for (const { kind, path, text, reopen } of steps) {
      const before = model.get(path)
      const after = kind === "write" ? text : kind === "reset" ? base[path] : undefined
      if (after === undefined) model.delete(path)
      else model.set(path, after)
      const changed = kind === "write" ? fs.write(path, text) : fs[kind](path)
      assert.equal(changed, before !== after)
      assert.deepEqual(events.splice(0), changed ? [{ kind, path, before, after }] : [])
      if (reopen) fs = open()
      for (const name of paths) assert.equal(fs.read(name), model.get(name))
      const names = [...model.keys()]
      for (const dir of ["/a/", "/aa/", "/b/"]) {
        assert.deepEqual(fs.list(dir), names.filter(n => n.startsWith(dir)).map(n => n.slice(dir.length)).sort())
      }
      const root = ["a/", "aa/"]
      if (model.has("/z")) root.push("z")
      if (names.some(n => n.startsWith("/b/"))) root.push("b/")
      assert.deepEqual(fs.list(), root.sort())
    }
    const final = open()
    for (const name of paths) assert.equal(final.read(name), model.get(name))
  }), { seed: 1303, numRuns: 175 })
})
