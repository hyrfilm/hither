import { expect, test } from "vitest"
import { asStorage, createVfs, routed } from "hither"

const files = { "/a": "bundled" }

test("each handle gets private memory by default", () => {
  createVfs({ files }).write("/a", "mine")

  expect(createVfs({ files }).read("/a")).toBe("bundled")
})

test("a shared Map keeps new text, edits and removal markers across opens", () => {
  const files = { "/a": "bundled", "/b": "bundled", "/unchanged": "bundled" }
  const overlay = new Map()
  const fs = createVfs({ files, overlay })

  fs.write("/a", "mine")
  fs.rm("/b")
  fs.write("/c", "new")

  expect([...overlay]).toEqual([["/a", "mine"], ["/b", null], ["/c", "new"]])
  const reopened = createVfs({ files, overlay })
  expect(reopened.read("/a")).toBe("mine")
  expect(reopened.read("/b")).toBeUndefined()
  expect(reopened.read("/c")).toBe("new")
  expect(reopened.read("/unchanged")).toBe("bundled")
})

test("a newer bundle reaches untouched files and files restored to their default", () => {
  const overlay = new Map()
  const fs = createVfs({ files: { "/a": "v1", "/b": "v1", "/c": "v1" }, overlay })
  fs.write("/a", "mine")
  fs.write("/b", "mine")
  fs.write("/b", "v1")

  const next = createVfs({ files: { "/a": "v2", "/b": "v2", "/c": "v2" }, overlay })

  expect(next.read("/a")).toBe("mine")
  expect(next.read("/b")).toBe("v2")
  expect(next.read("/c")).toBe("v2")
})

test("a saved file that conflicts with a new bundled directory prevents opening until resolved", () => {
  const overlay = new Map()
  createVfs({ overlay }).write("/a", "mine")
  const open = () => createVfs({ files: { "/a/b": "bundled" }, overlay })

  expect(open).toThrow(expect.objectContaining({ code: "EISDIR", message: expect.stringContaining("/a") }))
  expect(overlay.get("/a")).toBe("mine")
  overlay.delete("/a")
  expect(open().read("/a/b")).toBe("bundled")
})

test.each([
  ["/a", "/a/b"],
  ["/a/b", "/a"],
])("a removal marker for %s does not conflict with the new bundled file %s", (oldPath, newPath) => {
  const overlay = new Map()
  createVfs({ files: { [oldPath]: "old" }, overlay }).rm(oldPath)

  const next = createVfs({ files: { [newPath]: "new" }, overlay })

  expect(next.read(newPath)).toBe("new")
  expect(overlay.get(oldPath)).toBeNull()
})

test.each([
  ["//a", "old"],
  ["/a/../b", "old"],
  ["/a/", "old"],
  ["/a", 123],
])("opening rejects a damaged overlay record at %j with value %j", (path, value) => {
  const overlay = new Map([[path, value]])

  expect(() => createVfs({ overlay })).toThrow(expect.objectContaining({ code: "ECORRUPT" }))
  expect(overlay.get(path)).toBe(value)
})

test("an overlay can reject invalid edits before they reach storage or readers", () => {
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

  expect(() => fs.write("/settings/size.json", "{")).toThrow(SyntaxError)
  expect(kept.size).toBe(0)
  expect(fs.read("/settings/size.json")).toBe("18")
})

