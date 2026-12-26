import { coded } from "./errors.js"
import { filePath, parse } from "./path.js"
import type { Overlay } from "./storage.js"
import { type Change, subscriptions } from "./watch.js"

// What the user's layer holds for a file: new text, null for "removed", or nothing.
type Edit = string | null | undefined
type File = { path: string; base: string | undefined; edit: Edit }
type Directory = Map<string, Directory | File>
type Path = ReturnType<typeof parse>
type Entry = { name: string; kind: "file" | "directory"; path: string }

function checkText(value: unknown) {
  if (typeof value !== "string") throw coded(new TypeError("Expected file contents to be a string"), "EINVAL")
}

// The text a reader sees: the user's edit if there is one, otherwise the bundled text.
function visible(file?: File) {
  if (file?.edit === undefined) return file?.base
  return file.edit ?? undefined
}

// Iterative so listing and resetting work at the same depths as reading and writing.
function* filesUnder(node: Directory | File) {
  const pending = [node]
  while (pending.length) {
    const next = pending.pop()!
    if (next instanceof Map) {
      for (const child of next.values()) pending.push(child)
    } else yield next
  }
}

function hasVisible(node: Directory | File) {
  for (const file of filesUnder(node)) if (visible(file) !== undefined) return true
  return false
}

/** Opens bundled files under a layer of the user's edits. The overlay has one writer. */
function createVfs({
  files = {},
  overlay = new Map<string, string | null>(),
}: {
  files?: Readonly<Record<string, string>>
  overlay?: Overlay
} = {}) {
  const root: Directory = new Map()
  const { watch, notify } = subscriptions()

  function lookup({ parts, path }: Path, blocked: "throw" | "skip" = "throw") {
    let node: Directory | File | undefined = root
    for (const part of parts) {
      // A bundled file keeps its place even while removed, so nothing can be stored below it.
      if (!(node instanceof Map)) {
        if (blocked === "skip") return undefined
        throw coded(new RangeError(`A file is in the way: ${path}`), "ENOTDIR")
      }
      node = node.get(part)
      if (!node) break
    }
    return node
  }

  function fileAt(target: Path) {
    const node = lookup(target)
    if (node instanceof Map) throw coded(new RangeError(`Is a directory: ${target.path}`), "EISDIR")
    return node
  }

  // Only create directories after storage succeeds. Prune those left without a file in either layer.
  function install({ parts }: Path, file: File) {
    let dir = root
    const parents: [Directory, string][] = []
    for (const part of parts.slice(0, -1)) {
      let child = dir.get(part)
      if (!(child instanceof Map)) {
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

  for (const [input, value] of Object.entries(files)) {
    const target = filePath(input)
    checkText(value)
    if (fileAt(target)) throw coded(new RangeError(`Bundled twice: ${target.path}`), "EEXIST")
    install(target, { path: target.path, base: value, edit: undefined })
  }

  for (const [input, edit] of overlay.entries()) {
    // A noncanonical key could be read under one name and reset under another.
    let target
    try {
      target = filePath(input)
    } catch {
      throw coded(new Error(`Invalid overlay path: ${String(input)}`), "ECORRUPT")
    }
    if (target.path !== input || (edit !== null && typeof edit !== "string"))
      throw coded(new Error(`Invalid overlay record: ${input}`), "ECORRUPT")

    // A removal only applies to a bundled file. An update may have turned
    // its old path into a directory, or one of its parents into a file.
    if (edit === null) {
      const file = lookup(target, "skip")
      if (file && !(file instanceof Map) && file.base !== undefined) file.edit = null
    } else {
      install(target, { path: target.path, base: fileAt(target)?.base, edit })
    }
  }

  // Stores the edit first, so a storage failure leaves everything as it was.
  function commit(kind: Change["kind"], target: Path, file: File | undefined, edit: Edit) {
    const before = visible(file)
    if (edit === undefined) overlay.delete(target.path)
    else overlay.set(target.path, edit)
    const next = { path: target.path, base: file?.base, edit }
    install(target, next)
    const after = visible(next)
    if (before !== after) notify({ kind, path: target.path, before, after })
  }

  return {
    /** The file's text, or undefined when there is no such file. */
    read(path: string) {
      return visible(fileAt(filePath(path)))
    },

    /** Lists visible direct children in name order. Missing directories return an empty array. */
    list(path = "/"): Entry[] {
      const target = parse(path)
      const node = lookup(target)
      if (!node) return []
      if (!(node instanceof Map)) {
        if (visible(node) === undefined) return []
        throw coded(new RangeError(`Is a file: ${target.path}`), "ENOTDIR")
      }
      const entries: Entry[] = []
      const prefix = target.path === "/" ? "/" : target.path + "/"
      for (const [name, child] of node) {
        if (!hasVisible(child)) continue
        entries.push({ name, kind: child instanceof Map ? "directory" : "file", path: prefix + name })
      }
      return entries.sort((a, b) => (a.name < b.name ? -1 : 1))
    },

    /** Creates or replaces a file. Writing the bundled text back drops the user's edit. False when nothing changed. */
    write(path: string, value: string) {
      const target = filePath(path)
      checkText(value)
      const file = fileAt(target)
      if (visible(file) === value) return false
      commit("write", target, file, value === file?.base ? undefined : value)
      return true
    },

    /** Removes a user's file, or hides a bundled one. False when there was no such file. */
    rm(path: string) {
      const target = filePath(path)
      const file = fileAt(target)
      if (visible(file) === undefined) return false
      commit("rm", target, file, file?.base === undefined ? undefined : null)
      return true
    },

    /** Drops edits at and below this path, one file at a time in path order. False for an untouched path. */
    reset(path: string) {
      const scope = parse(path)
      const node = lookup(scope)
      if (!node) return false
      // Select paths once. A listener can change a later file before its turn.
      const paths: string[] = []
      for (const file of filesUnder(node)) if (file.edit !== undefined) paths.push(file.path)
      for (const path of paths.sort()) {
        const target = parse(path)
        const file = lookup(target, "skip")
        if (file && !(file instanceof Map) && file.edit !== undefined) commit("reset", target, file, undefined)
      }
      return paths.length > 0
    },

    /** Calls the listener after each change at or below a path. Returns the function that stops it. */
    watch,
  }
}

type Vfs = ReturnType<typeof createVfs>

/** The getItem, setItem and removeItem a store's persistence asks for, with a file path as the key. */
function asStorage({ read, write, rm }: Pick<Vfs, "read" | "write" | "rm">) {
  return {
    getItem: (path: string) => read(path) ?? null,
    setItem(path: string, value: string) {
      write(path, value)
    },
    removeItem(path: string) {
      rm(path)
    },
  }
}

export type { Vfs }
export { asStorage, createVfs }
