import { cpus, platform, release, arch } from "node:os"
import { workload } from "./workload.mjs"

console.log(process.version, platform(), release(), arch(), cpus()[0].model)
console.log(JSON.stringify(workload(() => new Map())))
