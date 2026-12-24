import { createVfs, webStorageStore, normalizePath } from 'text-vfs-probe';

const get = id => document.getElementById(id);
const files = { '/notes/welcome.txt': 'Welcome. Edit this text, save, then reload.', '/settings/theme.json': '"light"' };
const status = (text, error = false) => { get('status').textContent = text; get('status').dataset.error = String(error); };
let fs;
try { fs = createVfs({ files, store: webStorageStore(localStorage, 'playground-v1') }); }
catch (error) { status(`Cannot open workspace: ${error.message}`, true); }

if (fs) {
  function run(action) {
    try { action(); } catch (error) { status(`${error.code ?? error.name}: ${error.message}`, true); }
  }
  const path = () => normalizePath(get('path').value);
  function load() { get('editor').value = fs.read(path()) ?? ''; status(`Loaded ${path()}`); }
  function list() {
    get('files').replaceChildren();
    function walk(directory) {
      for (const entry of fs.list(directory)) {
        if (entry.kind === 'directory') { walk(entry.path); continue; }
        const li = document.createElement('li'); const button = document.createElement('button');
        button.textContent = entry.path; button.onclick = () => run(() => { get('path').value = entry.path; load(); });
        li.append(button); get('files').append(li);
      }
    }
    walk('/');
  }
  function applyTheme() {
    let theme = 'light';
    try { if (JSON.parse(fs.read('/settings/theme.json') ?? '"light"') === 'dark') theme = 'dark'; } catch { /* consumer fallback */ }
    document.documentElement.classList.toggle('dark', theme === 'dark'); get('theme').value = theme;
  }
  const log = [];
  const off = fs.watch('/', event => {
    log.unshift(`${event.revision}. ${event.operation} ${event.path}\n` + event.changes.map(change => `  ${change.path}: ${JSON.stringify(change.before)} → ${JSON.stringify(change.after)}`).join('\n'));
    get('events').textContent = log.slice(0, 20).join('\n'); list(); applyTheme();
  }, { recursive: true });
  window.addEventListener('pagehide', off, { once: true });
  get('load').onclick = () => run(load);
  get('save').onclick = () => run(() => status(fs.write(path(), get('editor').value) ? 'Saved.' : 'Unchanged.'));
  get('remove').onclick = () => run(() => { const changed = fs.rm(path()); get('editor').value = ''; status(changed ? 'Removed.' : 'Already missing.'); });
  get('reset').onclick = () => run(() => { const changed = fs.reset(path()); load(); status(changed ? 'Reset to bundled default.' : 'No override to reset.'); });
  get('reset-all').onclick = () => run(() => { fs.reset(); load(); status('Workspace reset.'); });
  get('theme').onchange = () => run(() => { fs.write('/settings/theme.json', JSON.stringify(get('theme').value)); status('Theme saved.'); });
  get('run').onclick = () => run(() => {
    const [command, selected = '/', ...words] = get('command').value.trim().split(/\s+/u);
    let result;
    switch (command) {
      case 'ls': result = fs.list(selected).map(entry => entry.name + (entry.kind === 'directory' ? '/' : '')).join('\n'); break;
      case 'cat': result = fs.read(selected) ?? '(missing)'; break;
      case 'write': result = fs.write(selected, words.join(' ')) ? 'written' : 'unchanged'; break;
      case 'rm': result = fs.rm(selected) ? 'removed' : 'unchanged'; break;
      case 'reset': result = fs.reset(selected) ? 'reset' : 'unchanged'; break;
      default: throw Error('Use ls, cat, write, rm, or reset. This console has no shell quoting or processes.');
    }
    get('output').textContent = result; status('Command completed.');
  });
  get('command').onkeydown = event => { if (event.key === 'Enter') get('run').click(); };
  list(); applyTheme(); load();
}
