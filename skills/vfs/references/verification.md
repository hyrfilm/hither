# Verify a change

From the repository root with Node 22+ and npm installed:

```sh
npm ci
npm test
npm run test:install
npm run test:browser
npm run bench
```

Browser tests and the benchmark use an installed Chromium. Set `CHROMIUM_PATH` to an executable, use `/usr/bin/chromium`, or install the matching Playwright build with `npx playwright-core install chromium`. The test creates a fresh browser context.

- Exercise the failure matrix in `test/failure.test.mjs`: start with a bundled value, deny a durable update, check live and reopened reads/listings and the event log, restore write access and retry. Repeat for a tombstone. Test final-key removal failures as well as replacement failures.
- Run the browser test for quota behavior of the real Storage implementation and actual editor/console wiring.
- Keep the seeded model in `test/properties.test.mjs` independent of internal representation. The oracle accounts for empty text, missing files and the base directory shape.
- `npm run test:install` creates a clean consumer, installs the tarball offline and compiles against the published declaration entry point. The npm payload contains this skill, its references, the contract and the example. Full verification scripts live in the source archive.
