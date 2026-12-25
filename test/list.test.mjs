import test from "node:test"
import assert from "node:assert/strict"
import { createVfs } from "hither"

const file = name => ({ name, kind: "file" })
const directory = name => ({ name, kind: "directory" })

test("list returns the files and directories in a directory, sorted by name", () => {
  const fs = createVfs({ files: { "/a/x": "", "/a.txt": "", "/a-1": "", "/b": "" } })
  assert.deepEqual(fs.list("/"), [directory("a"), file("a-1"), file("a.txt"), file("b")])
})

test("list shows only what is directly inside", () => {
  const fs = createVfs({ files: { "/a/b/c": "", "/a/d": "" } })
  assert.deepEqual(fs.list("/a"), [directory("b"), file("d")])
})

test("list defaults to the root", () => {
  const fs = createVfs({ files: { "/a": "" } })
  assert.deepEqual(fs.list(), fs.list("/"))
})

test("a trailing slash names the same directory", () => {
  const fs = createVfs({ files: { "/a/b": "" } })
  assert.deepEqual(fs.list("/a/"), fs.list("/a"))
})

test("a directory nobody has put a file in lists as empty", () => {
  assert.deepEqual(createVfs().list("/songs"), [])
})

test("a bundled directory leaves the listing when its last file is removed", () => {
  const fs = createVfs({ files: { "/a/only": "x" } })
  fs.rm("/a/only")
  assert.deepEqual([fs.list("/"), fs.list("/a")], [[], []])
})

test("a user's directory leaves the listing when its last file is removed", () => {
  const fs = createVfs()
  fs.write("/a/only", "x")
  fs.rm("/a/only")
  assert.deepEqual(fs.list("/"), [])
})

test("a removed bundled file lists as empty, not as a file", () => {
  const fs = createVfs({ files: { "/a": "x" } })
  fs.rm("/a")
  assert.deepEqual(fs.list("/a"), [])
})

test("listing a file is refused", () => {
  assert.throws(() => createVfs({ files: { "/a": "x" } }).list("/a"), { code: "ENOTDIR" })
})

test("a listing is the caller's own copy", () => {
  const fs = createVfs({ files: { "/a": "" } })
  fs.list().pop()
  assert.equal(fs.list().length, 1)
})

test("a removal of a file the bundle no longer ships hides nothing and holds no place", () => {
  const overlay = new Map()
  createVfs({ files: { "/gone/x": "old" }, overlay }).rm("/gone/x")
  const fs = createVfs({ overlay })
  assert.deepEqual(fs.list("/"), [])
  fs.write("/gone/x/y", "new")
  assert.equal(fs.read("/gone/x/y"), "new")
})
