import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const files = [
  "examples/editor/index.html", "examples/editor/session.js", "examples/editor/style.css", "examples/editor/ui.js",
  "dist/index.js", "dist/memory.js", "dist/path.js", "dist/watch.js", "scripts/workload.mjs",
];
const routes = new Map(files.map(file => ["/" + file, new URL("../" + file, import.meta.url)]));
routes.set("/", routes.get("/examples/editor/index.html"));
const types = { html: "text/html", css: "text/css", js: "text/javascript", mjs: "text/javascript" };

export async function serve(port = 0) {
  const server = createServer(async (req, res) => {
    const path = req.url.split("?")[0];
    const file = routes.get(path);
    if (!file) { res.writeHead(404).end(); return; }
    if (path === "/") { res.writeHead(302, { Location: "/examples/editor/index.html" }).end(); return; }
    try {
      const body = await readFile(file);
      res.writeHead(200, {
        "Content-Type": types[file.pathname.split(".").at(-1)] + "; charset=utf-8",
        "Cache-Control": "no-store",
      }).end(body);
    } catch { res.writeHead(500).end("Build the package first."); }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  return { url: "http://127.0.0.1:" + server.address().port, close: () => new Promise(resolve => server.close(resolve)) };
}
