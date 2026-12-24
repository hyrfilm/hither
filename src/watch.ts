import { parse } from "./path.js"

export type Change = Readonly<{
  kind: "write" | "rm" | "reset"
  path: string
  before: string | undefined
  after: string | undefined
}>

type Listener = (change: Change) => void

export function subscriptions() {
  const groups = new Map<string, Set<{ run: Listener }>>()
  const queue: { change: Change; listeners: Listener[] }[] = []

  function watch(input: string, run: Listener) {
    if (typeof run !== "function") throw new TypeError("Expected a listener")
    const { path, directory } = parse(input)
    const key = directory && path !== "/" ? path + "/" : path
    const group = groups.get(key) ?? new Set()
    const slot = { run }
    group.add(slot)
    groups.set(key, group)
    return () => {
      if (group.delete(slot) && !group.size) groups.delete(key)
    }
  }

  function notify(change: Change) {
    if (!groups.size) return
    const listeners: Listener[] = []
    let key = change.path
    while (true) {
      for (const slot of groups.get(key) ?? []) listeners.push(slot.run)
      if (key === "/") break
      // Skip a possible terminal slash, then include the parent's slash.
      key = key.slice(0, key.lastIndexOf("/", key.length - 2) + 1)
    }

    // Snapshot at commit. A nested mutation appends to the active drain.
    queue.push({ change: Object.freeze(change), listeners })
    if (queue.length > 1) return
    for (const event of queue) {
      for (const run of event.listeners) {
        try {
          run(event.change)
        } catch (error) {
          queueMicrotask(() => { throw error })
        }
      }
    }
    queue.length = 0
  }

  return { watch, notify }
}
