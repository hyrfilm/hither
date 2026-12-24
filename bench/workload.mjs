import { createVfs } from '../dist/index.js';

export const basePath = i => `/d${i % 10}/f${String(i).padStart(4, '0')}.txt`;
export const files = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [basePath(i), `bundled text ${i}`]));

/** Fixed workload shared by Node and the real-browser runner. Values are total ms. */
export function workload(store) {
  const result = {};
  let fs;
  const time = (name, action) => { const start = performance.now(); action(); result[name] = performance.now() - start; };
  time('open', () => { fs = createVfs({ files, store }); });
  let checksum = 0;
  for (let i = 0; i < 1000; i++) checksum += fs.read(basePath(i)).length;
  time('read1000', () => { for (let i = 0; i < 1000; i++) checksum += fs.read(basePath(i)).length; });
  time('write1000', () => {
    for (let i = 0; i < 1000; i++) {
      const path = i < 500 ? basePath(i) : `/d${i % 10}/user${String(i).padStart(4, '0')}.txt`;
      fs.write(path, `edited text ${i}`);
    }
  });
  time('delete100', () => { for (let i = 0; i < 100; i++) fs.rm(basePath(i)); });
  time('reset100', () => { for (let i = 0; i < 100; i++) fs.reset(basePath(i)); });
  time('list11', () => { checksum += fs.list().length; for (let i = 0; i < 10; i++) checksum += fs.list(`/d${i}`).length; });
  time('reopen', () => { fs = createVfs({ files, store }); });
  if (fs.read(basePath(0)) !== files[basePath(0)] || fs.list().length !== 10) throw Error('Benchmark invariant failed');
  return { ...result, checksum, overlayCharacters: store.load().length };
}
