import { command, openEditor, readTheme, settingsPath } from "./session.js";

const el = id => document.getElementById(id);
function start() {
  const fs = openEditor({ storage: localStorage, namespace: "editor-demo" });
  const doc = document.documentElement;
  doc.dataset.theme = readTheme(fs.read(settingsPath));
  fs.watch(settingsPath, ({ after }) => { doc.dataset.theme = readTheme(after, doc.dataset.theme); });

  function open() {
    const text = fs.read(el("path").value);
    el("body").value = text ?? "";
    return text === undefined ? "New file" : "Opened";
  }
  function show(target, action) {
    try { el(target).textContent = action(); }
    catch (error) { el(target).textContent = error.message; }
  }
  open();
  el("open").onclick = () => show("message", open);
  el("editor").onsubmit = event => {
    event.preventDefault();
    show("message", () => fs.write(el("path").value, el("body").value) ? "Saved" : "Unchanged");
  };
  el("restore").onclick = () => show("message", () => {
    const changed = fs.reset(el("path").value);
    open();
    return changed ? "Reset" : "Unchanged";
  });
  el("terminal").onsubmit = event => {
    event.preventDefault();
    show("result", () => command(fs, el("cmd").value));
  };
}
try { start(); }
catch (error) { el("message").textContent = error.message; }
