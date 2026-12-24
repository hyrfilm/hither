export class VfsError extends Error {
  constructor(
    readonly code: "EINVAL" | "EISDIR" | "ENOTDIR" | "ENOENT" | "EEXIST" | "ECORRUPT" | "ESTALE",
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "VfsError";
  }
}

export function canonical(path: string) {
  if (typeof path !== "string" || !path.startsWith("/") || /[\\\x00-\x1f\x7f]/u.test(path)) {
    throw new VfsError("EINVAL", "Expected an absolute path without backslashes or control characters");
  }
  const parts: string[] = [];
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (!parts.length) throw new VfsError("EINVAL", "Path climbs above root");
      parts.pop();
    } else {
      parts.push(part);
    }
  }
  return "/" + parts.join("/");
}

// Nearest parent first, ending at the root. Root itself has no parent.
export function* parents(path: string) {
  while (path !== "/") {
    path = path.slice(0, path.lastIndexOf("/")) || "/";
    yield path;
  }
}
