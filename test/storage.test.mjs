import test from "node:test"
import assert from "node:assert/strict"
import { createVfs, webStorage } from "folio-vfs-local"
import { CapacityStorage } from "./storage.mjs"

const path = "/notes/welcome"
const base = { [path]: "hello" }

function fixture() {
  const area = new CapacityStorage()
  const open = () => createVfs(base, webStorage(area, "work"))
  const fs = open()
  const events = []
  fs.watch("/", event => events.push(event))
  return { area, fs, events, open }
}

for (const [kind, act, after] of [
  ["overwrite", fs => fs.write(path, "changed"), "changed"],
  ["tombstone", fs => fs.rm(path), undefined],
]) {
  test(`failed durable ${kind} of a bundled file is invisible, then recovers`, () => {
    const { area, fs, events, open } = fixture()
    area.capacity = 0
    assert.throws(() => act(fs), { name: "QuotaExceededError" })
    assert.equal(area.length, 0)
    for (const state of [fs, open()]) {
      assert.equal(state.read(path), "hello")
      assert.deepEqual(state.list("/notes"), ["welcome"])
    }
    assert.deepEqual(events, [])
    area.capacity = 500
    assert.equal(act(fs), true)
    assert.equal(fs.read(path), after)
    assert.equal(open().read(path), after)
    assert.equal(events.length, 1)
    assert.equal(events[0].before, "hello")
    assert.equal(events[0].after, after)
    assert.equal(fs.reset(path), true)
    assert.equal(open().read(path), "hello")
    assert.equal(area.length, 0)
  })
}

test("failed additions leave no ancestors, failed changes retain earlier edits", () => {
  const { area, fs, events, open } = fixture()
  fs.write(path, "user")
  fs.write("/new", "draft")
  const old = area.getItem(area.key(0))
  area.capacity = 0
  for (const act of [
    () => fs.write("/stray/deep/file", "x"),
    () => fs.write(path, "next"),
    () => fs.rm(path),
  ]) assert.throws(act, { name: "QuotaExceededError" })
  area.readonly = true
  for (const act of [
    () => fs.reset(path),
    () => fs.write(path, "hello"),
    () => fs.rm("/new"),
    () => fs.reset("/new"),
  ]) assert.throws(act, { name: "SecurityError" })
  for (const state of [fs, open()]) {
    assert.equal(state.read(path), "user")
    assert.deepEqual(state.list(), ["new", "notes/"])
    assert.equal(state.read("/new"), "draft")
  }
  assert.equal(area.getItem(area.key(0)), old)
  assert.equal(events.length, 2)
  assert.equal(fs.write(path, "user"), false)
  assert.equal(fs.rm("/absent"), false)
  assert.equal(fs.reset("/absent"), false)
  area.readonly = false
  assert.equal(fs.reset(path), true)
  assert.equal(open().read(path), "hello")
})

test("independent namespaces, arbitrary text, opening and removing only owned keys", () => {
  const area = new CapacityStorage()
  area.setItem("other", "malformed JSON")
  const open = name => createVfs(base, webStorage(area, name))
  const names = ['a', 'a:/b', 'a"/b', 'a:/b:', '🙂']
  for (const name of names) {
    const fs = open(name)
    fs.write("/x", name + "\0\n")
    fs.rm(path)
  }
  for (const name of names) {
    const fs = open(name)
    assert.equal(fs.read("/x"), name + "\0\n")
    assert.equal(fs.read(path), undefined)
    fs.reset("/x")
    fs.reset(path)
  }
  assert.equal(area.length, 1)
  assert.equal(area.getItem("other"), "malformed JSON")
  for (const invalid of ["", "\t", null, 12]) assert.throws(() => webStorage(area, invalid), TypeError)
})

test("corrupt records, noncanonical keys and topology changes fail closed without cleanup", () => {
  const { area, open, fs } = fixture()
  fs.write("/x", "hi")
  const key = area.key(0)
  assert.equal(key, 'folio/v1:"work":/x')
  for (const raw of ["{", "42", "false", "{}", "[]"]) {
    area.setItem(key, raw)
    assert.throws(open, raw === "{" ? SyntaxError : TypeError)
    assert.equal(area.getItem(key), raw)
  }
  area.clear()
  for (const p of ["/", "/x/", "//x", "/y/../x", "../x", "/x/./z"]) {
    const invalid = 'folio/v1:"work":' + p
    area.setItem(invalid, "null")
    assert.throws(open, TypeError)
    assert.equal(area.length, 1)
    area.clear()
  }
  area.setItem(key, '"value"')
  assert.throws(() => createVfs({ "/x/k": "m" }, webStorage(area, "work")), RangeError)
  assert.equal(area.getItem(key), '"value"')
})

test("reopening merges edits with new defaults, even redundant and orphaned records can be reset", () => {
  const edits = new Map()
  const original = createVfs({ "/edit": "old", "/gone": "old", "/stable": "old" }, edits)
  original.write("/edit", "future")
  original.rm("/gone")
  original.write("/stable", "mine")
  const next = createVfs({ "/edit": "future", "/stable": "new" }, edits)
  assert.equal(next.read("/stable"), "mine")
  const changes = []
  next.watch("/", change => changes.push(change))
  assert.equal(next.write("/edit", "future"), false)
  assert.equal(next.reset("/edit"), true)
  assert.equal(next.reset("/gone"), true)
  assert.deepEqual(changes, [
    { kind: "reset", path: "/edit", before: "future", after: "future" },
    { kind: "reset", path: "/gone", before: undefined, after: undefined },
  ])
  next.reset("/stable")
  assert.equal(next.read("/stable"), "new")
  assert.equal(edits.size, 0)
})

test("reject malformed storage arguments and propagate inaccessible storage on open", () => {
  for (const input of [null, {}, 123, [], new Set()]) {
    assert.throws(() => createVfs({}, input), TypeError)
    assert.throws(() => webStorage(input, "valid"), TypeError)
  }
  class Blocked extends CapacityStorage {
    get length() { throw new DOMException("Storage denied", "SecurityError") }
  }
  assert.throws(() => createVfs({}, webStorage(new Blocked(), "valid")), { name: "SecurityError" })
})

test("observers see the durable value during delivery. An inner storage failure queues nothing", () => {
  const { fs, area, open, events } = fixture()
  const during = []
  fs.watch(path, () => {
    during.push(open().read(path))
    area.capacity = 0
    assert.throws(() => fs.rm(path), { name: "QuotaExceededError" })
    area.capacity = 512
  })
  fs.write(path, "published")
  assert.equal(fs.read(path), "published")
  assert.deepEqual(during, ["published"])
  assert.deepEqual(events.map(event => event.kind), ["write"])
  fs.reset(path)
  assert.deepEqual(during, ["published", "hello"])
  assert.deepEqual(events.map(event => event.kind), ["write", "reset"])
})
