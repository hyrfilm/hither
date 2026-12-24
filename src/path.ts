export function parse(input: string) {
  if (typeof input !== "string" || !input.startsWith("/") || /[\\\u0000-\u001f\u007f]/.test(input))
    throw new TypeError("Expected an absolute path without backslashes or control characters")

  const parts: string[] = []
  for (const part of input.split("/")) {
    if (!part || part === ".") continue
    if (part === "..") {
      if (!parts.pop()) throw new TypeError("Path leaves root")
    } else parts.push(part)
  }
  const path = "/" + parts.join("/")
  const directory = /\/(?:\.{1,2})?$/.test(input)
  return { path, parts, directory }
}

export function filePath(input: string) {
  const parsed = parse(input)
  if (parsed.directory) throw new TypeError(`Expected a file path: ${input}`)
  return parsed
}
