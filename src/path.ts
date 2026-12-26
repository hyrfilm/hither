import { coded } from "./errors.js"

// Paths are absolute and lexical: "/a//b/./c/.." is "/a/b", whatever is stored there.
function parse(input: string) {
  if (typeof input !== "string" || !input.startsWith("/") || /[\\\u0000-\u001f\u007f]/.test(input))
    throw coded(new TypeError("Expected an absolute path without backslashes or control characters"), "EINVAL")

  const parts: string[] = []
  for (const part of input.split("/")) {
    if (!part || part === ".") continue
    if (part === "..") {
      if (!parts.pop()) throw coded(new TypeError(`Path leaves the root: ${input}`), "EINVAL")
    } else parts.push(part)
  }
  // A final slash, "." or ".." can only name a directory.
  const directory = /\/(?:\.{1,2})?$/.test(input)
  return { path: "/" + parts.join("/"), parts, directory }
}

function filePath(input: string) {
  const parsed = parse(input)
  if (parsed.directory) throw coded(new TypeError(`Expected a file path: ${input}`), "EINVAL")
  return parsed
}

// From the most specific path to root, shared by watchers and storage routes.
function* ancestors(path: string) {
  while (true) {
    yield path
    if (path === "/") return
    path = path.slice(0, path.lastIndexOf("/")) || "/"
  }
}

export { ancestors, filePath, parse }
