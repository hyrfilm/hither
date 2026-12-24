import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { startServer } from './serve.mjs';

const host = await startServer();
const executablePath = process.env.CHROMIUM_PATH ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
let browser;
try {
  browser = await chromium.launch({ executablePath, headless: true });
  const page = await browser.newPage();
  page.setDefaultTimeout(15000);
  page.setDefaultNavigationTimeout(15000);
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto(host.url);
  await page.locator('#editor').waitFor();
  await page.waitForFunction(() => document.getElementById('editor').value.startsWith('Welcome.'));
  await page.locator('#editor').fill('Browser persisted text'); await page.locator('#save').click();
  assert.equal(await page.locator('#status').textContent(), 'Saved.');
  await page.reload();
  await page.waitForFunction(() => document.getElementById('editor').value === 'Browser persisted text');
  await page.locator('#theme').selectOption('dark');
  assert.equal(await page.locator('html').getAttribute('class'), 'dark');
  await page.reload(); await page.waitForFunction(() => document.documentElement.classList.contains('dark'));
  await page.locator('#command').fill('write /settings/theme.json broken json'); await page.locator('#run').click();
  assert.equal(await page.locator('#theme').inputValue(), 'light');
  await page.locator('#command').fill('write /notes/terminal.txt terminal text'); await page.locator('#run').click();
  await page.locator('#command').fill('cat /notes/terminal.txt'); await page.locator('#run').click();
  assert.equal(await page.locator('#output').textContent(), 'terminal text');
  await page.locator('#remove').click(); await page.reload();
  await page.waitForFunction(() => document.getElementById('status').textContent.startsWith('Loaded'));
  assert.equal(await page.locator('#editor').inputValue(), '');
  await page.locator('#reset').click();
  assert.match(await page.locator('#editor').inputValue(), /^Welcome\./u);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

  const nativeStorage = await page.evaluate(async () => {
    const { createVfs, webStorageStore } = await import('text-vfs-probe');
    const check = (condition, message) => { if (!condition) throw Error(message); };
    // Isolated browser context and origin; no user's existing storage is present.
    localStorage.clear();
    const files = { '/base': 'bundled', '/remove': 'keep' };
    const store = webStorageStore(localStorage, 'browser-contract');
    const fs = createVfs({ files, store }); const events = [];
    fs.watch('/', event => events.push(event), { recursive: true });
    let overwriteError;
    try { fs.write('/base', 'x'.repeat(8 * 1024 * 1024)); } catch (error) { overwriteError = error; }
    check(overwriteError?.code === 'STORAGE' && overwriteError.cause.name === 'QuotaExceededError', 'native overwrite quota failure');
    check(fs.read('/base') === 'bundled' && createVfs({ files, store }).read('/base') === 'bundled' && events.length === 0, 'overwrite is atomic');
    check(fs.write('/base', 'recovered'), 'overwrite recovery'); fs.reset();
    const old = store.load(); const count = events.length;
    // Find actual quota boundary using native localStorage; each rejected set is atomic.
    let low = 0; let high = 8 * 1024 * 1024;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      try { localStorage.setItem('filler', 'x'.repeat(middle)); low = middle; }
      catch (error) { if (error.name !== 'QuotaExceededError') throw error; high = middle - 1; }
    }
    let tombstoneError;
    try { fs.rm('/remove'); } catch (error) { tombstoneError = error; }
    check(tombstoneError?.code === 'STORAGE' && tombstoneError.cause.name === 'QuotaExceededError', 'native tombstone quota failure');
    check(fs.read('/remove') === 'keep' && createVfs({ files, store }).read('/remove') === 'keep', 'tombstone live/reopen invariant');
    check(store.load() === old && events.length === count, 'no phantom event or changed snapshot');
    localStorage.removeItem('filler');
    check(fs.rm('/remove') && events.length === count + 1, 'tombstone recovery');
    check(createVfs({ files, store }).read('/remove') === undefined, 'tombstone persists');
    const other = createVfs({ files, store: webStorageStore(localStorage, 'other') });
    check(other.read('/remove') === 'keep', 'namespace isolation');
    return { overwriteFailure: overwriteError.cause.name, tombstoneFailure: tombstoneError.cause.name, fillerCharacters: low, recovery: true };
  });
  const benchmark = await page.evaluate(async () => {
    const { webStorageStore } = await import('text-vfs-probe');
    const { workload } = await import('/bench/workload.mjs');
    const run = () => { localStorage.removeItem('text-vfs-probe:benchmark'); return workload(webStorageStore(localStorage, 'benchmark')); };
    run();
    return { userAgent: navigator.userAgent, hardwareConcurrency: navigator.hardwareConcurrency, samples: Array.from({ length: 5 }, run) };
  });
  assert.deepEqual(errors, []);
  const result = { recordedAt: new Date().toISOString(), browser: await browser.version(), executablePath: executablePath ?? 'Playwright bundled Chromium', tests: ['editor save/reload', 'theme watch/reload', 'invalid settings fallback', 'terminal write/cat', 'tombstone/reload/reset', '390px layout overflow', 'native quota overwrite/tombstone/recovery', 'namespace isolation'], nativeStorage, benchmark, pageErrors: errors };
  await mkdir('.artifacts', { recursive: true });
  await writeFile('.artifacts/browser-results.json', JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
} finally {
  if (browser) await browser.close();
  await host.close();
}
