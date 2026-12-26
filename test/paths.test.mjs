import test from "node:test"
import assert from "node:assert/strict"
import { createVfs } from "hither"

const invalid = { code: "EINVAL" }
const everyCall = fs => [fs.read, fs.list, fs.rm, fs.reset, path => fs.write(path, "x"), path => fs.watch(path, () => {})]

test("repeated slashes, dots and dot-dots name the same file", () => {
  const fs = createVfs({ files: { "/a/b": "found" } })
  assert.equal(fs.read("//a/./skipped/..//b"), "found")
})

test("names are case-sensitive and kept as written", () => {
  const fs = createVfs()
  for (const name of ["x", "X", " x ", "%2e%2e", "é", "é", "__proto__"]) fs.write("/" + name, name)
  assert.deepEqual(fs.list().map(entry => fs.read("/" + entry.name)), fs.list().map(entry => entry.name))
  assert.equal(fs.list().length, 7)
})

for (const path of ["", "relative", ".", " /x", "/a\\b", "/a\0", "/x\ny", "/a\u007f", null, 1]) {
  test(`a path must be absolute, without backslashes or control characters: ${JSON.stringify(path)}`, () => {
    for (const call of everyCall(createVfs())) assert.throws(() => call(path), invalid)
  })
}

test("a path cannot climb above the root", () => {
  for (const call of everyCall(createVfs())) assert.throws(() => call("/a/../../b"), invalid)
})

for (const path of ["/", "/a/", "/a/.", "/a/b/.."]) {
  test(`a file operation refuses a path that can only name a directory: ${path}`, () => {
    const fs = createVfs()
    for (const call of [fs.read, fs.rm, path => fs.write(path, "x")]) assert.throws(() => call(path), invalid)
  })
}

test("a bundled path that can only name a directory is refused", () => {
  assert.throws(() => createVfs({ files: { "/a/": "x" } }), invalid)
})
