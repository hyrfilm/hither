import { cpus, platform, release, arch, totalmem } from 'node:os';
import { mkdir, writeFile } from 'node:fs/promises';
import { memoryStore, webStorageStore } from '../dist/index.js';
import { DeterministicStorage } from '../test/storage.mjs';
import { workload } from './workload.mjs';

const samples = 5;
const run = makeStore => {
  workload(makeStore()); // one complete unrecorded warmup
  return Array.from({ length: samples }, () => workload(makeStore()));
};
const data = {
  recordedAt: new Date().toISOString(),
  environment: { node: process.version, os: `${platform()} ${release()} ${arch()}`, cpu: cpus()[0]?.model, logicalCpus: cpus().length, memoryBytes: totalmem() },
  methodology: '1 unrecorded full warmup + 5 independent samples per backend; total milliseconds; no forced GC; 1000 base files/10 dirs, warm 1000 reads, timed 1000 reads, 500 overwrites + 500 new writes, 100 deletes, 100 resets, 11 lists, one reopen. No watchers.',
  backends: { memory: run(memoryStore), deterministicStorage: run(() => webStorageStore(new DeterministicStorage(), 'benchmark')) },
};
await mkdir('.artifacts', { recursive: true });
await writeFile('.artifacts/benchmark-node.json', JSON.stringify(data, null, 2) + '\n');
console.log(JSON.stringify(data, null, 2));
