import test from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { createVfs } from "hither"

// Opens a filesystem and records every change a watcher at `path` hears.
function watched(path, options) {
  const fs = createVfs(options)
  const heard = []
  const stop = fs.watch(path, change => heard.push(change))
  return { fs, heard, stop }
}

test("a watcher hears a write to its file, with the text before and after", () => {
  const { fs, heard } = watched("/a", { files: { "/a": "old" } })
  fs.write("/a", "new")
  assert.deepEqual(heard, [{ kind: "write", path: "/a", before: "old", after: "new" }])
})

test("a watcher hears a removal", () => {
  const { fs, heard } = watched("/a", { files: { "/a": "old" } })
  fs.rm("/a")
  assert.deepEqual(heard, [{ kind: "rm", path: "/a", before: "old", after: undefined }])
})

test("a watcher hears a reset", () => {
  const { fs, heard } = watched("/a", { files: { "/a": "old" } })
  fs.rm("/a")
  heard.length = 0
  fs.reset("/a")
  assert.deepEqual(heard, [{ kind: "reset", path: "/a", before: undefined, after: "old" }])
})

test("a watcher on a directory hears changes anywhere below it", () => {
  const { fs, heard } = watched("/settings")
  fs.write("/settings/audio/latency.json", "20")
  assert.deepEqual(heard.map(change => change.path), ["/settings/audio/latency.json"])
})

test("a watcher on the root hears everything", () => {
  const { fs, heard } = watched("/")
  fs.write("/a/b", "1")
  assert.equal(heard.length, 1)
})

test("a watcher does not hear a neighbour whose name starts the same", () => {
  const { fs, heard } = watched("/a")
  fs.write("/ab/x", "1")
  assert.deepEqual(heard, [])
})

test("a watcher can be set before its file exists", () => {
  const { fs, heard } = watched("/later")
  fs.write("/later", "now")
  assert.equal(heard[0].after, "now")
})

test("a directory reset is one change per file that changed", () => {
  const { fs, heard } = watched("/d", { files: { "/d/a": "a", "/d/b": "b", "/d/c": "c" } })
  fs.write("/d/a", "edited")
  fs.rm("/d/b")
  heard.length = 0
  fs.reset("/d")
  assert.deepEqual(heard.map(change => [change.kind, change.path, change.after]), [["reset", "/d/a", "a"], ["reset", "/d/b", "b"]])
})

test("the file's own watchers run first, then each directory above it, each in the order subscribed", () => {
  const fs = createVfs()
  const order = []
  for (const [name, path] of [["root", "/"], ["file 1", "/a/b"], ["directory", "/a"], ["file 2", "/a/b"]]) fs.watch(path, () => order.push(name))
  fs.write("/a/b", "1")
  assert.deepEqual(order, ["file 1", "file 2", "directory", "root"])
})

for (const [name, act] of [
  ["writing the text a file already has", fs => fs.write("/a", "old")],
  ["removing a file that isn't there", fs => fs.rm("/missing")],
  ["resetting a file the user didn't change", fs => fs.reset("/a")],
]) {
  test(`${name} is not announced`, () => {
    const { fs, heard } = watched("/", { files: { "/a": "old" } })
    act(fs)
    assert.deepEqual(heard, [])
  })
}

test("a reset that leaves the text as it was is not announced", () => {
  const overlay = new Map()
  createVfs({ files: { "/a": "v1" }, overlay }).write("/a", "v2")
  // The next release bundles the same text the user had written.
  const { fs, heard } = watched("/", { files: { "/a": "v2" }, overlay })
  assert.equal(fs.reset("/a"), true)
  assert.deepEqual(heard, [])
})

test("a change cannot be modified by a listener", () => {
  const { fs, heard } = watched("/")
  fs.write("/a", "1")
  assert.ok(Object.isFrozen(heard[0]))
})

test("unsubscribing stops a listener", () => {
  const { fs, heard, stop } = watched("/")
  stop()
  fs.write("/a", "1")
  assert.deepEqual(heard, [])
})

test("a listener unsubscribed by an earlier listener is not called for the same change", () => {
  const fs = createVfs()
  let stopSecond
  let calls = 0
  fs.watch("/a", () => stopSecond())
  stopSecond = fs.watch("/a", () => calls++)
  fs.write("/a", "1")
  assert.equal(calls, 0)
})

test("unsubscribing twice is harmless", () => {
  const { fs, heard, stop } = watched("/")
  stop()
  stop()
  const other = []
  fs.watch("/", change => other.push(change))
  fs.write("/a", "1")
  assert.deepEqual([heard.length, other.length], [0, 1])
})

test("the same function subscribed twice is two subscriptions", () => {
  const fs = createVfs()
  let calls = 0
  const listener = () => calls++
  fs.watch("/", listener)
  fs.watch("/", listener)()
  fs.write("/a", "1")
  assert.equal(calls, 1)
})

test("a write made by a listener is stored at once and announced after the current change", () => {
  const fs = createVfs()
  const log = []
  fs.watch("/a", change => {
    log.push(`first hears ${change.after}`)
    if (change.after === "1") {
      fs.write("/a", "2")
      log.push(`first reads ${fs.read("/a")}`)
    }
  })
  fs.watch("/a", change => log.push(`second hears ${change.after}`))
  fs.write("/a", "1")
  assert.deepEqual(log, ["first hears 1", "first reads 2", "second hears 1", "first hears 2", "second hears 2"])
})

test("a long chain of writes from a listener does not grow the stack", () => {
  const fs = createVfs()
  const LAST = 12_000
  fs.watch("/n", ({ after }) => {
    if (Number(after) < LAST) fs.write("/n", String(Number(after) + 1))
  })
  fs.write("/n", "0")
  assert.equal(fs.read("/n"), String(LAST))
})

test("a listener must be a function", () => {
  assert.throws(() => createVfs().watch("/", null), { code: "EINVAL" })
})

// An uncaught error fails the test runner's own process, so this runs in a process of its own.
test("a listener that throws stops neither the write nor the other listeners, and its error is not swallowed", () => {
  const script = `
    import { createVfs } from "hither"
    const fs = createVfs()
    let later = 0
    fs.watch("/a", () => { throw new Error("listener bug") })
    fs.watch("/a", () => later++)
    console.log(JSON.stringify([fs.write("/a", "1"), fs.read("/a"), later]))
  `
  const run = spawnSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8" })
  assert.equal(run.stdout.trim(), '[true,"1",1]')
  assert.match(run.stderr, /listener bug/)
  assert.notEqual(run.status, 0)
})
