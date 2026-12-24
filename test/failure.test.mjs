import { test } from "node:test";
import assert from "node:assert/strict";
import { openVfs, memoryStorage } from "../dist/index.js";

// A working storage area with a deterministic total UTF-16 budget. Replacements
// count only the candidate value. A denied operation never writes a partial value.
class BoundedStorage {
  #area = memoryStorage();
  limit = Infinity;
  writable = true;
  get length() { return this.#area.length; }
  key(i) { return this.#area.key(i); }
  getItem(key) { return this.#area.getItem(key); }
  #requireWritable() {
    if (!this.writable) throw new DOMException("Area is read-only", "SecurityError");
  }
  setItem(key, value) {
    this.#requireWritable();
    let units = key.length + value.length;
    for (let i = 0; i < this.length; ++i) {
      const other = this.key(i);
      if (other !== key) units += other.length + this.getItem(other).length;
    }
    if (units > this.limit) throw new DOMException("Budget exceeded", "QuotaExceededError");
    this.#area.setItem(key, value);
  }
  removeItem(key) { this.#requireWritable(); this.#area.removeItem(key); }
  clear() { this.#requireWritable(); this.#area.clear(); }
}

for (const op of ["write", "rm"]) {
  test("failed durable " + op + " of bundled text leaves live, reopened and watchers consistent", () => {
    const storage = new BoundedStorage();
    const opts = { files: { "/book/title": "bundled" }, persist: { namespace: "test", storage } };
    const fs = openVfs(opts);
    fs.write("/other", "existing override");
    const previous = storage.getItem(storage.key(0));
    const seen = [];
    fs.watch("/book/title", e => seen.push(e));
    fs.watch("/book", e => seen.push(e));
    storage.limit = 0;
    const change = () => op === "rm" ? fs.rm("/book/title") : fs.write("/book/title", "new");
    assert.throws(change, { name: "QuotaExceededError" });
    assert.equal(storage.getItem(storage.key(0)), previous);
    for (const handle of [fs, openVfs(opts)]) {
      assert.equal(handle.read("/book/title"), "bundled");
      assert.deepEqual(handle.list("/book"), [{ name: "title", kind: "file" }]);
      assert.equal(handle.read("/other"), "existing override");
    }
    assert.deepEqual(seen, []);
    storage.limit = Infinity;
    assert.equal(change(), true);
    assert.equal(seen.length, 2);
    for (const handle of [fs, openVfs(opts)]) assert.equal(handle.read("/book/title"), op === "rm" ? undefined : "new");
    assert.equal(fs.reset("/book/title"), true);
    assert.equal(openVfs(opts).read("/book/title"), "bundled");
  });
}

test("failed creation leaks no directory, failed final reset retains user data", () => {
  const storage = new BoundedStorage();
  const opts = { persist: { storage, namespace: "test" } };
  const fs = openVfs(opts);
  const seen = [];
  fs.watch("/", e => seen.push(e.op));
  storage.writable = false;
  assert.throws(() => fs.write("/new/leaf", "file"), { name: "SecurityError" });
  assert.deepEqual(fs.list(), []);
  assert.deepEqual(openVfs(opts).list(), []);
  storage.writable = true;
  fs.write("/new/leaf", "file");
  storage.writable = false;
  assert.throws(() => fs.reset("/new/leaf"), { name: "SecurityError" });
  assert.equal(fs.read("/new/leaf"), "file");
  assert.equal(openVfs(opts).read("/new/leaf"), "file");
  assert.deepEqual(seen, ["write"]);
  storage.writable = true;
  fs.reset("/new/leaf");
  assert.deepEqual(openVfs(opts).list(), []);
  assert.deepEqual(seen, ["write", "reset"]);
});
