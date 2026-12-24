import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { chromium } from "playwright-core"
import { serve } from "./serve.mjs"

const executablePath = process.env.CHROMIUM || ["/usr/bin/chromium", "/usr/bin/google-chrome"].find(existsSync)
const browser = await chromium.launch({ executablePath })
const { server, url } = await serve()
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 } })
  const errors = []
  page.on("pageerror", error => errors.push(error.message))
  console.log("Chromium", browser.version())
  await page.goto(url)
  if (process.argv.includes("--bench")) {
    const data = await page.evaluate(async () => {
      const { workload } = await import("/scripts/workload.mjs")
      const { webStorage } = await import("folio-vfs-local")
      // A new isolated browser context owns this origin.
      return workload(() => {
        localStorage.clear()
        return webStorage(localStorage, "bench")
      })
    })
    console.log(JSON.stringify(data))
  } else {
    await exercise(page)
    await quota(page)
    assert.deepEqual(errors, [])
    const errorEvent = page.waitForEvent("pageerror")
    const observed = await page.evaluate(async () => {
      const { createVfs } = await import("folio-vfs-local")
      const fs = createVfs()
      const seen = []
      fs.watch("/", () => { throw new Error("broken subscriber") })
      fs.watch("/", e => seen.push(e.after))
      return [fs.write("/x", "ok"), fs.read("/x"), ...seen]
    })
    assert.deepEqual(observed, [true, "ok", "ok"])
    assert.equal((await errorEvent).message, "broken subscriber")
    assert.deepEqual(errors, ["broken subscriber"])
    console.log("PASS  subscriber errors surface after the other callbacks and the commit")
  }
} finally {
  await browser.close()
  server.close()
}

async function exercise(page) {
  const body = page.getByLabel("File contents")
  const click = name => page.getByRole("button", { name, exact: true }).click()
  const run = async line => {
    await page.getByLabel("$", { exact: true }).fill(line)
    await click("Run")
  }
  const original = await body.inputValue()
  assert.match(original, /^Welcome/)
  if (process.env.FOLIO_CAPTURE) await page.screenshot({ path: process.env.FOLIO_CAPTURE, fullPage: true })
  await body.fill("a new draft")
  await click("Save")
  await page.reload()
  assert.equal(await body.inputValue(), "a new draft")
  await click("Remove")
  await page.reload()
  assert.equal(await body.inputValue(), "")
  assert.equal(await page.getByText("welcome.txt", { exact: true }).count(), 0)
  await click("Reset")
  assert.equal(await body.inputValue(), original)
  await run("write /editor/size.json 25")
  assert.equal(await body.evaluate(el => el.style.fontSize), "25px")
  await run("write /editor/size.json {")
  await page.reload()
  assert.ok(await page.getByRole("alert").isVisible())
  assert.equal(await body.evaluate(el => el.style.fontSize), "18px")
  await run("reset /editor/size.json")
  assert.ok(await page.locator("#warning").isHidden())
  await run("write /notes/fresh.txt round trip")
  await click("fresh.txt")
  assert.equal(await body.inputValue(), "round trip")
  await run("cat /notes/fresh.txt")
  assert.match(await page.locator("#log").innerText(), /round trip$/)
  await page.setViewportSize({ width: 375, height: 800 })
  await click("Reset")
  assert.equal(await body.inputValue(), "")
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375)
  console.log("PASS  editor, settings validation, terminal, reload, tombstone, reset, mobile width")
}

async function quota(page) {
  const result = await page.evaluate(async () => {
    const { createVfs, webStorage } = await import("folio-vfs-local")
    const open = () => createVfs({ "/x": "original" }, webStorage(localStorage, "quota"))
    const fs = open()
    const events = []
    fs.watch("/", event => events.push(event.kind))
    // Use this test's fresh private origin. Fill until even one more code unit fails.
    let used = 0
    for (let step = 8 * 1024 * 1024; step >= 1; step /= 2) {
      try {
        localStorage.setItem("padding", "x".repeat(used + step))
        used += step
      } catch (error) {
        if (error.name !== "QuotaExceededError") throw error
      }
    }
    const failed = []
    for (const act of [() => fs.write("/x", "new"), () => fs.rm("/x")]) {
      try { act() } catch (error) {
        failed.push([error.name, fs.read("/x"), open().read("/x"), events.length])
      }
    }
    localStorage.removeItem("padding")
    fs.write("/x", "new")
    const written = open().read("/x")
    fs.rm("/x")
    const hidden = open().read("/x") === undefined
    fs.reset("/x")
    return { failed, written, hidden, restored: open().read("/x"), events }
  })
  assert.deepEqual(result, {
    failed: Array(2).fill(["QuotaExceededError", "original", "original", 0]),
    written: "new", hidden: true, restored: "original", events: ["write", "rm", "reset"],
  })
  console.log("PASS  actual localStorage quota rejects overwrite and tombstone, then recovery works")
}
