import test from "node:test"
import assert from "node:assert/strict"
import { createVfs } from "folio-vfs-local"

test("exact, nearest directory, then root. One event per successful edit", () => {
  const fs = createVfs({ "/a/b/c": "one" })
  const log = []
  const events = []
  for (const key of ["/", "/a/", "/a/b/", "/a/b", "/a/./b/c", "/a/b/c/", "/a/bc/", "/x/../a/b/.", "/a/b/c"])
    fs.watch(key, event => {
      log.push(key)
      if (key === "/") events.push(event)
    })
  assert.equal(fs.write("/a/b/c", "one"), false)
  assert.equal(fs.reset("/a/b/c"), false)
  fs.write("/a//b/./c", "two")
  assert.equal(fs.rm("/a/b/c"), true)
  assert.equal(fs.rm("/a/b/c"), false)
  assert.equal(fs.reset("/a/b/c"), true)
  assert.deepEqual(log, Array(3).fill(["/a/./b/c", "/a/b/c", "/a/b/", "/x/../a/b/.", "/a/", "/"]).flat())
  assert.deepEqual(events, [
    { kind: "write", path: "/a/b/c", before: "one", after: "two" },
    { kind: "rm", path: "/a/b/c", before: "two", after: undefined },
    { kind: "reset", path: "/a/b/c", before: undefined, after: "one" },
  ])
  assert.ok(events.every(Object.isFrozen))
  log.length = 0
  fs.write("/a/bc/x", "v")
  assert.deepEqual(log, ["/a/bc/", "/a/", "/"])
})

test("reentrant writes commit immediately and dispatch FIFO to commit-time subscriptions", () => {
  const fs = createVfs()
  const log = []
  fs.watch("/x", ({ after }) => {
    log.push("first:" + after)
    if (after !== "A") return
    fs.write("/x", "B")
    stop()
    stop()
    fs.watch("/x", e => log.push("late:" + e.after))
    fs.write("/x", "C")
  })
  const stop = fs.watch("/x", e => log.push("second:" + e.after))
  fs.watch("/", e => log.push("root:" + e.after + " sees " + fs.read("/x")))
  fs.write("/x", "A")
  assert.deepEqual(log, [
    "first:A", "second:A", "root:A sees C",
    "first:B", "second:B", "root:B sees C",
    "first:C", "late:C", "root:C sees C",
  ])
})

test("each registration owns one slot, unsubscribe is idempotent and can outlive a group", () => {
  const fs = createVfs()
  assert.throws(() => fs.watch("/", null), TypeError)
  let calls = 0
  const run = () => calls++
  const stop = fs.watch("/", run)
  const another = fs.watch("/", run)
  fs.write("/x", "")
  stop()
  fs.rm("/x")
  another()
  fs.write("/x", "")
  fs.watch("/", run)
  another()
  fs.reset("/x")
  assert.equal(calls, 4)
})

test("a long but finite same-path cascade doesn't grow the call stack", () => {
  const fs = createVfs()
  fs.watch("/n", ({ after }) => {
    if (+after < 12000) fs.write("/n", String(+after + 1))
  })
  fs.write("/n", "0")
  assert.equal(fs.read("/n"), "12000")
})
