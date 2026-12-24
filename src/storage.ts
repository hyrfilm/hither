// A Map is already a synchronous, reusable in-memory overlay.
export type Overlay = {
  entries(): Iterable<readonly [string, string | null]>
  set(path: string, value: string | null): void
  delete(path: string): void
}

/** Use one exclusive namespace per filesystem. Opening never modifies storage. */
export function webStorage(storage: Storage, namespace: string): Overlay {
  if (typeof namespace !== "string" || !namespace.trim())
    throw new TypeError("Expected a nonblank storage namespace")

  if (!storage || typeof storage.key !== "function" || typeof storage.getItem !== "function" ||
      typeof storage.setItem !== "function" || typeof storage.removeItem !== "function")
    throw new TypeError("Expected a Web Storage area")

  const prefix = `folio/v1:${JSON.stringify(namespace)}:`
  return {
    *entries() {
      const length = storage.length
      if (!Number.isSafeInteger(length) || length < 0) throw new TypeError("Invalid storage length")
      for (let i = 0; i < length; i++) {
        const key = storage.key(i)
        if (!key?.startsWith(prefix)) continue
        const data = storage.getItem(key)
        if (data === null) throw new Error(`Missing storage entry: ${key}`)
        yield [key.slice(prefix.length), JSON.parse(data)]
      }
    },
    set(path, value) {
      storage.setItem(prefix + path, JSON.stringify(value))
    },
    delete(path) {
      storage.removeItem(prefix + path)
    },
  }
}
