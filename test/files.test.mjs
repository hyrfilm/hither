import test from "node:test"
import assert from "node:assert/strict"
import { createVfs } from "hither"

const files = { "/notes/a.txt": "bundled a", "/notes/b.txt": "bundled b" }
const coded = code => ({ code })

test("read returns a bundled file's text", () => {
  assert.equal(createVfs({ files }).read("/notes/a.txt"), "bundled a")
})

test("read returns undefined for a file that isn't there", () => {
  assert.equal(createVfs({ files }).read("/notes/missing.txt"), undefined)
})

test("an empty file is still a file", () => {
  const fs = createVfs()
  fs.write("/empty", "")
  assert.equal(fs.read("/empty"), "")
})

test("write creates a file along with its directories", () => {
  const fs = createVfs()
  assert.equal(fs.write("/deep/er/file", "new"), true)
  assert.equal(fs.read("/deep/er/file"), "new")
})

test("write replaces a bundled file's text", () => {
  const fs = createVfs({ files })
  fs.write("/notes/a.txt", "mine")
  assert.equal(fs.read("/notes/a.txt"), "mine")
})

test("write returns false when the text is already there", () => {
  assert.equal(createVfs({ files }).write("/notes/a.txt", "bundled a"), false)
})

test("writing the bundled text back drops the user's edit", () => {
  const overlay = new Map()
  const fs = createVfs({ files, overlay })
  fs.write("/notes/a.txt", "mine")
  fs.write("/notes/a.txt", "bundled a")
  assert.equal(overlay.size, 0)
})

test("rm hides a bundled file", () => {
  const fs = createVfs({ files })
  assert.equal(fs.rm("/notes/a.txt"), true)
  assert.equal(fs.read("/notes/a.txt"), undefined)
})

test("rm removes a file the user made", () => {
  const overlay = new Map()
  const fs = createVfs({ overlay })
  fs.write("/mine", "x")
  fs.rm("/mine")
  assert.deepEqual([fs.read("/mine"), overlay.size], [undefined, 0])
})

test("rm returns false when there is no such file", () => {
  assert.equal(createVfs({ files }).rm("/notes/missing.txt"), false)
})

test("reset shows a removed bundled file again", () => {
  const fs = createVfs({ files })
  fs.rm("/notes/a.txt")
  assert.equal(fs.reset("/notes/a.txt"), true)
  assert.equal(fs.read("/notes/a.txt"), "bundled a")
})

test("reset drops an edit to a bundled file", () => {
  const fs = createVfs({ files })
  fs.write("/notes/a.txt", "mine")
  fs.reset("/notes/a.txt")
  assert.equal(fs.read("/notes/a.txt"), "bundled a")
})

test("reset removes a file only the user made", () => {
  const fs = createVfs({ files })
  fs.write("/notes/mine.txt", "x")
  fs.reset("/notes/mine.txt")
  assert.equal(fs.read("/notes/mine.txt"), undefined)
})

test("reset returns false when the user changed nothing there", () => {
  assert.equal(createVfs({ files }).reset("/notes"), false)
})

test("reset of a directory brings back every bundled file below it", () => {
  const fs = createVfs({ files })
  fs.write("/notes/a.txt", "mine")
  fs.rm("/notes/b.txt")
  fs.write("/notes/deep/mine.txt", "x")
  assert.equal(fs.reset("/notes"), true)
  assert.deepEqual(
    ["/notes/a.txt", "/notes/b.txt", "/notes/deep/mine.txt"].map(fs.read),
    ["bundled a", "bundled b", undefined],
  )
})

test("reset of a directory leaves its neighbours alone", () => {
  const fs = createVfs({ files })
  fs.write("/notes-old/a.txt", "kept")
  fs.write("/notes/a.txt", "mine")
  fs.reset("/notes")
  assert.equal(fs.read("/notes-old/a.txt"), "kept")
})

test("the bundled files are copied when the filesystem opens", () => {
  const bundle = { "/a": "then" }
  const fs = createVfs({ files: bundle })
  bundle["/a"] = "later"
  assert.equal(fs.read("/a"), "then")
})

test("file contents must be text", () => {
  const fs = createVfs()
  for (const value of [undefined, null, 1, {}, ["text"]]) assert.throws(() => fs.write("/x", value), coded("EINVAL"))
})

test("a file cannot be written, read or removed where a directory is", () => {
  const fs = createVfs({ files })
  for (const act of [() => fs.write("/notes", "x"), () => fs.read("/notes"), () => fs.rm("/notes")]) {
    assert.throws(act, coded("EISDIR"))
  }
})

test("nothing can be stored below a file", () => {
  const fs = createVfs({ files })
  assert.throws(() => fs.write("/notes/a.txt/below", "x"), coded("ENOTDIR"))
})

test("a removed bundled file keeps its place", () => {
  const fs = createVfs({ files })
  fs.rm("/notes/a.txt")
  assert.throws(() => fs.write("/notes/a.txt/below", "x"), coded("ENOTDIR"))
})

test("two bundled paths that name one file are refused", () => {
  assert.throws(() => createVfs({ files: { "/a": "1", "//a": "2" } }), coded("EEXIST"))
})

test("a bundle with a file where it also has a directory is refused", () => {
  assert.throws(() => createVfs({ files: { "/a": "1", "/a/b": "2" } }), coded("ENOTDIR"))
})

test("a path is free for a file again once the user's directory there has emptied", () => {
  const fs = createVfs()
  fs.write("/a/only", "x")
  fs.rm("/a/only")
  fs.write("/a", "now a file")
  assert.equal(fs.read("/a"), "now a file")
})
