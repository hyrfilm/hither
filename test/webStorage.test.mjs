// The Web Storage adapter, against the platform's own sessionStorage.
import test, { beforeEach } from "node:test"
import assert from "node:assert/strict"
import { createVfs, webStorage } from "hither"

const files = { "/a": "bundled" }
const open = (namespace = "app") => createVfs({ files, overlay: webStorage(sessionStorage, namespace) })
const keys = () => Array.from({ length: sessionStorage.length }, (_, index) => sessionStorage.key(index)).sort()

beforeEach(() => sessionStorage.clear())

test("an edit is there on the next open", () => {
  open().write("/a", "mine")
  assert.equal(open().read("/a"), "mine")
})

test("a file the user made is there on the next open", () => {
  open().write("/notes/new.txt", "mine")
  assert.equal(open().read("/notes/new.txt"), "mine")
})

test("a removed bundled file stays removed on the next open", () => {
  open().rm("/a")
  assert.equal(open().read("/a"), undefined)
})

test("text survives storage exactly, whatever it holds", () => {
  const awkward = ["", "-", "=", "null", '"quoted"', "line\nbreak\0", "\ud800", "🔥"]
  const fs = open()
  awkward.forEach((text, index) => fs.write(`/t${index}`, text))
  const reopened = open()
  assert.deepEqual(awkward.map((_, index) => reopened.read(`/t${index}`)), awkward)
})

test("each file is one record, under the namespace", () => {
  const fs = open()
  fs.write("/x/y", "1")
  fs.rm("/a")
  assert.deepEqual(keys(), ['hither/v1:"app":/a', 'hither/v1:"app":/x/y'])
})

test("a write stores the file's text and nothing else", () => {
  const fs = open()
  fs.write("/big", "x".repeat(1000))
  sessionStorage.setItem("mark", "")
  const before = keys()
  fs.write("/small", "1")
  assert.deepEqual(keys().filter(key => !before.includes(key)), ['hither/v1:"app":/small'])
  assert.equal(sessionStorage.getItem('hither/v1:"app":/small').length, 2)
})

test("reset removes the record", () => {
  const fs = open()
  fs.write("/a", "mine")
  fs.reset("/a")
  assert.deepEqual(keys(), [])
})

test("namespaces in one storage area don't see each other", () => {
  for (const namespace of ["a", "a:/b", 'a"/b']) open(namespace).write("/x", namespace)
  assert.deepEqual(["a", "a:/b", 'a"/b'].map(namespace => open(namespace).read("/x")), ["a", "a:/b", 'a"/b'])
})

test("other keys in the storage area are left alone", () => {
  sessionStorage.setItem("someone else's", "{ not ours")
  const fs = open()
  fs.write("/a", "mine")
  fs.reset("/")
  assert.deepEqual(keys(), ["someone else's"])
})

test("a full storage area refuses the write and changes nothing", () => {
  const fs = open()
  const heard = []
  fs.watch("/", change => heard.push(change))
  const FILLER = "x".repeat(100_000)
  assert.throws(() => {
    for (let index = 0; ; index++) sessionStorage.setItem(`filler ${index}`, FILLER)
  }, { name: "QuotaExceededError" })
  assert.throws(() => fs.write("/a", FILLER), { name: "QuotaExceededError" })
  assert.deepEqual([fs.read("/a"), open().read("/a"), heard], ["bundled", "bundled", []])
})

test("a reset still works when the storage area is full", () => {
  const fs = open()
  fs.write("/a", "mine")
  const FILLER = "x".repeat(100_000)
  assert.throws(() => {
    for (let index = 0; ; index++) sessionStorage.setItem(`filler ${index}`, FILLER)
  })
  assert.equal(fs.reset("/a"), true)
  assert.equal(open().read("/a"), "bundled")
})

test("a damaged record stops the open and names its key", () => {
  open().write("/a", "mine")
  sessionStorage.setItem('hither/v1:"app":/a', "not one of ours")
  assert.throws(open, { code: "ECORRUPT", message: /hither\/v1:"app":\/a/ })
})
