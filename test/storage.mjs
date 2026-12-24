// A real, enumerable string store with an adjustable UTF-16 quota and a
// read-only switch. Quota is checked before modifying any record.
export class CapacityStorage {
  #data = new Map()
  capacity = Infinity
  readonly = false

  get length() { return this.#data.size }
  key(index) { return [...this.#data.keys()][index] ?? null }
  getItem(key) { return this.#data.get(String(key)) ?? null }

  #allow() {
    if (this.readonly) throw new DOMException("Read-only area", "SecurityError")
  }

  setItem(key, value) {
    this.#allow()
    key = String(key)
    value = String(value)
    let size = key.length + value.length
    for (const [k, v] of this.#data) if (k !== key) size += k.length + v.length
    if (size > this.capacity) throw new DOMException("Area full", "QuotaExceededError")
    this.#data.set(key, value)
  }

  removeItem(key) {
    this.#allow()
    this.#data.delete(String(key))
  }

  clear() {
    this.#allow()
    this.#data.clear()
  }
}
