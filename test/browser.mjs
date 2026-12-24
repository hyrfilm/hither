import assert from "node:assert/strict";
import { withBrowser } from "../scripts/browser.mjs";

await withBrowser(async (page, browser) => {
  const uncaught = [];
  page.on("pageerror", error => uncaught.push(error.message));
  const result = () => page.locator("#result").innerText();
  async function run(input) {
    await page.getByLabel("Command", { exact: true }).fill(input);
    await page.getByRole("button", { name: "Run", exact: true }).click();
    return result();
  }
  assert.equal(await run("ls /"), "notes/\nsettings/");
  const editor = page.getByLabel("Contents");
  assert.equal(await editor.inputValue(), "A line starts here.");
  await editor.fill("Changed via editor");
  await page.getByRole("button", { name: "Save text" }).click();
  assert.equal(await run("cat /notes/welcome.txt"), "Changed via editor");
  await run('put /settings/editor.json {"theme":"dark"}');
  const theme = () => page.locator("html").getAttribute("data-theme");
  assert.equal(await theme(), "dark");
  await page.reload();
  assert.equal(await theme(), "dark");
  assert.equal(await editor.inputValue(), "Changed via editor");
  await run("put /settings/editor.json broken");
  assert.equal(await theme(), "dark");
  assert.equal(await run("cat /settings/editor.json"), "broken");
  await page.reload();
  assert.equal(await theme(), "light");
  await run("reset /settings/editor.json");
  assert.equal(await run("cat /settings/editor.json"), '{"theme":"light"}');
  await run("rm /notes/welcome.txt");
  await page.reload();
  assert.equal(await run("cat /notes/welcome.txt"), "(missing)");
  assert.equal(await editor.inputValue(), "");
  await page.getByRole("button", { name: "Reset file" }).click();
  assert.equal(await editor.inputValue(), "A line starts here.");

  const quota = await page.evaluate(async () => {
    const { openVfs } = await import("/dist/index.js");
    const opts = { files: { "/book": "original" }, persist: { storage: localStorage, namespace: "quota" } };
    const fs = openVfs(opts);
    const notifications = [];
    fs.watch("/", change => notifications.push(change.op));
    // Fill an unrelated key to the largest accepted value. This context is
    // created for this test alone. No existing origin data is cleared.
    const ballast = "quota-test-ballast";
    let good = 0, bad = 16 * 1024 * 1024;
    while (bad - good > 1) {
      const size = Math.floor((good + bad) / 2);
      try { localStorage.setItem(ballast, "x".repeat(size)); good = size; }
      catch (error) {
        if (error.name !== "QuotaExceededError") throw error;
        bad = size;
      }
    }
    const attempts = [];
    try {
      for (const action of [() => fs.write("/book", "new"), () => fs.rm("/book")]) {
        let name;
        try { action(); } catch (error) { name = error.name; }
        attempts.push([name, fs.read("/book"), openVfs(opts).read("/book"), notifications.length]);
      }
    } finally { localStorage.removeItem(ballast); }
    fs.rm("/book");
    fs.reset("/book");
    fs.write("/book", "recovered");
    return { attempts, notifications, recovered: openVfs(opts).read("/book") };
  });
  assert.deepEqual(quota.attempts, Array(2).fill(["QuotaExceededError", "original", "original", 0]));
  assert.deepEqual(quota.notifications, ["rm", "reset", "write"]);
  assert.equal(quota.recovered, "recovered");

  const listeners = await page.evaluate(async () => {
    const { openVfs } = await import("/dist/index.js");
    const fs = openVfs();
    const seen = [];
    const errorReport = new Promise(resolve => {
      window.addEventListener("error", event => {
        event.preventDefault();
        resolve(event.error.message);
      }, { once: true });
    });
    fs.watch("/", () => { throw Error("listener failure"); });
    fs.watch("/", change => seen.push(change.after));
    return { committed: fs.write("/f", "value"), seen, reported: await errorReport };
  });
  assert.deepEqual(listeners, { committed: true, seen: ["value"], reported: "listener failure" });
  assert.deepEqual(uncaught, []);
  console.log("Chromium " + browser.version() + " passed editor, terminal, reload, invalid settings, tombstone/reset, real quota failures, recovery and watcher exception checks.");
});
