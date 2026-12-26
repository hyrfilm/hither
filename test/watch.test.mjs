import { spawnSync } from "node:child_process"
import { expect, test } from "vitest"
import { createVfs } from "hither"

test("a watcher sees the previous and next text for every visible change", () => {
  const fs = createVfs({ files: { "/a": "old" } })
  const changes = []
  fs.watch("/a", change => changes.push(change))

  fs.write("/a", "new")
  fs.rm("/a")
  fs.reset("/a")

  expect(changes).toStrictEqual([
    { kind: "write", path: "/a", before: "old", after: "new" },
    { kind: "rm", path: "/a", before: "new", after: undefined },
    { kind: "reset", path: "/a", before: undefined, after: "old" },
  ])
  for (const change of changes) expect(Object.isFrozen(change)).toBe(true)
})

test("watch covers the path and its descendants, including files created later", () => {
  const fs = createVfs()
  const paths = []
  fs.watch("/notes/", change => paths.push(change.path))

  fs.write("/notes-old/first", "neighbour")
  fs.write("/notes/drafts/first", "one")
  fs.rm("/notes/drafts/first")
  fs.write("/notes", "now a file")

  expect(paths).toEqual(["/notes/drafts/first", "/notes/drafts/first", "/notes"])
})

test("watchers run from the file to the root, in registration order at each path", () => {
  const fs = createVfs()
  const order = []
  fs.watch("/", () => order.push("root"))
  fs.watch("/a/b", () => order.push("file 1"))
  fs.watch("/a", () => order.push("directory"))
  fs.watch("/a/b", () => order.push("file 2"))

  fs.write("/a/b", "1")

  expect(order).toEqual(["file 1", "file 2", "directory", "root"])
})

test("no-op calls produce no changes", () => {
  const fs = createVfs({ files: { "/a": "old" } })
  const changes = []
  fs.watch("/", change => changes.push(change))

  fs.write("/a", "old")
  fs.rm("/missing")
  fs.reset("/a")

  expect(changes).toEqual([])
})

test("reset can remove an edit silently when the new bundle already matches it", () => {
  const overlay = new Map()
  createVfs({ files: { "/a": "v1" }, overlay }).write("/a", "v2")
  const fs = createVfs({ files: { "/a": "v2" }, overlay })
  const changes = []
  fs.watch("/", change => changes.push(change))

  expect(fs.reset("/a")).toBe(true)
  expect(overlay.size).toBe(0)
  expect(changes).toEqual([])
})

test("a directory reset announces the changed files in path order", () => {
  const fs = createVfs({ files: { "/d/c": "c", "/d/b": "b", "/d/a": "a" } })
  fs.rm("/d/b")
  fs.write("/d/a", "edited")
  const changes = []
  fs.watch("/d", change => changes.push(change))

  fs.reset("/d")

  expect(changes).toStrictEqual([
    { kind: "reset", path: "/d/a", before: "edited", after: "a" },
    { kind: "reset", path: "/d/b", before: undefined, after: "b" },
  ])
})

test("reset selects paths once and uses each file's current text when its turn comes", () => {
  const overlay = new Map()
  const fs = createVfs({ overlay })
  fs.write("/a", "first")
  fs.write("/b", "second")
  const changes = []
  fs.watch("/", change => changes.push(change))
  fs.watch("/a", () => {
    fs.write("/b", "updated during reset")
    fs.write("/c", "created during reset")
  })

  fs.reset("/")

  expect(changes).toStrictEqual([
    { kind: "reset", path: "/a", before: "first", after: undefined },
    { kind: "write", path: "/b", before: "second", after: "updated during reset" },
    { kind: "write", path: "/c", before: undefined, after: "created during reset" },
    { kind: "reset", path: "/b", before: "updated during reset", after: undefined },
  ])
  expect(fs.read("/b")).toBeUndefined()
  expect(fs.read("/c")).toBe("created during reset")
  expect([...overlay]).toEqual([["/c", "created during reset"]])
})

