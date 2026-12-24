import { canonical, parents, VfsError } from "./path.js";
import { subscriptions, type Change } from "./watch.js";

export { VfsError } from "./path.js";
export { memoryStorage } from "./memory.js";
export type { Change } from "./watch.js";

type Persistence = {
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  namespace: string;
};
type Options = { files?: Readonly<Record<string, string>>; persist?: Persistence };
type Entry = { name: string; kind: "file" | "directory" };
type LayerValue = string | null;

export function openVfs({ files = {}, persist }: Options = {}) {
  const base = new Map<string, string>();
  let overlay = new Map<string, LayerValue>();
  // Count reserved leaves, including hidden bundled files, below each directory.
  const directories = new Map<string, number>();
  const { watch, publish } = subscriptions();

  const reserved = (path: string) => base.has(path) || overlay.has(path);
  const isDir = (path: string) => path === "/" || directories.has(path);
  const value = (path: string) => overlay.has(path) ? overlay.get(path) ?? undefined : base.get(path);

  function checkParents(path: string) {
    for (const parent of parents(path)) {
      if (reserved(parent)) throw new VfsError("ENOTDIR", "File occupies " + parent);
    }
  }

  function checkLeaf(path: string) {
    if (isDir(path)) throw new VfsError("EISDIR", "Expected a file at " + path);
    checkParents(path);
  }

  function countLeaf(path: string, adjustment: 1 | -1) {
    for (const dir of parents(path)) {
      const count = (directories.get(dir) ?? 0) + adjustment;
      if (count === 0) directories.delete(dir);
      else directories.set(dir, count);
    }
  }

  if (!files || typeof files !== "object" || ![null, Object.prototype].includes(Object.getPrototypeOf(files))) {
    throw new VfsError("EINVAL", "Expected a plain record of bundled files");
  }
  for (const [raw, text] of Object.entries(files)) {
    const path = canonical(raw);
    checkLeaf(path);
    if (base.has(path)) throw new VfsError("EEXIST", "Duplicate bundled path " + path);
    if (typeof text !== "string") throw new VfsError("EINVAL", "Expected text at " + path);
    base.set(path, text);
    countLeaf(path, 1);
  }

  if (persist !== undefined && (!persist || typeof persist.namespace !== "string" || !persist.namespace.length
    || typeof persist.storage?.getItem !== "function" || typeof persist.storage.setItem !== "function"
    || typeof persist.storage.removeItem !== "function")) {
    throw new VfsError("EINVAL", "Persistence requires a storage area and a nonempty namespace");
  }
  const storage = persist?.storage;
  const key = "folio-vfs:1:" + (persist?.namespace ?? "");
  let saved = storage?.getItem(key) ?? null;
  if (saved !== null) {
    try {
      const data: unknown = JSON.parse(saved);
      if (!Array.isArray(data) || data.length !== 2 || data[0] !== 1 || !Array.isArray(data[1])) {
        throw new Error("Expected [1, entries]");
      }
      for (const pair of data[1]) {
        if (!Array.isArray(pair) || pair.length !== 2) throw new Error("Expected an entry pair");
        const [raw, text] = pair;
        const path = canonical(raw);
        if (path !== raw || overlay.has(path) || (text !== null && typeof text !== "string")) {
          throw new Error("Invalid or duplicate overlay entry");
        }
        checkLeaf(path);
        if (!base.has(path)) countLeaf(path, 1);
        overlay.set(path, text);
      }
    } catch (cause) {
      throw new VfsError("ECORRUPT", "Cannot open overlay for " + key, { cause });
    }
  }

  function read(input: string) {
    const path = canonical(input);
    checkLeaf(path);
    return value(path);
  }

  function list(input = "/"): Entry[] {
    const path = canonical(input);
    checkParents(path);
    if (!isDir(path)) {
      if (value(path) !== undefined) throw new VfsError("ENOTDIR", "Expected a directory at " + path);
      throw new VfsError("ENOENT", "Directory missing at " + path);
    }
    const prefix = path === "/" ? "/" : path + "/";
    const entries = new Map<string, Entry["kind"]>();
    function visit(file: string) {
      if (!file.startsWith(prefix)) return;
      const tail = file.slice(prefix.length);
      const slash = tail.indexOf("/");
      if (slash >= 0) entries.set(tail.slice(0, slash), "directory");
      else if (value(file) !== undefined) entries.set(tail, "file");
    }
    for (const file of base.keys()) visit(file);
    for (const file of overlay.keys()) visit(file);
    return [...entries.keys()].sort().map(name => ({ name, kind: entries.get(name)! }));
  }

  function mutate(op: Change["op"], input: string, text?: string) {
    const path = canonical(input);
    checkLeaf(path);
    if (op === "write" && typeof text !== "string") throw new VfsError("EINVAL", "Expected file text");
    if (storage && storage.getItem(key) !== saved) {
      throw new VfsError("ESTALE", "Storage changed since open. Reopen this namespace before editing.");
    }
    const before = value(path);
    let next: LayerValue | undefined;
    if (op === "write") {
      if (before === text) return false;
      next = text === base.get(path) ? undefined : text;
    } else if (op === "rm") {
      if (before === undefined) return false;
      next = base.has(path) ? null : undefined;
    } else if (!overlay.has(path)) {
      return false;
    }

    const wasReserved = reserved(path);
    const candidate = storage ? new Map(overlay) : overlay;
    if (next === undefined) candidate.delete(path);
    else candidate.set(path, next);
    if (storage) {
      const serialized = candidate.size ? JSON.stringify([1, [...candidate]]) : null;
      if (serialized === null) storage.removeItem(key);
      else storage.setItem(key, serialized);
      saved = serialized;
    }
    overlay = candidate;
    if (wasReserved !== reserved(path)) countLeaf(path, wasReserved ? -1 : 1);
    const after = value(path);
    if (before !== after) publish({ op, path, before, after });
    return true;
  }

  return {
    list, read, watch,
    write: (path: string, text: string) => mutate("write", path, text),
    rm: (path: string) => mutate("rm", path),
    reset: (path: string) => mutate("reset", path),
  };
}
