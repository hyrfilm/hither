import { coded } from "./errors.js"
import { filePath, parse } from "./path.js"
import type { Overlay } from "./storage.js"
import { type Change, subscriptions } from "./watch.js"

// What the user's layer holds for a file: new text, null for "removed", or nothing.
type Edit = string | null | undefined
type File = { base: string | undefined; edit: Edit }
type Directory = Map<string, Directory | File>
type Path = Pick<ReturnType<typeof parse>, "path" | "parts">
type Entry = { name: string; kind: "file" | "directory"; path: string }

function text(value: unknown): asserts value is string {
  if (typeof value !== "string") throw coded(new TypeError("Expected file contents to be a string"), "EINVAL")
}

// The text a reader sees: the user's edit if there is one, otherwise the bundled text.
function visible(file?: File) {
  if (file?.edit === undefined) return file?.base
  return file.edit ?? undefined
}

function hasVisible(node: Directory | File): boolean {
  if (!(node instanceof Map)) return visible(node) !== undefined
  for (const child of node.values()) if (hasVisible(child)) return true
  return false
}

// Every file the user has edited or removed at or below a node, with its path.
function* edited(node: Directory | File, parts: string[]): Generator<[Path, File]> {
  if (node instanceof Map) {
    for (const [name, child] of node) yield* edited(child, [...parts, name])
  } else if (node.edit !== undefined) yield [{ path: "/" + parts.join("/"), parts }, node]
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

  function lookup({ parts, path }: Path) {
    let node: Directory | File | undefined = root
    for (const part of parts) {
      // A bundled file keeps its place even while removed, so nothing can be stored below it.
      if (!(node instanceof Map)) throw coded(new RangeError(`A file is in the way: ${path}`), "ENOTDIR")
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

  // Puts a file in the tree, or takes it out once neither layer holds it, along with the directories that emptied.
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

  for (const [input, value] of Object.entries(files)) {
    const target = filePath(input)
    text(value)
    if (fileAt(target)) throw coded(new RangeError(`Bundled twice: ${target.path}`), "EEXIST")
    install(target, { base: value, edit: undefined })
  }

  for (const [input, edit] of overlay.entries()) {
    const target = parse(input)
    const base = fileAt(target)?.base
    // A removal of a file the bundle no longer ships has nothing left to hide.
    if (edit !== null || base !== undefined) install(target, { base, edit })
  }

  // Stores the edit first, so a storage failure leaves everything as it was.
  function commit(kind: Change["kind"], target: Path, file: File | undefined, edit: Edit) {
    const before = visible(file)
    if (edit === undefined) overlay.delete(target.path)
    else overlay.set(target.path, edit)
    const next = { base: file?.base, edit }
    install(target, next)
    const after = visible(next)
    if (before !== after) notify({ kind, path: target.path, before, after })
  }

  return {
    /** The file's text, or undefined when there is no such file. */
    read(path: string) {
      return visible(fileAt(filePath(path)))
    },

    /** What a directory holds, each entry with its name and full path, sorted by name. A directory nobody has put a file in is empty. */
    list(path = "/"): Entry[] {
      const target = parse(path)
      const node = lookup(target)
      if (!node) return []
      if (!(node instanceof Map)) {
        if (visible(node) === undefined) return []
        throw coded(new RangeError(`Is a file: ${target.path}`), "ENOTDIR")
      }
      const entries: Entry[] = []
      for (const [name, child] of node) {
        if (hasVisible(child)) entries.push({ name, kind: child instanceof Map ? "directory" : "file", path: "/" + [...target.parts, name].join("/") })
      }
      return entries.sort((a, b) => (a.name < b.name ? -1 : 1))
    },

    /** Creates or replaces a file. Writing the bundled text back drops the user's edit. False when nothing changed. */
    write(path: string, value: string) {
      const target = filePath(path)
      text(value)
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

    /** Drops the user's edits to a file, or to every file in a directory, and shows the bundled files again. */
    reset(path: string) {
      const scope = parse(path)
      const node = lookup(scope)
      if (!node) return false
      // Collected first: dropping an edit can take its file, and emptied directories, out of the tree.
      const edits = [...edited(node, scope.parts)].sort(([a], [b]) => (a.path < b.path ? -1 : 1))
      for (const [target, file] of edits) commit("reset", target, file, undefined)
      return edits.length > 0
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

export type { Change, Overlay, Vfs }
export { asStorage, createVfs }
export { routed, webStorage } from "./storage.js"
