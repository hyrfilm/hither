import { VfsError } from './error.js';
import { below, compare, normalizePath, within } from './path.js';
import { memoryStore, type OverlayStore } from './store.js';
export { VfsError, normalizePath, memoryStore };
export { webStorageStore } from './store.js';
export type { OverlayStore };

type Overlay = Map<string, string | null>;
export type Change = Readonly<{ path: string; before: string | undefined; after: string | undefined }>;
export type WatchEvent = Readonly<{
  revision: number;
  operation: 'write' | 'rm' | 'reset';
  path: string;
  changes: readonly Change[];
}>;
type Listener = { path: string; recursive: boolean; active: boolean; callback: (event: WatchEvent) => void };

function parseSnapshot(raw: string | null): Overlay {
  if (raw === null) return new Map();
  try {
    const data: unknown = JSON.parse(raw);
    if (typeof data !== 'object' || data === null || Array.isArray(data)) throw Error('Expected object');
    const value = data as Record<string, unknown>;
    if (Object.keys(value).sort().join(',') !== 'entries,version' || value.version !== 1 || !Array.isArray(value.entries)) throw Error('Unknown format');
    const result: Overlay = new Map();
    for (const entry of value.entries) {
      if (!Array.isArray(entry) || entry.length !== 2) throw Error('Expected pair');
      const [path, text] = entry as unknown[];
      if (typeof path !== 'string' || path === '/' || normalizePath(path) !== path || result.has(path)) throw Error('Invalid or duplicate path');
      if (text !== null && typeof text !== 'string') throw Error('Expected text or tombstone');
      result.set(path, text);
    }
    return result;
  } catch (cause) {
    throw new VfsError('SNAPSHOT', 'Invalid overlay snapshot; original data was left intact', { cause });
  }
}

function effective(base: ReadonlyMap<string, string>, overlay: Overlay): Map<string, string> {
  const result = new Map(base);
  for (const [path, value] of overlay) value === null ? result.delete(path) : result.set(path, value);
  for (const path of result.keys()) {
    let slash = path.lastIndexOf('/');
    while (slash > 0) {
      if (result.has(path.slice(0, slash))) throw new VfsError('COLLISION', `File blocks directory at ${path.slice(0, slash)}`);
      slash = path.lastIndexOf('/', slash - 1);
    }
  }
  return result;
}

function storageCall<T>(call: () => T): T {
  try { return call(); }
  catch (cause) { throw new VfsError('STORAGE', 'Overlay storage failed; mutation was not committed', { cause }); }
}

