import test from "node:test"
import assert from "node:assert/strict"
import { asStorage, createVfs, routed } from "hither"

const files = { "/a": "bundled" }

// A Map that holds a limited number of characters, as a storage area holds a limited number of bytes.
class SmallMap extends Map {
  room = Infinity
  set(path, value) {
    if (path.length + (value ?? "").length > this.room) throw new Error("full")
    return super.set(path, value)
  }
}

// An overlay that has stopped accepting changes, as storage does when access is denied.
class LockedMap extends Map {
  locked = false
  set(path, value) {
    if (this.locked) throw new Error("locked")
    return super.set(path, value)
  }
  delete(path) {
    if (this.locked) throw new Error("locked")
    return super.delete(path)
  }
}

test("edits are kept in the overlay the caller passes, so a second open finds them", () => {
  const overlay = new Map()
  createVfs({ files, overlay }).write("/a", "mine")
  assert.equal(createVfs({ files, overlay }).read("/a"), "mine")
})

test("a removed bundled file stays removed on the next open", () => {
  const overlay = new Map()
  createVfs({ files, overlay }).rm("/a")
  assert.equal(createVfs({ files, overlay }).read("/a"), undefined)
})

test("without an overlay, edits last as long as the handle", () => {
  createVfs({ files }).write("/a", "mine")
  assert.equal(createVfs({ files }).read("/a"), "bundled")
})

test("the overlay holds only what differs from the bundle", () => {
  const overlay = new Map()
  const fs = createVfs({ files: { "/a": "bundled", "/b": "bundled" }, overlay })
  fs.write("/a", "mine")
  fs.rm("/b")
  fs.write("/c", "new")
  assert.deepEqual([...overlay], [["/a", "mine"], ["/b", null], ["/c", "new"]])
})

for (const [name, act] of [
  ["write", fs => fs.write("/a", "too long to fit")],
  ["new file", fs => fs.write("/new/file", "too long to fit")],
]) {
  test(`a ${name} the overlay has no room for changes nothing`, () => {
    const overlay = new SmallMap()
    const fs = createVfs({ files, overlay })
    const heard = []
    fs.watch("/", change => heard.push(change))
    overlay.room = 4
    assert.throws(() => act(fs), { message: "full" })
    assert.deepEqual([fs.read("/a"), fs.list("/"), heard], ["bundled", [{ name: "a", kind: "file", path: "/a" }], []])
  })
}

for (const [name, act] of [
  ["removal", fs => fs.rm("/a")],
  ["reset", fs => fs.reset("/mine")],
]) {
  test(`a ${name} the overlay refuses changes nothing`, () => {
    const overlay = new LockedMap()
    const fs = createVfs({ files, overlay })
    fs.write("/mine", "kept")
    const heard = []
    fs.watch("/", change => heard.push(change))
    overlay.locked = true
    assert.throws(() => act(fs), { message: "locked" })
    assert.deepEqual([fs.read("/a"), fs.read("/mine"), heard], ["bundled", "kept", []])
  })
}

test("a write that failed can be made again once there is room", () => {
  const overlay = new SmallMap()
  const fs = createVfs({ files, overlay })
  overlay.room = 4
  assert.throws(() => fs.write("/a", "too long to fit"))
  overlay.room = Infinity
  assert.equal(fs.write("/a", "too long to fit"), true)
})

test("an edit outlives a newer bundle", () => {
  const overlay = new Map()
  createVfs({ files: { "/a": "v1" }, overlay }).write("/a", "mine")
  assert.equal(createVfs({ files: { "/a": "v2" }, overlay }).read("/a"), "mine")
})

test("a file the user set back to the bundled text follows a newer bundle", () => {
  const overlay = new Map()
  const fs = createVfs({ files: { "/a": "v1" }, overlay })
  fs.write("/a", "mine")
  fs.write("/a", "v1")
  assert.equal(createVfs({ files: { "/a": "v2" }, overlay }).read("/a"), "v2")
})

test("a saved file where a newer bundle has a directory stops the open and names the path", () => {
  const overlay = new Map()
  createVfs({ overlay }).write("/a", "mine")
  assert.throws(() => createVfs({ files: { "/a/b": "bundled" }, overlay }), { code: "EISDIR", message: /\/a$/ })
})

