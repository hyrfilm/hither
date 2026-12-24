import { openVfs } from "../dist/index.js";

// The exact same function runs in V8/Node and on the browser's main thread.
export function workload(storage) {
  const keys = Array.from({ length: 1000 }, (_, i) =>
    "/d" + (i % 10) + "/f" + String(i).padStart(4, "0") + ".txt");
  const files = Object.fromEntries(keys.map((p, i) => [p, "default " + i]));
  const opts = { files, persist: { storage, namespace: "bench" } };
  const phases = {};
  const time = (name, fn) => {
    const start = performance.now();
    const result = fn();
    phases[name] = performance.now() - start;
    return result;
  };
  const fs = time("initialOpen", () => openVfs(opts));
  const readAll = () => {
    let count = 0;
    for (const p of keys) count += fs.read(p).length;
    return count;
  };
  readAll();
  const chars = time("warmRead1000", readAll);
  const added = Array.from({ length: 250 }, (_, i) => "/d" + (i % 10) + "/u" + i + ".txt");
  time("write1000", () => {
    for (let i = 0; i < 500; i++) fs.write(keys[i], "override " + i);
    for (const p of added) fs.write(p, "draft");
    for (const p of added) fs.write(p, "saved");
  });
  time("rm100", () => { for (let i = 0; i < 100; i++) fs.rm(keys[i]); });
  time("reset100", () => { for (let i = 0; i < 100; i++) fs.reset(keys[i]); });
  const entries = time("list11", () => {
    let count = 0;
    for (const { name } of fs.list()) count += fs.list("/" + name).length;
    return count;
  });
  const fresh = time("reopen", () => openVfs(opts));
  if (chars !== 10890 || entries !== 1250 || fresh.read(keys[0]) !== "default 0" ||
      fresh.read(keys[100]) !== "override 100" || fresh.read(added[249]) !== "saved") {
    throw Error("Benchmark state verification failed");
  }
  return phases;
}
