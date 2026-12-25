// Runs every example in Node, one process each, and fails if any of them does.
import { spawnSync } from "node:child_process"
import { readdirSync } from "node:fs"

const examples = readdirSync(import.meta.dirname).filter(name => name.endsWith(".mjs") && name !== "run.mjs").sort()
for (const example of examples) {
  console.log(`\n== ${example}`)
  // The flag gives Node before version 25 a sessionStorage, as a browser has.
  const run = spawnSync(process.execPath, ["--experimental-webstorage", `${import.meta.dirname}/${example}`], { stdio: "inherit" })
  if (run.status !== 0) process.exit(1)
}
