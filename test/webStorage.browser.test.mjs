import { afterEach, describe, expect, test } from "vitest"
import { createVfs, routed, webStorage } from "hither"

const files = { "/note": "original" }
const prefix = 'hither/v1:"hither-test":'
const padding = "hither-test-padding"
const quotaError = expect.objectContaining({ name: "QuotaExceededError" })

// Use the browser's actual limit. Even a one-character removal marker must fail.
// Grow just one test-owned value, then remove it to make space for a retry.
function fill(storage) {
  let size = 0
  for (let step = 8 * 1024 * 1024; step >= 1; step /= 2) {
    const next = size + step
    try {
      storage.setItem(padding, "x".repeat(next))
      size = next
    } catch (error) {
      expect(error).toMatchObject({ name: "QuotaExceededError" })
    }
  }
  expect(() => storage.setItem(padding, "x".repeat(size + 1))).toThrow(quotaError)
}

describe.each(["localStorage", "sessionStorage"])("%s", area => {
  const storage = window[area]
  const open = (namespace = "hither-test") => createVfs({ files, overlay: webStorage(storage, namespace) })
  const ownedKeys = () => Object.keys(storage).filter(key => key.startsWith('hither/v1:"hither-test')).sort()

  afterEach(() => {
    storage.removeItem(padding)
    storage.removeItem("hither-test-unrelated")
    for (const key of ownedKeys()) storage.removeItem(key)
  })

  test("reopens edits, new files and hidden defaults, then restores the bundle", () => {
    const fs = open()
    fs.write("/note", "mine")
    fs.write("/drafts/new", "first draft")
    const next = open()
    expect(next.read("/note")).toBe("mine")
    expect(next.read("/drafts/new")).toBe("first draft")

    next.rm("/note")
    expect(open().read("/note")).toBeUndefined()
    expect(storage.getItem(prefix + "/note")).toBe("-")
    open().reset("/")
    expect(ownedKeys()).toEqual([])
    expect(open().read("/note")).toBe("original")
  })

  test("text survives round trips even when it looks like a removal marker", () => {
    const texts = ["", "-", "=", "null", '"quoted"', "line\nbreak\0", "\ud800", "🔥"]
    const fs = open()
    texts.forEach((text, index) => fs.write(`/file-${index}`, text))
    const next = open()
    expect(texts.map((_, index) => next.read(`/file-${index}`))).toEqual(texts)
  })

  test("each file owns a single tagged record under its canonical path", () => {
    const fs = open()
    fs.write("/large", "x".repeat(1000))
    fs.write("//notes/./small", "a")
    expect(ownedKeys()).toEqual([prefix + "/large", prefix + "/notes/small"])
    expect(storage.getItem(prefix + "/notes/small")).toBe("=a")
    fs.reset("/notes")
    expect(ownedKeys()).toEqual([prefix + "/large"])
  })

  test("a reset touches only its namespace, even with punctuation in names", () => {
    const names = ["hither-test", "hither-test:/b", 'hither-test"/b']
    storage.setItem("hither-test-unrelated", "not a record")
    for (const name of names) open(name).write("/x", name)
    expect(names.map(name => open(name).read("/x"))).toEqual(names)
    open().reset("/")
    expect(open(names[1]).read("/x")).toBe(names[1])
    expect(storage.getItem("hither-test-unrelated")).toBe("not a record")
  })

  test("damaged data identifies the key and leaves the original record intact", () => {
    const key = prefix + "/note"
    storage.setItem(key, "broken")
    expect(() => open()).toThrow(expect.objectContaining({
      code: "ECORRUPT", message: expect.stringContaining(key),
    }))
    expect(storage.getItem(key)).toBe("broken")
  })

  test("full storage refuses both an overwrite and a removal without publishing either", () => {
    const fs = open()
    const heard = []
    fs.watch("/", change => heard.push(change.kind))
    fill(storage)

    for (const change of [() => fs.write("/note", "edit"), () => fs.rm("/note")]) {
      expect(change).toThrow(quotaError)
      expect(fs.read("/note")).toBe("original")
      expect(open().read("/note")).toBe("original")
      expect(fs.list()).toEqual([{ kind: "file", name: "note", path: "/note" }])
      expect(heard).toEqual([])
    }

    storage.removeItem(padding)
    fs.write("/note", "edit")
    expect(open().read("/note")).toBe("edit")
    fs.rm("/note")
    expect(open().read("/note")).toBeUndefined()
    fs.reset("/note")
    expect(open().read("/note")).toBe("original")
    expect(heard).toEqual(["write", "rm", "reset"])
  })

  test("reset still frees a record when storage is full", () => {
    const fs = open()
    fs.write("/note", "mine")
    fill(storage)
    expect(fs.reset("/note")).toBe(true)
    expect(open().read("/note")).toBe("original")
  })
})

test("one handle can keep a document per tab and preferences across visits", () => {
  const tab = webStorage(sessionStorage, "hither-route")
  const shared = webStorage(localStorage, "hither-route")
  const open = () => createVfs({ overlay: routed({ "/draft": tab }, shared) })
  try {
    const fs = open()
    fs.write("/draft", "in this tab")
    fs.write("/draft-copy", "saved")
    expect([...tab.entries()]).toEqual([["/draft", "in this tab"]])
    expect([...shared.entries()]).toEqual([["/draft-copy", "saved"]])
    const next = open()
    expect(next.read("/draft")).toBe("in this tab")
    expect(next.read("/draft-copy")).toBe("saved")
    next.reset("/")
    expect([...tab.entries(), ...shared.entries()]).toEqual([])
  } finally {
    tab.delete("/draft")
    shared.delete("/draft-copy")
  }
})

test("a Web Storage namespace must be explicit", () => {
  expect(() => webStorage(sessionStorage)).toThrow(expect.objectContaining({ code: "EINVAL" }))
})