test("reset skips a pending file that a listener has replaced with a directory", () => {
  const overlay = new Map()
  const fs = createVfs({ overlay })
  fs.write("/a", "first")
  fs.write("/b", "second")
  fs.watch("/a", () => {
    fs.rm("/b")
    fs.write("/b/new", "keep")
  })

  fs.reset("/")

  expect(fs.read("/b/new")).toBe("keep")
  expect(createVfs({ overlay }).read("/b/new")).toBe("keep")
})

test("reset skips a pending child when a listener turns its parent into a file", () => {
  const overlay = new Map()
  const fs = createVfs({ overlay })
  fs.write("/a", "first")
  fs.write("/b/child", "second")
  fs.watch("/a", () => {
    fs.rm("/b/child")
    fs.write("/b", "keep")
  })

  fs.reset("/")

  expect(fs.read("/b")).toBe("keep")
  expect(createVfs({ overlay }).read("/b")).toBe("keep")
})

test("stopping a subscription twice leaves later subscriptions alone", () => {
  const fs = createVfs()
  const calls = []
  const stop = fs.watch("/", () => calls.push("first"))
  stop()
  fs.watch("/", () => calls.push("second"))
  stop()

  fs.write("/a", "1")

  expect(calls).toEqual(["second"])
})

test("stopping a listener takes effect even during delivery of the same change", () => {
  const fs = createVfs()
  const calls = []
  fs.watch("/a", () => stopSecond())
  const stopSecond = fs.watch("/a", () => calls.push("second"))

  fs.write("/a", "1")

  expect(calls).toEqual([])
})

test("two registrations of one function stop independently", () => {
  const fs = createVfs()
  const calls = []
  const listener = change => calls.push(change.after)
  fs.watch("/", listener)
  const stop = fs.watch("/", listener)

  fs.write("/a", "1")
  stop()
  fs.write("/a", "2")

  expect(calls).toEqual(["1", "1", "2"])
})

test("a listener's write is readable immediately and announced after the current change", () => {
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

  expect(log).toEqual(["first hears 1", "first reads 2", "second hears 1", "first hears 2", "second hears 2"])
})

test("stopping a listener also cancels queued calls, while new listeners wait for the next edit", () => {
  const fs = createVfs()
  const calls = []
  fs.watch("/a", () => {
    fs.write("/b", "queued")
    stop()
    fs.watch("/b", change => calls.push("new: " + change.after))
  })
  const stop = fs.watch("/b", change => calls.push("old: " + change.after))

  fs.write("/a", "start")
  fs.write("/b", "later")

  expect(calls).toEqual(["new: later"])
})

test("a long chain of listener writes completes without growing the call stack", () => {
  const fs = createVfs()
  const last = 12_000
  fs.watch("/n", ({ after }) => {
    if (Number(after) < last) fs.write("/n", String(Number(after) + 1))
  })

  fs.write("/n", "0")

  expect(fs.read("/n")).toBe(String(last))
})

test("a listener must be a function", () => {
  const fs = createVfs()

  expect(() => fs.watch("/", null)).toThrow(expect.objectContaining({ code: "EINVAL" }))
})

// Run in a separate process so the uncaught listener error cannot interrupt the rest of the suite.
test("a throwing listener lets the write and remaining listeners finish before the error surfaces", () => {
  const script = `
    import { createVfs } from "hither"
    const fs = createVfs()
    let later = 0
    fs.watch("/a", () => { throw new Error("listener bug") })
    fs.watch("/a", () => later++)
    console.log(JSON.stringify([fs.write("/a", "1"), fs.read("/a"), later]))
  `
  const run = spawnSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8" })

  expect(run.stdout.trim()).toBe('[true,"1",1]')
  expect(run.stderr).toMatch(/listener bug/)
  expect(run.status).not.toBe(0)
})
