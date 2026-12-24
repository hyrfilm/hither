import { test } from "node:test";
import assert from "node:assert/strict";
import fc from "fast-check";
import { openVfs, memoryStorage } from "../dist/index.js";

const paths = ["/one/a", "/one/b", "/ones/b", "/two/deep/x", "/two/deeper/y", "/z", "/__proto__", "/toString"];
const files = { "/one/a": "a", "/one/b": "", "/two/deep/x": "x" };
const op = fc.record({
  kind: fc.constantFrom("write", "rm", "reset", "reopen"),
  path: fc.constantFrom(...paths),
  text: fc.oneof(fc.string(), fc.constantFrom("", "a", "x", "📄", "\0")),
});

test("model-based operation histories agree on listings, reads, changes, events and durability", () => {
  fc.assert(fc.property(fc.array(op, { minLength: 1, maxLength: 90 }), steps => {
    const opts = { files, persist: { namespace: "model", storage: memoryStorage() } };
    let fs = openVfs(opts);
    const expected = new Map(Object.entries(files));
    const actualEvents = [];
    const subscribe = () => fs.watch("/", event => actualEvents.push(event));
    subscribe();
    for (const { kind, path, text } of steps) {
      const before = expected.get(path);
      let after = before;
      if (kind === "reopen") {
        fs = openVfs(opts);
        subscribe();
      } else {
        if (kind === "write") after = text;
        else if (kind === "rm") after = undefined;
        else after = files[path];
        if (after === undefined) expected.delete(path);
        else expected.set(path, after);
        const changed = before !== after;
        assert.equal(kind === "write" ? fs.write(path, text) : fs[kind](path), changed);
        assert.deepEqual(actualEvents.splice(0), changed ? [{ op: kind, path, before, after }] : []);
      }

      // Independent oracle walks direct children of the visible records plus the
      // permanent directories in the original bundle.
      const dirs = new Set(["/"]);
      for (const p of [...Object.keys(files), ...expected.keys()]) {
        const segments = p.split("/");
        for (let i = 2; i < segments.length; i++) dirs.add(segments.slice(0, i).join("/"));
      }
      const fresh = openVfs(opts);
      for (const handle of [fs, fresh]) {
        for (const p of paths) assert.equal(handle.read(p), expected.get(p));
        for (const dir of dirs) {
          const children = [...dirs, ...expected.keys()].filter(p =>
            p !== "/" && (p.slice(0, p.lastIndexOf("/")) || "/") === dir);
          assert.deepEqual(handle.list(dir), children.sort().map(p => ({
            name: p.split("/").at(-1), kind: dirs.has(p) ? "directory" : "file",
          })));
        }
      }
    }
  }), { seed: 571902, numRuns: 300 });
});

test("generated path aliases share one identity across reopen, traversal and collisions", () => {
  const name = fc.oneof(fc.stringMatching(/^[a-zA-Z0-9_]{1,14}$/), fc.constantFrom("__proto__", "▩", "a b", "%2F"));
  fc.assert(fc.property(fc.array(name, { minLength: 1, maxLength: 8 }), fc.string(), (segments, text) => {
    const opts = { persist: { storage: memoryStorage(), namespace: "paths" } };
    const fs = openVfs(opts);
    const path = "/" + segments.join("/");
    const alias = "/./skip/../" + segments.join("//./") + "/";
    fs.write(alias, text);
    assert.equal(openVfs(opts).read(path), text);
    assert.throws(() => fs.write(path + "/more", "x"), { code: "ENOTDIR" });
    assert.throws(() => fs.write(path + "/../".repeat(segments.length + 1), "x"), { code: "EINVAL" });
    fs.rm(path);
    assert.deepEqual(openVfs(opts).list(), []);
  }), { seed: 86501, numRuns: 500 });
});
