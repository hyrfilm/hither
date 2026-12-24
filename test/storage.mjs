/** A deterministic Storage data structure, including injected pre-mutation faults.
 * It stores real snapshots and can be reopened. No spies, stubs, or mock framework. */
export class DeterministicStorage {
  #data = new Map();
  failNextSet;
  failNextGet;
  get length() { return this.#data.size; }
  key(index) { return [...this.#data.keys()][index] ?? null; }
  getItem(key) {
    if (this.failNextGet) {
      const error = this.failNextGet; this.failNextGet = undefined; throw error;
    }
    return this.#data.get(String(key)) ?? null;
  }
  setItem(key, value) {
    if (this.failNextSet) {
      const error = this.failNextSet; this.failNextSet = undefined; throw error;
    }
    this.#data.set(String(key), String(value));
  }
  removeItem(key) { this.#data.delete(String(key)); }
  clear() { this.#data.clear(); }
}
