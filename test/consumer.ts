// Compiled and run outside this checkout against the installed tarball.
import { asStorage, createVfs, routed, webStorage, type Change, type Overlay, type Vfs } from "hither"

const files = { "/theme": "light" }
const edits: Overlay = new Map<string, string | null>()
const open = () => createVfs({
  files,
  overlay: routed({ "/draft": webStorage(sessionStorage, "consumer") }, edits),
})

const fs: Vfs = open()
const changes: Change[] = []
const stop = fs.watch("/", change => changes.push(change))

const storage = asStorage(fs)
storage.setItem("/draft", "hello")
fs.write("/theme", "dark")
stop()

const next = open()
if (asStorage(next).getItem("/draft") !== "hello") throw new Error("Lost the tab's draft")
if (next.read("/theme") !== "dark") throw new Error("Lost the theme")
if (changes.map(change => change.path).join() !== "/draft,/theme") throw new Error("Unexpected watch order")
if (next.list().map(entry => entry.name).join() !== "draft,theme") throw new Error("Unexpected listing")
next.reset("/")

// Type-only checks for consumers writing their own adapters.
function contract(fs: Vfs, change: Change) {
  // @ts-expect-error File contents must already be text.
  fs.write("/theme", { color: "red" })
  // @ts-expect-error Read can also return undefined.
  const text: string = fs.read("/missing")
  // @ts-expect-error Changes are immutable.
  change.after = "another value"
}
