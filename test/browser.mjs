// Runs every example in a real browser, against its own Web Storage, and prints what each one logs.
// Set CHROMIUM to a browser's path when Playwright's own is not installed.
import assert from "node:assert/strict"
import { once } from "node:events"
import { readdirSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { createServer } from "node:http"
import { chromium } from "playwright-core"

// The empty icon stops the browser asking for one.
const PAGE = '<!doctype html><link rel="icon" href="data:,"><script type="importmap">{ "imports": { "hither": "/dist/index.js" } }</script>'
const served = /^\/(?:dist|examples)\/[\w.-]+\.m?js$/

const server = createServer(async (request, response) => {
  if (request.url === "/") return response.writeHead(200, { "Content-Type": "text/html" }).end(PAGE)
  if (!served.test(request.url)) return response.writeHead(404).end()
  response.writeHead(200, { "Content-Type": "text/javascript" }).end(await readFile("." + request.url))
})
server.listen(0, "127.0.0.1")
await once(server, "listening")

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
const page = await browser.newPage()
const errors = []
page.on("pageerror", error => errors.push(error.message))
page.on("console", message => console.log(" ", message.text()))
await page.goto(`http://127.0.0.1:${server.address().port}/`)
console.log(`Chromium ${browser.version()}`)

for (const example of readdirSync("examples").filter(name => name.endsWith(".mjs") && name !== "run.mjs").sort()) {
  console.log(`\n== ${example}`)
  await page.evaluate(path => import(path), `/examples/${example}`)
}

await browser.close()
server.close()
assert.deepEqual(errors, [])
