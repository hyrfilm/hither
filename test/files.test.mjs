import { expect, test } from "vitest"
import { createVfs } from "hither"

const files = { "/notes/a.txt": "bundled a", "/notes/b.txt": "bundled b" }

test("read returns bundled text or undefined when a file is missing", () => {
  const fs = createVfs({ files })

  expect(fs.read("/notes/a.txt")).toBe("bundled a")
  expect(fs.read("/notes/missing.txt")).toBeUndefined()
})

test("an empty string is a file", () => {
  const fs = createVfs()
  fs.write("/empty", "")

  expect(fs.read("/empty")).toBe("")
})

test("write creates a file along with its directories", () => {
  const fs = createVfs()

  expect(fs.write("/deep/er/file", "new")).toBe(true)
  expect(fs.read("/deep/er/file")).toBe("new")
})

test("write returns true only when the text changes", () => {
  const fs = createVfs({ files })

  expect(fs.write("/notes/a.txt", "bundled a")).toBe(false)
  expect(fs.write("/notes/a.txt", "mine")).toBe(true)
  expect(fs.read("/notes/a.txt")).toBe("mine")
  expect(fs.write("/notes/a.txt", "mine")).toBe(false)
})

test("writing the bundled text back drops the user's edit", () => {
  const overlay = new Map()
  const fs = createVfs({ files, overlay })
  fs.write("/notes/a.txt", "mine")
  fs.write("/notes/a.txt", "bundled a")

  expect(overlay.size).toBe(0)
})

test("rm hides a bundled file and reset brings it back", () => {
  const fs = createVfs({ files })

  expect(fs.rm("/notes/a.txt")).toBe(true)
  expect(fs.read("/notes/a.txt")).toBeUndefined()
  expect(fs.rm("/notes/a.txt")).toBe(false)

  expect(fs.reset("/notes/a.txt")).toBe(true)
  expect(fs.read("/notes/a.txt")).toBe("bundled a")
})

test("rm returns false for an unknown path", () => {
  const fs = createVfs({ files })

  expect(fs.rm("/notes/missing.txt")).toBe(false)
})

test.each(["rm", "reset"])("%s deletes a user-created file without leaving a record", operation => {
  const overlay = new Map()
  const fs = createVfs({ overlay })
  fs.write("/mine", "x")

  expect(fs[operation]("/mine")).toBe(true)
  expect(fs.read("/mine")).toBeUndefined()
  expect(overlay.size).toBe(0)
})

test("reset drops an edit to a bundled file", () => {
  const fs = createVfs({ files })
  fs.write("/notes/a.txt", "mine")
  fs.reset("/notes/a.txt")

  expect(fs.read("/notes/a.txt")).toBe("bundled a")
})

test("reset restores a whole directory, including hidden and nested files", () => {
  const fs = createVfs({ files })
  fs.write("/notes/a.txt", "mine")
  fs.rm("/notes/b.txt")
  fs.write("/notes/deep/mine.txt", "x")
  fs.write("/notes-old/a.txt", "kept")

  expect(fs.reset("/notes")).toBe(true)
  expect(fs.read("/notes/a.txt")).toBe("bundled a")
  expect(fs.read("/notes/b.txt")).toBe("bundled b")
  expect(fs.read("/notes/deep/mine.txt")).toBeUndefined()
  expect(fs.read("/notes-old/a.txt")).toBe("kept")
  expect(fs.reset("/notes")).toBe(false)
})

test("opening snapshots the bundled files", () => {
  const bundle = { "/a": "then" }
  const fs = createVfs({ files: bundle })
  bundle["/a"] = "later"

  expect(fs.read("/a")).toBe("then")
})

test("file contents must be text", () => {
  const fs = createVfs()
  for (const value of [undefined, null, 1, {}, ["text"]]) {
    expect(() => fs.write("/x", value)).toThrow(expect.objectContaining({ code: "EINVAL" }))
    expect(() => createVfs({ files: { "/x": value } })).toThrow(expect.objectContaining({ code: "EINVAL" }))
  }
})

test("read, write and rm require a file path", () => {
  const fs = createVfs({ files })
  const directory = expect.objectContaining({ code: "EISDIR" })

  expect(() => fs.read("/notes")).toThrow(directory)
  expect(() => fs.write("/notes", "x")).toThrow(directory)
  expect(() => fs.rm("/notes")).toThrow(directory)
})

test("a bundled file keeps its place even when hidden, so reset can always restore it", () => {
  const fs = createVfs({ files })
  const writeBelow = () => fs.write("/notes/a.txt/below", "x")

  expect(writeBelow).toThrow(expect.objectContaining({ code: "ENOTDIR" }))
  fs.rm("/notes/a.txt")
  expect(writeBelow).toThrow(expect.objectContaining({ code: "ENOTDIR" }))
  fs.reset("/notes/a.txt")
  expect(fs.read("/notes/a.txt")).toBe("bundled a")
})

test("two bundled paths cannot name the same file", () => {
  const files = { "/a": "1", "//a": "2" }

  expect(() => createVfs({ files })).toThrow(expect.objectContaining({ code: "EEXIST" }))
})

test("a bundle cannot use one path as both a file and a directory, in either order", () => {
  const fileFirst = { "/a": "1", "/a/b": "2" }
  const directoryFirst = { "/a/b": "2", "/a": "1" }

  expect(() => createVfs({ files: fileFirst })).toThrow(expect.objectContaining({ code: "ENOTDIR" }))
  expect(() => createVfs({ files: directoryFirst })).toThrow(expect.objectContaining({ code: "EISDIR" }))
})

test("removing the last user-created file frees the directory's path", () => {
  const fs = createVfs()
  fs.write("/a/only", "x")
  fs.rm("/a/only")
  fs.write("/a", "now a file")

  expect(fs.read("/a")).toBe("now a file")
})

test("a deeply nested file can still be listed and reset from the root", () => {
  const fs = createVfs()
  const path = "/folder".repeat(12_000) + "/note"

  fs.write(path, "text")

  expect(fs.list()).toEqual([{ kind: "directory", name: "folder", path: "/folder" }])
  expect(fs.reset("/")).toBe(true)
  expect(fs.read(path)).toBeUndefined()
})
