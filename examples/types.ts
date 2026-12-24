import { createVfs, memoryStore, webStorageStore, normalizePath, VfsError, type Vfs, type WatchEvent, type OverlayStore } from 'text-vfs-probe';
const store: OverlayStore = memoryStore();
const fs: Vfs = createVfs({ files: { '/a': '' }, store });
const value: string | undefined = fs.read('/a');
const changed: boolean = fs.write('/a', 'text');
const off: () => void = fs.watch('/', (event: WatchEvent) => {
  const operation: 'write' | 'rm' | 'reset' = event.operation;
  void operation;
  // @ts-expect-error events are immutable
  event.revision = 8;
}, { recursive: true });
// @ts-expect-error values must be strings
fs.write('/a', 1);
// @ts-expect-error async durability is not supported
createVfs({ store: { load: async () => null, save: async () => {} } });
// @ts-expect-error even an async save with a synchronous load is unsupported
createVfs({ store: { load: () => null, save: async () => {} } });
void [value, changed, off, webStorageStore, normalizePath, VfsError];
