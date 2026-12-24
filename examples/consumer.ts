import { createVfs, memoryStore, webStorageStore, normalizePath, type Vfs } from 'text-vfs-probe';

const defaults = { '/settings/theme.json': '"light"', '/notes/welcome.txt': 'Welcome to your workspace.' };

// Persist in a browser by passing window.localStorage explicitly. Omit for memory.
export function openWorkspace(storage?: Storage) {
  return createVfs({
    files: defaults,
    store: storage ? webStorageStore(storage, 'generic-editor-v1') : memoryStore(),
  });
}

export function connectSettings(fs: Vfs, apply: (theme: 'light' | 'dark') => void) {
  const load = () => {
    try {
      const value: unknown = JSON.parse(fs.read('/settings/theme.json') ?? '"light"');
      apply(value === 'dark' ? 'dark' : 'light');
    } catch { apply('light'); }
  };
  load();
  return fs.watch('/settings/theme.json', load);
}

export function connectEditor(fs: Vfs, input: string, render: (text: string) => void) {
  const path = normalizePath(input);
  render(fs.read(path) ?? '');
  const unsubscribe = fs.watch(path, event => {
    const change = event.changes.find(change => change.path === path);
    if (change) render(change.after ?? '');
  });
  return { save: (text: string) => fs.write(path, text), reset: () => fs.reset(path), unsubscribe };
}

// A tiny file-command adapter, not a shell or process runtime.
export function runFileCommand(fs: Vfs, command: string, path = '/', text = ''): string {
  switch (command) {
    case 'ls': return fs.list(path).map(entry => entry.name + (entry.kind === 'directory' ? '/' : '')).join('\n');
    case 'cat': return fs.read(path) ?? '(missing)';
    case 'write': return fs.write(path, text) ? 'written' : 'unchanged';
    case 'rm': return fs.rm(path) ? 'removed' : 'unchanged';
    case 'reset': return fs.reset(path) ? 'reset' : 'unchanged';
    default: return 'Commands: ls, cat, write, rm, reset';
  }
}
