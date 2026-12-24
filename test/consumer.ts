import { createVfs, webStorage, type Change } from "folio-vfs-local"

const fs = createVfs({ "/a": "x" }, new Map<string, string | null>())
const text: string | undefined = fs.read("/a")
const stop: () => void = fs.watch("/", (change: Change) => {
  const kind: "write" | "rm" | "reset" = change.kind
  const value: string | undefined = change.after
  // @ts-expect-error events are immutable
  change.path = "/changed"
})
stop()
const names: string[] = fs.list("/")
const changed: boolean = fs.write("/b", text ?? "")
const durable = createVfs({}, webStorage(localStorage, "tab"))
durable.rm("/b")
durable.reset("/a")
// @ts-expect-error only text is supported
durable.write("/a", { value: 1 })
// @ts-expect-error a namespace must be explicit
webStorage(sessionStorage)
