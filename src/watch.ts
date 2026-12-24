import { canonical, parents, VfsError } from "./path.js";

export type Change = Readonly<{
  op: "write" | "rm" | "reset";
  path: string;
  before: string | undefined;
  after: string | undefined;
}>;

type Listener = (change: Change) => void;

export function subscriptions() {
  const byPath = new Map<string, Set<Listener>>();
  const queue: { change: Change; listeners: Listener[] }[] = [];
  let draining = false;

  function watch(path: string, listener: Listener) {
    const key = canonical(path);
    if (typeof listener !== "function") throw new VfsError("EINVAL", "Expected a watch callback");
    const group = byPath.get(key) ?? new Set<Listener>();
    byPath.set(key, group);
    // Each registration has its own identity, even with the same callback.
    const registration: Listener = change => listener(change);
    group.add(registration);
    return () => {
      if (group.delete(registration) && group.size === 0) byPath.delete(key);
    };
  }

  function publish(change: Change) {
    const listeners = [...(byPath.get(change.path) ?? [])];
    for (const dir of parents(change.path)) {
      for (const listener of byPath.get(dir) ?? []) listeners.push(listener);
    }
    if (!listeners.length) return;
    queue.push({ change: Object.freeze(change), listeners });
    if (draining) return;
    draining = true;
    try {
      // Commits made during delivery append to this same queue.
      for (const item of queue) {
        for (const listener of item.listeners) {
          try {
            listener(item.change);
          } catch (error) {
            queueMicrotask(() => { throw error; });
          }
        }
      }
    } finally {
      queue.length = 0;
      draining = false;
    }
  }
  return { watch, publish };
}
