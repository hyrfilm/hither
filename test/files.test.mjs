import test from "node:test"
import assert from "node:assert/strict"
import { createVfs } from "folio-vfs-local"

test("default memory is private, reusable memory survives reopen and base is snapshotted", () => {
  const base = { "/a": "", "/b": "B" }
  const edits = new Map()
  const fs = createVfs(base, edits)
  base["/b"] = "changed"
  assert.equal(fs.read("/b"), "B")
  assert.equal(fs.read("/a"), "")
  assert.equal(fs.read("/missing"), undefined)
  assert.equal(fs.write("/a", "new"), true)
  assert.equal(createVfs(base, edits).read("/a"), "new")
  assert.equal(createVfs(base).read("/a"), "")
  assert.equal(fs.write("/a", ""), true)
  assert.equal(edits.size, 0)
  assert.equal(fs.reset("/a"), false)
  fs.rm("/b")
  assert.equal(base["/b"], "changed")
  assert.equal(fs.reset("/b"), true)
  assert.equal(fs.read("/b"), "B")
})

test("normalize lexically, case and whitespace matter, lists sort by code unit", () => {
  const fs = createVfs()
  const names = ["__proto__", "constructor", "toString", "10", "2", " x ", "X", "x", "ä", "é", "é", "🙂", "%2e%2e"]
  for (const name of names) fs.write(`//here/./tmp/..//${name}`, name)
  assert.deepEqual(fs.list("/here//."), [" x ", "%2e%2e", "10", "2", "X", "__proto__", "constructor", "é", "toString", "x", "ä", "é", "🙂"])
  for (const name of names) assert.equal(fs.read("/here/" + name), name)
  assert.deepEqual(fs.list("/here/../"), ["here/"])
  assert.deepEqual(fs.list("/absent"), [])
  const listing = fs.list("/")
  listing.pop()
  assert.deepEqual(fs.list("///"), ["here/"])
  assert.equal(fs.read("/here/x/../X"), "X")
})

test("malformed paths and above-root traversal fail at every boundary", () => {
  const fs = createVfs()
  for (const p of [null, 1, [], "", "a", ".", " /x", "/..", "/a/../../x", "/a\\b", "/a\0", "/x\ny", "/a\u007f"]) {
    for (const op of [fs.read, fs.list, fs.rm, fs.reset, x => fs.write(x, "ok"), x => fs.watch(x, () => {})])
      assert.throws(() => op(p), TypeError)
    assert.throws(() => createVfs({ [p]: "" }), TypeError)
  }
  for (const path of ["/", "//", "/a/", "/a/.", "/a/b/..", "/a/.."]) {
    for (const op of [fs.read, fs.rm, fs.reset, x => fs.write(x, "ok")])
      assert.throws(() => op(path), TypeError)
  }
  assert.deepEqual(fs.list(), [])
})

test("payload and base validation rejects coercion, aliases and collisions in both orders", () => {
  const fs = createVfs()
  for (const v of [undefined, null, {}, 1, false, ["str"]]) {
    assert.throws(() => fs.write("/x", v), TypeError)
    assert.throws(() => createVfs({ "/x": v }), TypeError)
    if (v !== null) assert.throws(() => createVfs({}, new Map([["/x", v]])), TypeError)
  }
  for (const base of [[], new Map(), 12, null]) assert.throws(() => createVfs(base), TypeError)
  for (const base of [{ "/x": "", "//x": "" }, { "/x/y": "", "/x": "" }, { "/x": "", "/x/y": "" }])
    assert.throws(() => createVfs(base), RangeError)
  assert.equal(createVfs(Object.assign(Object.create(null), { "/x": "ok" })).read("/x"), "ok")
})

test("bundled file slots stay reserved when hidden, only unneeded user directories vanish", () => {
  const edits = new Map()
  const base = { "/a/b": "bundle" }
  const fs = createVfs(base, edits)
  for (const target of ["/a", "/a/b/c"]) {
    for (const op of [fs.read, fs.reset, fs.rm, x => fs.write(x, "hi")])
      assert.throws(() => op(target), RangeError)
  }
  assert.throws(() => fs.list("/a/b"), RangeError)
  assert.equal(fs.rm("/a/b"), true)
  assert.deepEqual(fs.list(), ["a/"])
  assert.deepEqual(fs.list("/a"), [])
  assert.throws(() => fs.write("/a/b/c", "x"), RangeError)
  assert.throws(() => fs.write("/a", "x"), RangeError)
  assert.deepEqual(createVfs(base, edits).list(), ["a/"])
  fs.write("/u/v/a", "a")
  fs.write("/u/v/b", "b")
  fs.rm("/u/v/b")
  assert.deepEqual(fs.list("/u/v"), ["a"])
  fs.reset("/u/v/a")
  assert.deepEqual(fs.list(), ["a/"])
  fs.write("/u", "back")
  assert.deepEqual(fs.list(), ["a/", "u"])
  assert.equal(fs.reset("/a/b"), true)
  assert.deepEqual(fs.list("/a"), ["b"])
})
