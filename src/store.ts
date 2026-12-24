import { VfsError } from './error.js';

/** Synchronous, atomic-on-failure save. Exactly one active writer is supported. */
export type OverlayStore = { load(): string | null; save(snapshot: string): undefined };

export function memoryStore(): OverlayStore {
  let value: string | null = null;
  return { load: () => value, save: snapshot => { value = snapshot; } };
}

/** Never accesses global localStorage at module import time. */
export function webStorageStore(storage: Pick<Storage, 'getItem' | 'setItem'>, namespace: string): OverlayStore {
  if (typeof namespace !== 'string' || !namespace.trim() || /[\u0000-\u001f\u007f]/u.test(namespace)) {
    throw new VfsError('PATH', 'Storage namespace must be nonempty and contain no control characters');
  }
  const key = 'text-vfs-probe:' + namespace;
  return { load: () => storage.getItem(key), save: snapshot => { storage.setItem(key, snapshot); } };
}
