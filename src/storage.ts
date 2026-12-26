import { coded } from "./errors.js"
import { ancestors, parse, storedFilePath } from "./path.js"

/** Synchronous edits keyed by canonical file path. Null hides a bundled file.
 * A failed set or delete must throw without changing the record.
 * Use watch for follow-up writes. Overlay methods must not mutate the same VFS. */
type Overlay = {
  entries(): Iterable<readonly [path: string, text: string | null]>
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

/** Keep edits in localStorage or sessionStorage. Give each namespace one writer. */
function webStorage(storage: Storage, namespace: string): Overlay {
  if (typeof namespace !== "string") throw coded(new TypeError("Expected a storage namespace"), "EINVAL")
  // Quoting the namespace keeps "a" apart from "a:b".
  const prefix = `hither/v1:${JSON.stringify(namespace)}:`
  return {
    *entries() {
      for (let index = 0; index < storage.length; index++) {
        const key = storage.key(index)
        if (!key?.startsWith(prefix)) continue
        const record = storage.getItem(key)
        if (record !== null) yield [key.slice(prefix.length), decode(key, record)]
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

/** Route each file to its nearest matching path or ancestor, falling back to rest. */
function routed(routes: Readonly<Record<string, Overlay>>, rest: Overlay): Overlay {
  const mounts = new Map<string, Overlay>()
  for (const [input, overlay] of Object.entries(routes)) {
    const { path } = parse(input)
    if (mounts.has(path)) throw coded(new RangeError(`Duplicate route: ${path}`), "EEXIST")
    mounts.set(path, overlay)
  }

  function pick(path: string) {
    for (const candidate of ancestors(path)) {
      const overlay = mounts.get(candidate)
      if (overlay) return overlay
    }
    return rest
  }

  return {
    *entries() {
      // Only the current owner contributes a record, even after a routing change.
      for (const overlay of new Set([...mounts.values(), rest])) {
        for (const entry of overlay.entries()) {
          const { path } = storedFilePath(entry[0])
          if (pick(path) === overlay) yield entry
        }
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
