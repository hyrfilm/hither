import { filePath, parse } from "./path.js"
import type { Overlay } from "./storage.js"
import { subscriptions, type Change } from "./watch.js"

export { webStorage } from "./storage.js"
export type { Change } from "./watch.js"

type Edit = string | null | undefined
type File = { base: string | undefined; edit: Edit }
type Directory = Map<string, Directory | File>
type Path = ReturnType<typeof parse>

function text(value: unknown): asserts value is string {
  if (typeof value !== "string") throw new TypeError("Expected file contents to be a string")
}

function visible(file?: File) {
  if (file?.edit === undefined) return file?.base
  return file.edit ?? undefined
}

/** Open a snapshot. Hand one writer exclusive use of the overlay. */
export function createVfs(
  base: Readonly<Record<string, string>> = {},
  overlay: Overlay = new Map<string, string | null>(),
) {
  const root: Directory = new Map()
  const { watch, notify } = subscriptions()

  function lookup({ parts, path }: Path) {
    let node: Directory | File | undefined = root
    for (const part of parts) {
      if (!(node instanceof Map)) throw new RangeError(`Path crosses a file: ${path}`)
      node = node.get(part)
      if (!node) break
    }
    return node
  }

  function fileAt(target: Path) {
    const node = lookup(target)
    if (node instanceof Map) throw new RangeError(`Is a directory: ${target.path}`)
    return node
  }

  // lookup has already ruled out file/directory conflicts. Only attach new
  // directories here, after the backing store accepts the entire operation.
  function install({ parts }: Path, file: File) {
    let dir = root
    const parents: [Directory, string][] = []
    for (const part of parts.slice(0, -1)) {
      let child = dir.get(part) as Directory | undefined
      if (!child) {
        child = new Map()
        dir.set(part, child)
      }
      parents.push([dir, part])
      dir = child
    }
    const name = parts.at(-1)!
    if (file.base !== undefined || file.edit !== undefined) {
      dir.set(name, file)
      return
    }
    dir.delete(name)
    while (!dir.size && parents.length) {
      const [parent, part] = parents.pop()!
      parent.delete(part)
      dir = parent
    }
  }

  if (!base || typeof base !== "object" || Array.isArray(base) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(base)))
    throw new TypeError("Expected a plain record of bundled files")
  if (!overlay || typeof overlay.entries !== "function" ||
      typeof overlay.set !== "function" || typeof overlay.delete !== "function")
    throw new TypeError("Expected a Map or webStorage overlay")

  for (const [input, value] of Object.entries(base)) {
    const target = filePath(input)
    text(value)
    if (fileAt(target)) throw new RangeError(`Duplicate path: ${target.path}`)
    install(target, { base: value, edit: undefined })
  }

  for (const [input, edit] of overlay.entries()) {
    const target = filePath(input)
    if (input !== target.path) throw new TypeError(`Noncanonical stored path: ${input}`)
    if (edit !== null) text(edit)
    const file = fileAt(target)
    if (file?.edit !== undefined) throw new RangeError(`Duplicate edit: ${input}`)
    install(target, { base: file?.base, edit })
  }

  function mutate(kind: Change["kind"], input: string, value?: string) {
    const target = filePath(input)
    const { path } = target
    const file = fileAt(target)
    const before = visible(file)
    const base = file?.base
    let edit: Edit
    if (kind === "write") {
      text(value)
      if (before === value) return false
      edit = value === base ? undefined : value
    } else if (kind === "rm") {
      if (before === undefined) return false
      edit = base === undefined ? undefined : null
    } else if (file?.edit === undefined) return false

    if (edit === undefined) overlay.delete(path)
    else overlay.set(path, edit)
    const next = { base, edit }
    install(target, next)
    notify({ kind, path, before, after: visible(next) })
    return true
  }

  return {
    /** Return text or undefined for a missing or hidden file. */
    read(input: string) {
      return visible(fileAt(filePath(input)))
    },
    /** Sorted direct children, with a final slash on directories. */
    list(input = "/") {
      const target = parse(input)
      const dir = lookup(target)
      if (!dir) return []
      if (!(dir instanceof Map)) throw new RangeError(`Is a file: ${target.path}`)
      const names: string[] = []
      for (const [name, node] of dir) {
        if (node instanceof Map) names.push(name + "/")
        else if (visible(node) !== undefined) names.push(name)
      }
      return names.sort()
    },
    /** Create or replace text. False means no change. */
    write: (path: string, value: string) => mutate("write", path, value),
    /** Hide a bundled file or remove a user file. */
    rm: (path: string) => mutate("rm", path),
    /** Discard an edit or tombstone and reveal any bundled file. */
    reset: (path: string) => mutate("reset", path),
    /** Watch an exact file or a directory subtree ending in /. Returns unsubscribe. */
    watch,
  }
}