// A real in-memory overlay with a switch for testing storage failures and retries.
class LockableMap extends Map {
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

test.each([
  ["overwriting a bundled file", fs => fs.write("/a", "mine")],
  ["hiding a bundled file", fs => fs.rm("/a")],
  ["creating a file in a new directory", fs => fs.write("/new/file", "new")],
  ["removing a user file", fs => fs.rm("/mine")],
  ["resetting a user file", fs => fs.reset("/mine")],
])("storage failure while %s keeps both views intact and allows retry", (_, edit) => {
  const overlay = new LockableMap()
  const fs = createVfs({ files, overlay })
  fs.write("/mine", "kept")
  const initial = fs.list()
  const changes = []
  fs.watch("/", change => changes.push(change))

  overlay.locked = true
  expect(() => edit(fs)).toThrow("locked")

  for (const view of [fs, createVfs({ files, overlay })]) {
    expect(view.read("/a")).toBe("bundled")
    expect(view.read("/mine")).toBe("kept")
    expect(view.list()).toEqual(initial)
  }
  expect(changes).toEqual([])

  overlay.locked = false
  expect(edit(fs)).toBe(true)
  expect(changes).toHaveLength(1)
  const [change] = changes
  expect(fs.read(change.path)).toBe(change.after)
  expect(createVfs({ files, overlay }).read(change.path)).toBe(change.after)
})

test("a directory reset stops at the first storage failure and keeps earlier changes", () => {
  const overlay = new LockableMap()
  const fs = createVfs({ overlay })
  fs.write("/b", "second")
  fs.write("/a", "first")
  const removed = []
  fs.watch("/", change => {
    removed.push(change.path)
    overlay.locked = true
  })

  expect(() => fs.reset("/")).toThrow("locked")

  expect(removed).toEqual(["/a"])
  for (const view of [fs, createVfs({ overlay })]) {
    expect(view.read("/a")).toBeUndefined()
    expect(view.read("/b")).toBe("second")
  }

  overlay.locked = false
  expect(fs.reset("/")).toBe(true)
  expect(removed).toEqual(["/a", "/b"])
  expect(overlay.size).toBe(0)
})

test("routed matches a file or descendants, never a neighbour with the same prefix", () => {
  const tab = new Map()
  const drafts = new Map()
  const rest = new Map()
  const fs = createVfs({ overlay: routed({ "/app/document.json": tab, "/drafts/": drafts }, rest) })

  fs.write("/app/document.json", "working copy")
  fs.write("/app/document.json.bak", "backup")
  fs.write("/drafts/one/notes", "draft")
  fs.write("/draftsman", "another neighbour")

  expect([...tab.keys()]).toEqual(["/app/document.json"])
  expect([...drafts.keys()]).toEqual(["/drafts/one/notes"])
  expect([...rest.keys()]).toEqual(["/app/document.json.bak", "/draftsman"])
})

test("routed opens each path from its own overlay and removes it there too", () => {
  const tab = new Map()
  const rest = new Map()
  const open = () => createVfs({ files, overlay: routed({ "/document": tab }, rest) })
  const first = open()
  first.write("/document", "working copy")
  first.write("/a", "mine")

  const second = open()
  expect(second.read("/document")).toBe("working copy")
  expect(second.read("/a")).toBe("mine")
  second.rm("/document")
  second.reset("/a")
  expect(tab.size).toBe(0)
  expect(rest.size).toBe(0)
})

test("a routed overlay rejects a noncanonical key before choosing its owner", () => {
  const drafts = new Map([["//drafts/x", "saved"]])
  const overlay = routed({ "/drafts": drafts }, new Map())

  expect(() => createVfs({ overlay })).toThrow(expect.objectContaining({ code: "ECORRUPT" }))
  expect(drafts.get("//drafts/x")).toBe("saved")
})

test("routing a path elsewhere leaves its old record untouched and out of view", () => {
  const tab = new Map()
  const rest = new Map()
  createVfs({ overlay: rest }).write("/document", "old")
  const open = () => createVfs({ overlay: routed({ "/document": tab }, rest) })

  open().write("/document", "new work")
  expect(open().read("/document")).toBe("new work")
  open().rm("/document")
  expect(open().read("/document")).toBeUndefined()
  expect(rest.get("/document")).toBe("old")
})

test("one overlay behind two routes gives each record once", () => {
  const shared = new Map()
  const overlay = routed({ "/a": shared, "/b": shared }, new Map())
  const fs = createVfs({ overlay })
  fs.write("/a/x", "1")
  fs.write("/b/y", "2")

  expect([...overlay.entries()]).toEqual([["/a/x", "1"], ["/b/y", "2"]])
})

test("the longest matching route wins, including when one route is the root", () => {
  const root = new Map()
  const outer = new Map()
  const inner = new Map()
  const rest = new Map()
  const routes = { "/": root, "/a": outer, "/a/b": inner }
  const open = () => createVfs({ overlay: routed(routes, rest) })
  const fs = open()

  fs.write("/other/file", "root")
  fs.write("/a/x", "outer")
  fs.write("/a/b/y", "inner")

  expect([...root.keys()]).toEqual(["/other/file"])
  expect([...outer.keys()]).toEqual(["/a/x"])
  expect([...inner.keys()]).toEqual(["/a/b/y"])
  expect(rest.size).toBe(0)
  const reopened = open()
  expect(reopened.read("/other/file")).toBe("root")
  reopened.reset("/")
  expect(root.size).toBe(0)
  expect(outer.size).toBe(0)
  expect(inner.size).toBe(0)
})

test("two routes cannot claim the same canonical path", () => {
  const routes = { "/notes": new Map(), "/notes/./": new Map() }

  expect(() => routed(routes, new Map())).toThrow(expect.objectContaining({ code: "EEXIST" }))
})

test("asStorage reads, writes and removes by path, with null for a missing file", () => {
  const fs = createVfs({ files })
  const storage = asStorage(fs)

  expect(storage.getItem("/a")).toBe("bundled")
  expect(storage.getItem("/store.json")).toBeNull()

  storage.setItem("/store.json", "{}")
  expect(fs.read("/store.json")).toBe("{}")
  expect(storage.getItem("/store.json")).toBe("{}")

  storage.removeItem("/store.json")
  expect(fs.read("/store.json")).toBeUndefined()
  expect(storage.getItem("/store.json")).toBeNull()
})

test("asStorage lets filesystem methods use this to reach their data", () => {
  const fs = {
    root: createVfs(),
    read(path) { return this.root.read(path) },
    write(path, text) { return this.root.write(path, text) },
    rm(path) { return this.root.rm(path) },
  }
  const storage = asStorage(fs)

  storage.setItem("/note", "hello")
  expect(storage.getItem("/note")).toBe("hello")
  storage.removeItem("/note")
  expect(storage.getItem("/note")).toBeNull()
})
