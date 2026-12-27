import { expect, test } from "vitest"
import { createVfs } from "hither"

const invalid = expect.objectContaining({ code: "EINVAL" })

test("repeated slashes, dots and dot-dots resolve before looking up the file", () => {
  const fs = createVfs({ files: { "/a/b": "found" } })

  expect(fs.read("//a/./skipped/..//b")).toBe("found")
  expect(fs.read("/a/b/../b")).toBe("found")
})

test("names preserve case, whitespace, percent escapes and distinct Unicode spellings", () => {
  const fs = createVfs()
  const names = ["x", "X", " x ", "%2e%2e", "é", "e\u0301", "__proto__"]
  for (const name of names) fs.write("/" + name, name)

  expect(fs.list().map(entry => entry.name)).toEqual([...names].sort())
  for (const name of names) expect(fs.read("/" + name)).toBe(name)
})

test.each(["", "relative", ".", " /x", "/a\\b", "/a\0", "/x\ny", "/a\u007f", null, 1, "/a/../../b"])(
  "all operations reject an invalid path such as %j",
  path => {
    const fs = createVfs()

    expect(() => fs.read(path)).toThrow(invalid)
    expect(() => fs.list(path)).toThrow(invalid)
    expect(() => fs.write(path, "x")).toThrow(invalid)
    expect(() => fs.rm(path)).toThrow(invalid)
    expect(() => fs.reset(path)).toThrow(invalid)
    expect(() => fs.watch(path, () => {})).toThrow(invalid)
  },
)

test.each(["/", "/a/", "/a/.", "/a/b/.."])("file operations reject directory syntax such as %s", path => {
  const fs = createVfs()

  expect(() => fs.read(path)).toThrow(invalid)
  expect(() => fs.write(path, "x")).toThrow(invalid)
  expect(() => fs.rm(path)).toThrow(invalid)
  expect(() => createVfs({ files: { [path]: "x" } })).toThrow(invalid)
})
