import { createServer } from "node:http"
import { readFile } from "node:fs/promises"
import { once } from "node:events"

// Restrict the loopback playground to the built modules and example assets.
export async function serve(port = 0) {
  const server = createServer(async (req, res) => {
    const path = req.url === "/" ? "/examples/playground/index.html" : req.url
    if (!/^\/(?:dist\/[a-z]+\.js|examples\/(?:consumer\/editor\.mjs|playground\/(?:index\.html|style\.css|app\.mjs))|scripts\/workload\.mjs)$/.test(path)) {
      res.writeHead(404).end()
      return
    }
    const type = path.endsWith(".html") ? "text/html" : path.endsWith(".css") ? "text/css" : "text/javascript"
    try {
      const file = await readFile("." + path)
      res.writeHead(200, { "Content-Type": type + "; charset=utf-8" }).end(file)
    } catch { res.writeHead(404).end() }
  })
  server.listen(port, "127.0.0.1")
  await once(server, "listening")
  return { server, url: "http://127.0.0.1:" + server.address().port }
}

if (process.argv.includes("--demo")) console.log((await serve(4173)).url)