export function createVfs({
  files = {}, store = memoryStore(), onWatchError = (error: unknown) => console.error(error),
}: {
  files?: Readonly<Record<string, string>>;
  store?: OverlayStore;
  onWatchError?: (error: unknown) => void;
} = {}) {
  const base = new Map<string, string>();
  if (typeof files !== 'object' || files === null || Array.isArray(files)) throw new VfsError('BUNDLE', 'Expected a record of bundled text files');
  for (const [input, text] of Object.entries(files)) {
    const path = normalizePath(input);
    if (typeof text !== 'string') throw new VfsError('TEXT', `Expected text at ${path}`);
    if (path === '/' || base.has(path)) throw new VfsError('BUNDLE', `Duplicate or root file at ${path}`);
    base.set(path, text);
  }
  effective(base, new Map());
  let durable = storageCall(() => store.load());
  let overlay = parseSnapshot(durable);
  let visible = effective(base, overlay);
  let revision = 0;
  const listeners = new Set<Listener>();
  const queue: { event: WatchEvent; recipients: Listener[] }[] = [];
  let dispatching = false;
  const isDirectory = (path: string) => path === '/' || [...visible.keys()].some(key => below(key, path));

  function commit(next: Overlay, operation: WatchEvent['operation'], path: string): boolean {
    const changed = [...new Set([...overlay.keys(), ...next.keys()])]
      .filter(key => overlay.has(key) !== next.has(key) || overlay.get(key) !== next.get(key)).sort(compare);
    if (!changed.length) return false;
    const nextVisible = effective(base, next);
    const snapshot = JSON.stringify({ version: 1, entries: [...next].sort(([a], [b]) => compare(a, b)) });
    if (storageCall(() => store.load()) !== durable) throw new VfsError('STALE', 'Store changed since open; reopen before writing');
    // The only durable write happens before publishing any live state or event.
    storageCall(() => store.save(snapshot));
    const event: WatchEvent = Object.freeze({
      revision: ++revision, operation, path,
      changes: Object.freeze(changed.map(key => Object.freeze({ path: key, before: visible.get(key), after: nextVisible.get(key) }))),
    });
    overlay = next;
    visible = nextVisible;
    durable = snapshot;
    queue.push({ event, recipients: [...listeners].filter(listener => changed.some(key => listener.recursive ? within(key, listener.path) : key === listener.path)) });
    if (!dispatching) {
      dispatching = true;
      try {
        // A reentrant mutation commits immediately and appends its event to this FIFO.
        for (let cursor = 0; cursor < queue.length; cursor++) {
          const item = queue[cursor]!;
          for (const listener of item.recipients) {
            if (!listener.active) continue;
            try { listener.callback(item.event); }
            catch (error) { try { onWatchError(error); } catch { /* observers cannot undo a commit */ } }
          }
        }
      } finally { queue.length = 0; dispatching = false; }
    }
    return true;
  }

  return {
    read(input: string): string | undefined {
      const path = normalizePath(input);
      const text = visible.get(path);
      if (text === undefined && isDirectory(path)) throw new VfsError('IS_DIRECTORY', `Cannot read directory ${path}`);
      return text;
    },
    list(input = '/'): { path: string; name: string; kind: 'file' | 'directory' }[] {
      const path = normalizePath(input);
      if (visible.has(path)) throw new VfsError('NOT_DIRECTORY', `Cannot list file ${path}`);
      if (!isDirectory(path)) throw new VfsError('NOT_FOUND', `Directory not found: ${path}`);
      const children = new Map<string, 'file' | 'directory'>();
      const prefix = path === '/' ? '/' : path + '/';
      for (const key of visible.keys()) {
        if (!key.startsWith(prefix)) continue;
        const rest = key.slice(prefix.length);
        const slash = rest.indexOf('/');
        children.set(slash < 0 ? rest : rest.slice(0, slash), slash < 0 ? 'file' : 'directory');
      }
      return [...children].sort(([a], [b]) => compare(a, b)).map(([name, kind]) => ({ path: prefix + name, name, kind }));
    },
    write(input: string, text: string): boolean {
      const path = normalizePath(input);
      if (typeof text !== 'string') throw new VfsError('TEXT', 'Files contain strings only');
      if (path === '/') throw new VfsError('IS_DIRECTORY', 'Root cannot be a file');
      if (visible.get(path) === text) return false;
      return commit(new Map(overlay).set(path, text), 'write', path);
    },
    rm(input: string): boolean {
      const path = normalizePath(input);
      if (isDirectory(path)) throw new VfsError('IS_DIRECTORY', `rm accepts files only: ${path}`);
      if (!visible.has(path)) return false;
      const next = new Map(overlay);
      if (base.has(path)) next.set(path, null); else next.delete(path);
      return commit(next, 'rm', path);
    },
    reset(input = '/'): boolean {
      const path = normalizePath(input);
      const next = new Map(overlay);
      for (const key of next.keys()) if (within(key, path)) next.delete(key);
      return commit(next, 'reset', path);
    },
    watch(input: string, callback: (event: WatchEvent) => void, { recursive = false } = {}): () => void {
      const path = normalizePath(input);
      if (typeof callback !== 'function' || typeof recursive !== 'boolean') throw new TypeError('Expected listener function and boolean recursive option');
      const listener = { path, recursive, callback, active: true };
      listeners.add(listener);
      return () => { listener.active = false; listeners.delete(listener); };
    },
  };
}

export type Vfs = ReturnType<typeof createVfs>;
