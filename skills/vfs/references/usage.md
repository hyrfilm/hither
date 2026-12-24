# Usage

Read the complete [behavior contract](../../../docs/contract.md) for edge cases. Import only the package entry point; do not depend on internal modules.

## Temporary files and reopening

```ts
import { createVfs, memoryStore } from 'text-vfs-probe';

const files = { '/notes/readme.txt': 'Welcome', '/settings/theme.json': '"light"' };
const store = memoryStore();
const fs = createVfs({ files, store });

fs.write('/notes/draft.txt', 'First draft'); // true
fs.write('/notes/draft.txt', 'First draft'); // false: no change
fs.list('/notes'); // sorted immediate children, each with path/name/kind
fs.read('/notes/missing.txt'); // undefined

fs.rm('/notes/readme.txt'); // hide the bundled file
const reopened = createVfs({ files, store });
reopened.read('/notes/readme.txt'); // undefined
reopened.reset('/notes/readme.txt');
reopened.read('/notes/readme.txt'); // 'Welcome'
```

After reopening, use the new instance as the writer. An older instance has its own live view and may reject a subsequent mutation with `STALE`. Reusing an instance does not reload external changes.

## Browser persistence

```ts
import { createVfs, webStorageStore, VfsError } from 'text-vfs-probe';

// Accessing localStorage itself can throw in restricted browser contexts.
try {
  const fs = createVfs({
    files: { '/notes/readme.txt': 'Welcome' },
    store: webStorageStore(localStorage, 'example-editor'),
  });
  fs.write('/notes/draft.txt', 'Saved text');
} catch (error) {
  if (error instanceof VfsError) console.error(error.code, error.cause);
  else console.error(error);
}
```

Recreate the same store with the same namespace and bundled files to reopen after a reload. The adapter owns one key, `text-vfs-probe:<namespace>`, and leaves other keys alone. `reset('/')` persists an empty overlay; it does not clear unrelated storage. Native Web Storage is synchronous and quota-limited. Never silently discard a corrupt snapshot to make startup appear successful.

## Settings validation belongs to the consumer

```ts
import { createVfs } from 'text-vfs-probe';

const fs = createVfs({ files: { '/settings/theme.json': '"light"' } });
function parseTheme(text: string | undefined): 'light' | 'dark' | undefined {
  try {
    const value: unknown = JSON.parse(text ?? 'null');
    return value === 'light' || value === 'dark' ? value : undefined;
  } catch { return undefined; }
}

let activeTheme = parseTheme(fs.read('/settings/theme.json')) ?? 'light';
const stop = fs.watch('/settings/theme.json', event => {
  const change = event.changes.find(item => item.path === '/settings/theme.json');
  const next = parseTheme(change?.after);
  if (next !== undefined) activeTheme = next; // retain last valid setting
});

fs.write('/settings/theme.json', '"dark"');
fs.write('/settings/theme.json', '{invalid'); // text is saved; activeTheme stays valid
stop(); // call during consumer cleanup
```

Choose your own deletion and invalid-value policy. The VFS stores the edit; it does not decide whether the application can apply it.

## Terminal-like file commands

```ts
import { createVfs } from 'text-vfs-probe';

const fs = createVfs({ files: { '/notes/welcome.txt': 'Hello' } });
const cat = (path: string) => fs.read(path) ?? '(missing file)';
const ls = (path = '/') => fs.list(path)
  .map(entry => entry.name + (entry.kind === 'directory' ? '/' : ''))
  .join('\n');

fs.write('/scratch/session.txt', cat('/notes/welcome.txt'));
ls('/scratch');
fs.rm('/scratch/session.txt');
```

This is a consumer convenience, not a shell, process API, permission model, or command interpreter. Relative terminal paths must be resolved by the consumer before reaching the VFS.

## Directory watches

```ts
const stop = fs.watch('/notes', event => {
  for (const change of event.changes) {
    console.log(event.revision, change.path, change.before, change.after);
  }
}, { recursive: true });
```

An exact watch on `/notes` does not observe `/notes/file.txt`. Recursive matching includes the exact path and segment descendants, so `/notes` does not match `/notes-old/file.txt`. A matched callback receives the entire mutation batch, including other paths touched by a subtree reset; filter the batch if a consumer needs only its own subtree.
