import { openVfs } from "folio-vfs-spike";

export const settingsPath = "/settings/editor.json";
export const notePath = "/notes/welcome.txt";

export function openEditor(persist) {
  return openVfs({
    files: {
      [settingsPath]: '{"theme":"light"}',
      [notePath]: "A line starts here.",
    },
    persist,
  });
}

// Keep invalid draft text editable. Only a value understood by this editor
// can change the active theme. On a fresh session the fallback is light.
export function readTheme(text, fallback = "light") {
  try {
    const theme = JSON.parse(text).theme;
    return theme === "dark" || theme === "light" ? theme : fallback;
  } catch {
    return fallback;
  }
}

// One command per line. Paths here end at the first space. The editor itself
// accepts all VFS paths, including spaces.
export function command(fs, input) {
  const match = /^(ls|cat|put|rm|reset)(?: ([^ ]+))?(?: ([\s\S]*))?$/u.exec(input);
  if (!match) throw Error("Use ls, cat, put, rm or reset");
  const [, op, path, text] = match;
  if (op === "ls" && text === undefined) {
    return fs.list(path ?? "/").map(entry => entry.name + (entry.kind === "directory" ? "/" : "")).join("\n");
  }
  if (!path) throw Error("A path is required");
  if (op === "put" && text !== undefined) return fs.write(path, text) ? "Saved" : "Unchanged";
  if (text !== undefined) throw Error("Unexpected text");
  if (op === "cat") return fs.read(path) ?? "(missing)";
  if (op === "rm" || op === "reset") return fs[op](path) ? "Changed" : "Unchanged";
  throw Error("Use put /path text");
}
