import { existsSync } from "node:fs";
import { chromium } from "playwright-core";
import { serve } from "./server.mjs";

export async function withBrowser(run) {
  const executablePath = process.env.CHROMIUM_PATH ?? (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);
  const server = await serve();
  try {
    const browser = await chromium.launch({ executablePath });
    try {
      const page = await browser.newPage();
      await page.goto(server.url);
      return await run(page, browser);
    } finally { await browser.close(); }
  } finally { await server.close(); }
}
