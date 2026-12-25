import { coded } from "./errors.js"
import { parse } from "./path.js"

// Where the user's layer is kept: one record per file path, holding the file's
// text, or null for a bundled file the user removed. A Map is one already, and
// keeps the layer in memory. Wrap an overlay to log, cache, route or refuse.
type Overlay = {
  entries(): Iterable<readonly [string, string | null]>
  set(path: string, value: string | null): void
  delete(path: string): void
}

const FILE = "="
const REMOVED = "-"

function decode(key: string, record: string) {
  if (record === REMOVED) return null
  if (record.startsWith(FILE)) return record.slice(FILE.length)
  throw coded(new Error(`Damaged record: ${key}`), "ECORRUPT")
}

// Keeps the layer in localStorage or sessionStorage, one key per file. A
// namespace has one writer: a second open handle does not see the first one's edits.
function webStorage(storage: Storage, namespace: string): Overlay {
  // Quoting the namespace keeps "a" apart from "a:b".
  const prefix = `hither/v1:${JSON.stringify(namespace)}:`
  return {
    *entries() {
      for (let index = 0; index < storage.length; index++) {
        const key = storage.key(index)!
        if (key.startsWith(prefix)) yield [key.slice(prefix.length), decode(key, storage.getItem(key)!)]
      }
    },
    set(path, value) {
      storage.setItem(prefix + path, value === null ? REMOVED : FILE + value)
    },
    delete(path) {
      storage.removeItem(prefix + path)
    },
  }
}

// Keeps the file at each route's path, and everything below it, in that route's
// overlay, and every other file in `rest`: the working document per tab, say, and
// the rest for good. The longest matching route wins. An overlay answers only for
// the paths routed to it: a record it holds for any other path is left unread.
function routed(routes: Readonly<Record<string, Overlay>>, rest: Overlay): Overlay {
  const mounts = Object.entries(routes)
    .map(([path, overlay]) => ({ path: parse(path).path, overlay }))
    .sort((a, b) => b.path.length - a.path.length)
  const holds = (mount: string, path: string) => path === mount || path.startsWith(mount + "/")
  const pick = (path: string) => mounts.find(mount => holds(mount.path, path))?.overlay ?? rest
  return {
    *entries() {
      for (const overlay of new Set([...mounts.map(mount => mount.overlay), rest])) {
        for (const entry of overlay.entries()) if (pick(entry[0]) === overlay) yield entry
      }
    },
    set(path, value) {
      pick(path).set(path, value)
    },
    delete(path) {
      pick(path).delete(path)
    },
  }
}

export type { Overlay }
export { routed, webStorage }
