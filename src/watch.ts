import { coded } from "./errors.js"
import { ancestors, parse } from "./path.js"

type Change = Readonly<{
  kind: "write" | "rm" | "reset"
  path: string
  before: string | undefined
  after: string | undefined
}>

type Listener = (change: Change) => void
type Subscription = { run: Listener; active: boolean }

function subscriptions() {
  const byPath = new Map<string, Set<Subscription>>()
  const queue: { change: Change; subscribers: Subscription[] }[] = []

  // A watch covers its path and everything below it.
  function watch(path: string, listener: Listener) {
    if (typeof listener !== "function") throw coded(new TypeError("Expected a listener"), "EINVAL")
    const watched = parse(path).path
    const group = byPath.get(watched) ?? new Set()
    const subscription = { run: listener, active: true }
    group.add(subscription)
    byPath.set(watched, group)
    return () => {
      subscription.active = false
      if (group.delete(subscription) && !group.size) byPath.delete(watched)
    }
  }

  function notify(change: Change) {
    if (!byPath.size) return
    // The file's own watchers first, then each directory above it, up to the root.
    const subscribers: Subscription[] = []
    for (const path of ancestors(change.path)) {
      for (const subscription of byPath.get(path) ?? []) subscribers.push(subscription)
    }

    // Nested writes are stored immediately. Only the outer call drains this queue.
    queue.push({ change: Object.freeze(change), subscribers })
    if (queue.length > 1) return
    for (const event of queue) {
      for (const subscription of event.subscribers) {
        if (!subscription.active) continue
        try {
          subscription.run(event.change)
        } catch (error) {
          // The change is already stored and the other listeners still run; the failure surfaces as an uncaught error.
          queueMicrotask(() => { throw error })
        }
      }
    }
    queue.length = 0
  }

  return { watch, notify }
}

export type { Change }
export { subscriptions }
