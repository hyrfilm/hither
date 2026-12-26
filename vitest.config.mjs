import { playwright } from "@vitest/browser-playwright"
import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "node",
          include: ["test/*.test.mjs"],
          exclude: ["test/*.browser.test.mjs"],
        },
      },
      {
        test: {
          name: "browser",
          include: ["test/*.browser.test.mjs", "test/properties.test.mjs"],
          browser: {
            enabled: true,
            headless: true,
            provider: playwright({ launchOptions: { executablePath: process.env.CHROMIUM } }),
            instances: [{ browser: "chromium" }],
          },
        },
      },
    ],
  },
})