test("removing the conflicting record from the overlay lets the filesystem open again", () => {
  const overlay = new Map()
  createVfs({ overlay }).write("/a", "mine")
  overlay.delete("/a")
  assert.equal(createVfs({ files: { "/a/b": "bundled" }, overlay }).read("/a/b"), "bundled")
})

test("wrapping the overlay lets a caller refuse a write before it is stored", () => {
  const kept = new Map()
  const overlay = {
    entries: () => kept.entries(),
    delete: path => kept.delete(path),
    set(path, value) {
      if (path.startsWith("/settings/") && value !== null) JSON.parse(value)
      kept.set(path, value)
    },
  }
  const fs = createVfs({ files: { "/settings/size.json": "18" }, overlay })
  assert.throws(() => fs.write("/settings/size.json", "{"), SyntaxError)
  assert.equal(fs.read("/settings/size.json"), "18")
})

test("routed keeps a route's file, and what is below a route's directory, apart from the rest", () => {
  const [tab, drafts, rest] = [new Map(), new Map(), new Map()]
  const fs = createVfs({ overlay: routed({ "/app/document.json": tab, "/drafts/": drafts }, rest) })
  fs.write("/app/document.json", "working copy")
  fs.write("/app/document.json.bak", "a neighbour with the same start")
  fs.write("/drafts/one/notes", "draft")
  fs.write("/draftsman", "another neighbour")
  assert.deepEqual([...tab.keys()], ["/app/document.json"])
  assert.deepEqual([...drafts.keys()], ["/drafts/one/notes"])
  assert.deepEqual([...rest.keys()], ["/app/document.json.bak", "/draftsman"])
})

test("routed opens again with every route's edits, and removes from where it stored", () => {
  const [tab, rest] = [new Map(), new Map()]
  const overlay = () => routed({ "/document": tab }, rest)
  const first = createVfs({ files, overlay: overlay() })
  first.write("/document", "working copy")
  first.write("/a", "mine")
  const second = createVfs({ files, overlay: overlay() })
  assert.deepEqual([second.read("/document"), second.read("/a")], ["working copy", "mine"])
  second.rm("/document")
  second.reset("/a")
  assert.deepEqual([tab.size, rest.size], [0, 0])
})

test("a record saved before its path was routed elsewhere does not come back over newer work", () => {
  const [tab, rest] = [new Map(), new Map()]
  createVfs({ overlay: rest }).write("/document", "old")
  const open = () => createVfs({ overlay: routed({ "/document": tab }, rest) })
  open().write("/document", "new work")
  assert.equal(open().read("/document"), "new work")
  open().rm("/document")
  assert.equal(open().read("/document"), undefined)
})

test("one overlay behind two routes gives each record once", () => {
  const [shared, rest] = [new Map(), new Map()]
  const overlay = routed({ "/a": shared, "/b": shared }, rest)
  const fs = createVfs({ overlay })
  fs.write("/a/x", "1")
  fs.write("/b/y", "2")
  assert.deepEqual([...overlay.entries()], [["/a/x", "1"], ["/b/y", "2"]])
})

test("the longest route wins where one lies inside another", () => {
  const [outer, inner, rest] = [new Map(), new Map(), new Map()]
  const fs = createVfs({ overlay: routed({ "/a": outer, "/a/b": inner }, rest) })
  fs.write("/a/x", "")
  fs.write("/a/b/y", "")
  assert.deepEqual([[...outer.keys()], [...inner.keys()], rest.size], [["/a/x"], ["/a/b/y"], 0])
})

test("asStorage reads, writes and removes files by path, with null for a file that is not there", () => {
  const fs = createVfs({ files })
  const storage = asStorage(fs)
  assert.deepEqual([storage.getItem("/a"), storage.getItem("/store.json")], ["bundled", null])
  storage.setItem("/store.json", "{}")
  assert.deepEqual([fs.read("/store.json"), storage.getItem("/store.json")], ["{}", "{}"])
  storage.removeItem("/store.json")
  assert.deepEqual([fs.read("/store.json"), storage.getItem("/store.json")], [undefined, null])
})
