import { execFileSync } from "node:child_process"
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

const cwd = mkdtempSync(join(tmpdir(), "hither-consumer-"))
const run = (command, args) => execFileSync(command, args, { cwd, stdio: "inherit" })
try {
  const [tarball] = JSON.parse(execFileSync("npm", ["pack", "--json", "--pack-destination", cwd]))
  writeFileSync(join(cwd, "package.json"), '{"private":true,"type":"module"}')
  copyFileSync("test/consumer.ts", join(cwd, "consumer.ts"))

  run("npm", ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", "./" + tarball.filename])
  run(process.execPath, [
    resolve("node_modules/typescript/bin/tsc"), "--strict", "--target", "ES2022", "--module", "NodeNext", "consumer.ts",
  ])
  run(process.execPath, ["--experimental-webstorage", "consumer.js"])
  console.log("Installed, type-checked and ran the packed consumer.")
} finally {
  rmSync(cwd, { recursive: true, force: true })
}
