import { test } from "node:test";
import assert from "node:assert/strict";
import { openVfs, memoryStorage, VfsError } from "../dist/index.js";

const code = expected => error => error instanceof VfsError && error.code === expected;
const persist = (storage = memoryStorage(), namespace = "A") => ({ storage, namespace });
const row = (name, kind = "file") => ({ name, kind });

test("canonical paths, empty text, fresh listings and detached defaults", () => {
  const files = { "/b//body.txt": "", "/b/.profile": "p", "/A": "a", "/__proto__": "safe" };
  const fs = openVfs({ files });
  files["/A"] = "elsewhere";
  assert.equal(fs.read("///x/../A/"), "a");
  assert.equal(fs.read("/b/./body.txt"), "");
  assert.equal(fs.read("/b/no-file"), undefined);
  assert.equal(fs.read("/__proto__"), "safe");
  fs.list()[0].name = "mutated";
  assert.deepEqual(fs.list(), [row("A"), row("__proto__"), row("b", "directory")]);
  assert.deepEqual(fs.list("///b/"), [row(".profile"), row("body.txt")]);
  fs.write("/b/a ..", "spaces");
  fs.write("/b/%2e%2e", "literal");
  assert.equal(fs.read("/b/%2e%2e"), "literal");
  fs.write("/b/é", "precomposed");
  fs.write("/b/e\u0301", "decomposed");
  assert.notEqual(fs.read("/b/é"), fs.read("/b/e\u0301"));
});

test("reject malformed inputs, aliases and shape collisions in either order", () => {
  const fs = openVfs();
  for (const path of ["", "relative", "/../x", "/x/../../a", "/x\\b", "/a\0b", "/x\ny", "/\x7f", null, 2]) {
    for (const call of [() => fs.read(path), () => fs.list(path), () => fs.write(path, ""), () => fs.rm(path),
      () => fs.reset(path), () => fs.watch(path, () => {})]) assert.throws(call, code("EINVAL"));
  }
  for (const call of [() => fs.read("/"), () => fs.write("/", ""), () => fs.rm("/"), () => fs.reset("/")]) {
    assert.throws(call, code("EISDIR"));
  }
  assert.throws(() => openVfs({ files: { "/a": "", "/./a": "" } }), code("EEXIST"));
  assert.throws(() => openVfs({ files: { "/a": "", "/a/b": "" } }), code("ENOTDIR"));
  assert.throws(() => openVfs({ files: { "/a/b": "", "/a": "" } }), code("EISDIR"));
  assert.throws(() => openVfs({ files: { "/bad": false } }), code("EINVAL"));
  assert.throws(() => openVfs({ files: [] }), code("EINVAL"));
  assert.throws(() => fs.write("/x", 5), code("EINVAL"));
  assert.throws(() => fs.watch("/", null), code("EINVAL"));
  for (const invalid of [{}, { storage: {}, namespace: "x" }, persist(undefined, "")]) {
    assert.throws(() => openVfs({ persist: invalid }), code("EINVAL"));
  }
});

test("file-only edits, reserved bundle shape and pruning user directories", () => {
  const fs = openVfs({ files: { "/tree/leaf": "x" } });
  assert.throws(() => fs.list("/tree/leaf"), code("ENOTDIR"));
  assert.throws(() => fs.read("/tree"), code("EISDIR"));
  assert.throws(() => fs.rm("/tree"), code("EISDIR"));
  assert.throws(() => fs.reset("/tree"), code("EISDIR"));
  assert.equal(fs.rm("/tree/leaf"), true);
  assert.equal(fs.rm("/tree/leaf"), false);
  assert.deepEqual(fs.list("/tree"), []);
  assert.throws(() => fs.list("/tree/leaf"), code("ENOENT"));
  assert.throws(() => fs.write("/tree", "x"), code("EISDIR"));
  assert.throws(() => fs.write("/tree/leaf/nested", "x"), code("ENOTDIR"));
  assert.equal(fs.write("/draft/sub/one", "1"), true);
  assert.equal(fs.reset("/draft/sub/one"), true);
  assert.throws(() => fs.list("/draft"), code("ENOENT"));
  fs.write("/draft", "file");
  assert.throws(() => fs.read("/draft/sub"), code("ENOTDIR"));
  assert.equal(fs.rm("/draft"), true);
  fs.write("/draft/sub", "file");
  assert.equal(fs.read("/draft/sub"), "file");
  assert.equal(fs.reset("/absent"), false);
});

