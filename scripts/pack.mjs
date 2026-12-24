import { execFileSync } from "node:child_process"
import { copyFileSync, cpSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

const scratch = mkdtempSync(join(tmpdir(), "folio-consumer-"))
const run = (cmd, args) => execFileSync(cmd, args, { cwd: scratch, stdio: "inherit" })
try {
  cpSync("examples/consumer", scratch, { recursive: true })
  copyFileSync("test/consumer.ts", join(scratch, "consumer.ts"))
  const [pack] = JSON.parse(execFileSync("npm", ["pack", "--json", "--pack-destination", scratch]))
  console.log(pack.filename, pack.size, "bytes", pack.files.map(entry => entry.path))
  run("npm", ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", "./" + pack.filename])
  run(process.execPath, [resolve("node_modules/typescript/bin/tsc"), "--noEmit", "--strict",
    "--module", "NodeNext", "--target", "ES2022", "consumer.ts"])
  run("npm", ["start"])
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
