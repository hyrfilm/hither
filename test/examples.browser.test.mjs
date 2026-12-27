import { test } from "vitest"

// Run the same modules a reader can try with npm run examples.
const examples = import.meta.glob(["../examples/*.mjs", "!../examples/run.mjs"])
for (const [path, run] of Object.entries(examples)) {
  test(path, async () => {
    await run()
  })
}
