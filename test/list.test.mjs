import { expect, test } from "vitest"
import { createVfs } from "hither"

test("list returns direct children sorted by name, with a full path for each", () => {
  const fs = createVfs({ files: { "/b": "", "/a.txt": "", "/a/x": "", "/a-1": "" } })

  expect(fs.list("/")).toEqual([
    { name: "a", kind: "directory", path: "/a" },
    { name: "a-1", kind: "file", path: "/a-1" },
    { name: "a.txt", kind: "file", path: "/a.txt" },
    { name: "b", kind: "file", path: "/b" },
  ])
})

test("list defaults to the root", () => {
  const fs = createVfs({ files: { "/a": "" } })

  expect(fs.list()).toEqual(fs.list("/"))
})

test("a trailing slash names the same directory", () => {
  const fs = createVfs({ files: { "/a/b/c": "", "/a/d": "" } })

  expect(fs.list("/a/")).toEqual(fs.list("/a"))
  expect(fs.list("/a")).toEqual([
    { name: "b", kind: "directory", path: "/a/b" },
    { name: "d", kind: "file", path: "/a/d" },
  ])
})

test("a missing directory lists as empty", () => {
  expect(createVfs().list("/songs")).toEqual([])
})

test("hiding the last bundled file also hides its directories", () => {
  const fs = createVfs({ files: { "/a/b/only": "x" } })
  fs.rm("/a/b/only")

  expect(fs.list("/")).toEqual([])
  expect(fs.list("/a")).toEqual([])
  expect(fs.list("/a/b")).toEqual([])
})

test("a user-created directory disappears with its last file", () => {
  const fs = createVfs()
  fs.write("/a/only", "x")
  fs.rm("/a/only")

  expect(fs.list("/")).toEqual([])
})

test("listing a file fails while it is visible and returns an empty list once hidden", () => {
  const fs = createVfs({ files: { "/a": "x" } })

  expect(() => fs.list("/a")).toThrow(expect.objectContaining({ code: "ENOTDIR" }))
  fs.rm("/a")
  expect(fs.list("/a")).toEqual([])
})

test("the caller can change a listing without affecting the filesystem", () => {
  const fs = createVfs({ files: { "/a": "" } })
  const listing = fs.list()
  listing[0].name = "b"
  listing.pop()

  expect(fs.list()).toEqual([{ name: "a", kind: "file", path: "/a" }])
})

test("a removal marker stops reserving a path when the bundle drops the file", () => {
  const overlay = new Map()
  createVfs({ files: { "/gone/x": "old" }, overlay }).rm("/gone/x")
  const fs = createVfs({ overlay })

  expect(fs.list("/")).toEqual([])
  fs.write("/gone/x/y", "new")
  expect(fs.read("/gone/x/y")).toBe("new")
})

test("each entry's path can be passed directly to read or list", () => {
  const fs = createVfs({ files: { "/songs/live/one": "1", "/songs/two": "2" } })
  const [directory, file] = fs.list("/songs/x/..")
  const [nestedFile] = fs.list(directory.path)

  expect(fs.read(file.path)).toBe("2")
  expect(fs.read(nestedFile.path)).toBe("1")
})
