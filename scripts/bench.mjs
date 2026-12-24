import { cpus, release, platform, arch } from "node:os";
import { memoryStorage } from "../dist/index.js";
import { workload } from "./workload.mjs";
import { withBrowser } from "./browser.mjs";

const nodeSamples = Array.from({ length: 6 }, () => workload(memoryStorage())).slice(1);
const result = await withBrowser(async (page, browser) => {
  const samples = await page.evaluate(async () => {
    const { workload } = await import("/scripts/workload.mjs");
    const runs = [];
    for (let i = 0; i < 6; i++) {
      // The automation owns this fresh origin and context.
      localStorage.clear();
      runs.push(workload(localStorage));
    }
    return runs.slice(1);
  });
  return { version: browser.version(), samples };
});
const median = samples => Object.fromEntries(Object.keys(samples[0]).map(k =>
  [k, [...samples.map(s => s[k])].sort((a, b) => a - b)[2]]));
console.log(JSON.stringify({
  unit: "milliseconds per batch", warmupRuns: 1, measuredRuns: 5,
  environment: { system: platform(), release: release(), arch: arch(), cpu: cpus()[0].model,
    logicalCpus: cpus().length, node: process.version, v8: process.versions.v8, chromium: result.version },
  memoryStorage: { median: median(nodeSamples), samples: nodeSamples },
  localStorage: { median: median(result.samples), samples: result.samples },
}, null, 2));