test("durable overlay, namespaces, empty strings, deletion and reset", () => {
  const storage = memoryStorage();
  storage.setItem("other", "untouched");
  const opts = { files: { "/setting": "base" }, persist: persist(storage, "A") };
  const fs = openVfs(opts);
  const neighbor = openVfs({ ...opts, persist: persist(storage, "A:2") });
  assert.equal(fs.write("/setting", "base"), false);
  assert.equal(storage.length, 1);
  fs.write("/setting", "");
  assert.equal(openVfs(opts).read("/setting"), "");
  assert.equal(neighbor.read("/setting"), "base");
  fs.rm("/setting");
  assert.equal(openVfs(opts).read("/setting"), undefined);
  fs.write("/user", "u");
  fs.reset("/setting");
  assert.equal(openVfs(opts).read("/setting"), "base");
  fs.reset("/user");
  assert.equal(storage.length, 1);
  fs.write("/setting", "different");
  fs.write("/setting", "base");
  assert.equal(fs.reset("/setting"), false);
  assert.equal(storage.key(0), "other");
  assert.equal(storage.key(1), null);
  assert.equal(storage.getItem("other"), "untouched");
  storage.clear();
  assert.equal(storage.length, 0);
});

test("stale handles refuse even no-ops before replacing a newer snapshot", () => {
  const opts = { persist: persist() };
  const a = openVfs(opts), b = openVfs(opts);
  a.write("/a", "1");
  assert.equal(b.read("/a"), undefined);
  for (const act of [() => b.write("/b", "2"), () => b.rm("/missing"), () => b.reset("/a")]) {
    assert.throws(act, code("ESTALE"));
  }
  const fresh = openVfs(opts);
  fresh.write("/b", "2");
  assert.deepEqual(fresh.list(), [row("a"), row("b")]);
});

test("unknown, malformed and colliding overlay data fail closed", () => {
  const store = memoryStorage();
  const opts = { files: { "/base/f": "base" }, persist: persist(store) };
  openVfs(opts).write("/x", "seed");
  const key = store.key(0);
  for (const raw of ["{", "{}", "[9,[]]", "[1,null]", ...[
    [["/bad"]], [["/a", 9]], [["relative", null]], [["/x/..", "text"]],
    [["/a", "x"], ["/a", null]], [["/a/b", "x"], ["/a", null]], [["/base/f/y", "x"]],
    [["/base", null]], [["/a/./b", "x"]],
  ].map(entries => JSON.stringify([1, entries]))]) {
    store.setItem(key, raw);
    assert.throws(() => openVfs(opts), code("ECORRUPT"));
    assert.equal(store.getItem(key), raw);
  }
});

test("a changed bundle keeps existing overrides and tombstones until reset", () => {
  const opts = { files: { "/a": "original", "/b/x": "removed" }, persist: persist() };
  const first = openVfs(opts);
  first.write("/a", "next");
  first.rm("/b/x");
  const later = openVfs({ ...opts, files: { "/a": "next" } });
  const seen = [];
  later.watch("/", change => seen.push(change));
  assert.equal(later.reset("/a"), true);
  assert.deepEqual(later.list("/b"), []);
  assert.equal(later.reset("/b/x"), true);
  assert.throws(() => later.list("/b"), code("ENOENT"));
  assert.deepEqual(seen, []);
});

test("watch exact then ancestors, FIFO commit order, commit-time recipients", () => {
  const opts = { files: { "/dir/a": "0" }, persist: persist() };
  const fs = openVfs(opts);
  const log = [];
  const record = tag => change => log.push([tag, change.after]);
  const stopRoot = fs.watch("/", record("root"));
  fs.watch("/dir", record("dir"));
  fs.watch("/di", record("wrong prefix"));
  fs.watch("/dir/a", change => {
    log.push(["first", change.after]);
    assert.ok(Object.isFrozen(change));
    if (change.after === "1") {
      assert.equal(openVfs(opts).read(change.path), "1");
      fs.write(change.path, "2");
      stopRoot(); // Nested commit already captured root.
      fs.watch("/dir/a", record("late"));
    }
  });
  fs.watch("/dir/./a", record("second"));
  fs.write("/dir/a", "1");
  assert.deepEqual(log, [
    ["first", "1"], ["second", "1"], ["dir", "1"], ["root", "1"],
    ["first", "2"], ["second", "2"], ["dir", "2"], ["root", "2"],
  ]);
  stopRoot();
  log.length = 0;
  fs.reset("/dir/a");
  assert.deepEqual(log, [["first", "0"], ["second", "0"], ["late", "0"], ["dir", "0"]]);
});

test("unsubscribe is idempotent and duplicate registrations are independent", () => {
  const fs = openVfs({ files: { "/d": "base" } });
  const events = [];
  const listen = e => events.push([e.op, e.path, e.before, e.after]);
  const off = fs.watch("/d", listen);
  fs.watch("/d", listen);
  fs.rm("/d");
  off(); off();
  fs.rm("/d");
  fs.reset("/d");
  fs.reset("/d");
  fs.write("/d", "base");
  assert.deepEqual(events, [
    ["rm", "/d", "base", undefined], ["rm", "/d", "base", undefined],
    ["reset", "/d", undefined, "base"],
  ]);
});

test("deep reentrant writes drain iteratively", () => {
  const fs = openVfs();
  let last = 0;
  fs.watch("/", ({ after }) => {
    last = Number(after);
    if (last < 2000) fs.write("/count", String(last + 1));
  });
  fs.write("/count", "1");
  assert.equal(last, 2000);
});
