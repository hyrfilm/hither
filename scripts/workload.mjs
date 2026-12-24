import { createVfs } from "folio-vfs-local"

const directories = Array.from({ length: 10 }, (_, i) => "/d" + i)
const paths = Array.from({ length: 1000 }, (_, i) => directories[i % 10] + "/file-" + i)
const value = label => label.padEnd(64, ".")
const base = Object.fromEntries(paths.map((path, i) => [path, value("seed-" + i)]))
const targets = paths.slice(0, 500).map((path, i) => i < 250 ? path : path + ".new")
const updates = paths.map((_, i) => [targets[i % targets.length], value("update-" + i)])

function check(ok) {
  if (!ok) throw new Error("Workload invariant violated")
}

export function workload(freshOverlay) {
  function sample() {
    const row = {}
    function measure(label, run) {
      const t = performance.now()
      const result = run()
      row[label] = Number((performance.now() - t).toFixed(4))
      return result
    }
    const overlay = freshOverlay()
    const fs = measure("open", () => createVfs(base, overlay))
    function read() {
      let count = 0
      for (const path of paths) count += fs.read(path).length
      return count
    }
    check(read() === 64000)
    check(measure("reads", read) === 64000)
    measure("writes", () => {
      for (const [path, text] of updates) check(fs.write(path, text))
    })
    measure("deletes", () => {
      for (let i = 0; i < 100; i++) check(fs.rm(paths[i]))
    })
    check(fs.read(paths[0]) === undefined)
    measure("resets", () => {
      for (let i = 0; i < 100; i++) check(fs.reset(paths[i]))
    })
    const entries = measure("list", () => {
      let count = fs.list().length
      for (const dir of directories) count += fs.list(dir).length
      return count
    })
    check(entries === 1260)
    const next = measure("reopen", () => createVfs(base, overlay))
    check(next.read(paths[0]) === base[paths[0]])
    check(next.read(targets[249]) === updates[749][1])
    check(next.read(targets[499]) === updates[999][1])
    return row
  }

  for (let i = 0; i < 3; i++) sample()
  const rows = Array.from({ length: 11 }, sample)
  const medians = Object.fromEntries(Object.keys(rows[0]).map(key =>
    [key, rows.map(row => row[key]).sort((a, b) => a - b)[5]]))
  return { unit: "ms per batch", medians, rows }
}
