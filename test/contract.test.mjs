import test from 'node:test';
import assert from 'node:assert/strict';
import { createVfs, memoryStore, webStorageStore, normalizePath, VfsError } from '../dist/index.js';
import { DeterministicStorage } from './storage.mjs';

const code = expected => error => error instanceof VfsError && error.code === expected;

test('bundles are copied, text only; listing is hierarchical and UTF-16 lexical', () => {
  const files = { '/z': '', '/folder/z': 'last', '/folder/A': 'first', '/folder/a/nested': 'deep' };
  const fs = createVfs({ files });
  files['/z'] = 'external mutation';
  assert.equal(fs.read('/z'), '');
  assert.deepEqual(fs.list('/folder'), [
    { path: '/folder/A', name: 'A', kind: 'file' },
    { path: '/folder/a', name: 'a', kind: 'directory' },
    { path: '/folder/z', name: 'z', kind: 'file' },
  ]);
  const entries = fs.list(); entries[0].name = 'changed';
  assert.equal(fs.list()[0].name, 'folder');
  assert.throws(() => fs.write('/bad', 3), code('TEXT'));
  assert.throws(() => createVfs({ files: { '/bad': null } }), code('TEXT'));
  assert.throws(() => createVfs({ files: [] }), code('BUNDLE'));
});

test('path canonicalization, traversal, literal names, and normalized duplicates', () => {
  assert.equal(normalizePath('//a/./b/../c/'), '/a/c');
  assert.equal(normalizePath('/a/..'), '/');
  for (const path of ['', 'a', '/../a', '/a/../../b', '/a\\b', '/a\0b', '/a\nb', '/a\u007fb', 3, null]) {
    assert.throws(() => normalizePath(path), code('PATH'));
  }
  const fs = createVfs();
  for (const name of ['__proto__', 'constructor', '%2e%2e', 'é', 'e\u0301', 'a?b#c', ' ']) {
    fs.write('/' + name, name); assert.equal(fs.read('/' + name), name);
  }
  assert.throws(() => createVfs({ files: { '/a': '1', '//a/': '2' } }), code('BUNDLE'));
  assert.throws(() => createVfs({ files: { '/': '' } }), code('BUNDLE'));
  fs.write('/file/', 'text'); assert.equal(fs.read('/file'), 'text');
});

test('root, missing paths, implicit directories, and collision errors', () => {
  const fs = createVfs();
  assert.deepEqual(fs.list('/'), []);
  assert.equal(fs.read('/missing'), undefined);
  assert.equal(fs.rm('/missing'), false);
  assert.equal(fs.reset('/missing'), false);
  for (const operation of [() => fs.read('/'), () => fs.rm('/'), () => fs.write('/', '')]) assert.throws(operation, code('IS_DIRECTORY'));
  assert.throws(() => fs.list('/missing'), code('NOT_FOUND'));
  fs.write('/a/b', 'b');
  assert.throws(() => fs.read('/a'), code('IS_DIRECTORY'));
  assert.throws(() => fs.rm('/a'), code('IS_DIRECTORY'));
  assert.throws(() => fs.write('/a', 'a'), code('COLLISION'));
  assert.throws(() => fs.write('/a/b/c', 'c'), code('COLLISION'));
  assert.throws(() => fs.list('/a/b'), code('NOT_DIRECTORY'));
  assert.equal(fs.read('/a/b/c'), undefined);
  fs.rm('/a/b'); assert.deepEqual(fs.list(), []);
  assert.throws(() => createVfs({ files: { '/x': 'x', '/x/y': 'y' } }), code('COLLISION'));
});

test('overlay persistence, namespace isolation, tombstones, reset and no-ops', () => {
  const storage = new DeterministicStorage();
  const store = webStorageStore(storage, 'one');
  const files = { '/a': 'base', '/dir/b': 'b', '/directory/c': 'c' };
  const fs = createVfs({ files, store });
  const events = []; fs.watch('/', event => events.push(event), { recursive: true });
  assert.equal(fs.write('/a', 'base'), false);
  assert.equal(store.load(), null);
  fs.write('/a', 'override'); fs.write('/dir/user', 'u'); fs.rm('/dir/b');
  const reopen = () => createVfs({ files, store });
  assert.equal(reopen().read('/a'), 'override'); assert.equal(reopen().read('/dir/b'), undefined);
  assert.equal(createVfs({ files, store: webStorageStore(storage, 'two') }).read('/a'), 'base');
  assert.equal(fs.rm('/dir/b'), false);
  assert.equal(fs.reset('/dir'), true);
  assert.equal(reopen().read('/dir/b'), 'b'); assert.equal(reopen().read('/dir/user'), undefined);
  assert.equal(reopen().read('/directory/c'), 'c');
  assert.equal(fs.reset(), true); assert.equal(reopen().read('/a'), 'base');
  assert.equal(fs.reset(), false);
  assert.equal(events.length, 5);
  fs.write('/user', 'x'); fs.rm('/user');
  assert.deepEqual(JSON.parse(store.load()).entries, []);
});

for (const operation of ['overwrite', 'tombstone', 'reset']) {
  test(`failed durable ${operation}: live/reopen unchanged, no event, recovery works`, () => {
    const storage = new DeterministicStorage();
    const store = webStorageStore(storage, operation);
    const files = { '/a': 'bundled', '/b': 'second' };
    const fs = createVfs({ files, store });
    if (operation === 'reset') { fs.write('/a', 'edited'); fs.rm('/b'); }
    const old = store.load(); const beforeA = fs.read('/a'); const beforeB = fs.read('/b');
    const events = []; fs.watch('/', event => events.push(event), { recursive: true });
    const quota = new DOMException('deterministic quota fault', 'QuotaExceededError');
    storage.failNextSet = quota;
    const mutate = operation === 'overwrite' ? () => fs.write('/a', 'new') : operation === 'tombstone' ? () => fs.rm('/a') : () => fs.reset();
    assert.throws(mutate, error => code('STORAGE')(error) && error.cause === quota);
    assert.equal(store.load(), old);
    assert.equal(fs.read('/a'), beforeA); assert.equal(fs.read('/b'), beforeB);
    const reopened = createVfs({ files, store });
    assert.equal(reopened.read('/a'), beforeA); assert.equal(reopened.read('/b'), beforeB);
    assert.deepEqual(events, []);
    assert.equal(mutate(), true);
    assert.equal(events.length, 1);
    const after = createVfs({ files, store });
    assert.equal(after.read('/a'), fs.read('/a')); assert.equal(after.read('/b'), fs.read('/b'));
    assert.equal(events[0].revision, operation === 'reset' ? 3 : 1);
  });
}

test('load failure and stale writers preserve durable state', () => {
  const storage = new DeterministicStorage();
  const store = webStorageStore(storage, 'stale');
  storage.failNextGet = new Error('unavailable');
  assert.throws(() => createVfs({ store }), code('STORAGE'));
  const first = createVfs({ store }); const second = createVfs({ store });
  first.write('/a', 'a');
  assert.throws(() => second.write('/b', 'b'), code('STALE'));
  assert.equal(second.read('/a'), undefined);
  storage.failNextGet = new Error('read blocked');
  assert.throws(() => first.write('/a', 'new'), code('STORAGE'));
  assert.equal(first.read('/a'), 'a');
  const reopened = createVfs({ store }); reopened.write('/b', 'b');
  assert.deepEqual(reopened.list().map(x => x.name), ['a', 'b']);
});

test('reset and changed-bundle collisions reject atomically', () => {
  const store = memoryStore(); const files = { '/a/x': 'base' };
  const fs = createVfs({ files, store }); fs.rm('/a/x'); fs.write('/a', 'user');
  const snapshot = store.load(); const events = [];
  fs.watch('/', event => events.push(event), { recursive: true });
  assert.throws(() => fs.reset('/a/x'), code('COLLISION'));
  assert.equal(fs.read('/a'), 'user'); assert.equal(store.load(), snapshot); assert.deepEqual(events, []);
  assert.equal(createVfs({ files, store }).read('/a'), 'user');
  assert.throws(() => createVfs({ files: { '/a/new': 'new' }, store }), code('COLLISION'));
  assert.equal(fs.reset('/a'), true); assert.equal(fs.read('/a/x'), 'base');
  assert.deepEqual(events[0].changes.map(x => x.path), ['/a', '/a/x']);
});

test('snapshot validation never repairs or erases corrupt data', () => {
  const bad = ['{', 'null', '[]', '{}',
    JSON.stringify({ version: 2, entries: [] }),
    JSON.stringify({ version: 1, entries: [], extra: true }),
    ...[
      [['/', 'x']], [['a', 'x']], [['//a', 'x']], [['/a', 1]], [['/a', 'x'], ['/a', null]], [['/a']], [['/../a', 'x']],
    ].map(entries => JSON.stringify({ version: 1, entries }))];
  for (const raw of bad) {
    const store = memoryStore(); store.save(raw);
    assert.throws(() => createVfs({ store }), code('SNAPSHOT'));
    assert.equal(store.load(), raw);
  }
  const store = memoryStore(); store.save(JSON.stringify({ version: 1, entries: [['/a', 'x'], ['/a/b', 'y']] }));
  assert.throws(() => createVfs({ store }), code('COLLISION'));
  for (const namespace of ['', ' ', '\n', null]) assert.throws(() => webStorageStore(new DeterministicStorage(), namespace), code('PATH'));
});

test('watch matching is explicit, segment-aware, atomic and immutable', () => {
  const fs = createVfs(); const log = [];
  fs.watch('/a', event => log.push(['exact', event]));
  fs.watch('/a', event => log.push(['recursive', event]), { recursive: true });
  fs.write('/ab/x', 'other'); fs.write('/a/x', 'x'); fs.write('/a/y', 'y');
  assert.deepEqual(log.map(([kind]) => kind), ['recursive', 'recursive']);
  log.length = 0; fs.reset('/a');
  assert.equal(log.length, 1);
  const event = log[0][1];
  assert.deepEqual(event.changes.map(x => x.path), ['/a/x', '/a/y']);
  assert.equal(event.operation, 'reset');
  assert.ok(Object.isFrozen(event)); assert.ok(Object.isFrozen(event.changes)); assert.ok(Object.isFrozen(event.changes[0]));
  assert.throws(() => { event.changes[0].path = '/spoof'; }, TypeError);
  fs.write('/a', 'file');
  assert.deepEqual(log.slice(1).map(([kind]) => kind), ['exact', 'recursive']);
});

test('reentrant notifications are FIFO; recipients captured at commit and unsubscribe cancels queued deliveries', () => {
  const fs = createVfs(); const log = []; let stopB;
  fs.watch('/', event => {
    log.push('A' + event.revision);
    if (event.revision === 1) {
      fs.watch('/', next => log.push('C' + next.revision), { recursive: true });
      fs.write('/b', 'b');
      stopB();
    }
  }, { recursive: true });
  stopB = fs.watch('/', event => log.push('B' + event.revision), { recursive: true });
  fs.write('/a', 'a');
  assert.deepEqual(log, ['A1', 'A2', 'C2']);
  stopB();
  const other = createVfs(); const order = [];
  other.watch('/', event => { order.push('first:' + event.revision); if (event.revision === 1) other.write('/x', 'new'); }, { recursive: true });
  other.watch('/', event => order.push('second:' + event.revision + ':' + other.read('/x')), { recursive: true });
  other.write('/x', 'old');
  assert.deepEqual(order, ['first:1', 'second:1:new', 'first:2', 'second:2:new']);
});

test('observer errors and error-handler errors cannot make a committed write fail', () => {
  const errors = []; const store = memoryStore();
  const fs = createVfs({ store, onWatchError: error => { errors.push(error.message); throw Error('handler'); } });
  const log = [];
  fs.watch('/x', () => { throw Error('listener'); });
  fs.watch('/x', event => log.push(event.revision));
  assert.equal(fs.write('/x', 'saved'), true);
  assert.equal(createVfs({ store }).read('/x'), 'saved');
  assert.deepEqual(errors, ['listener']); assert.deepEqual(log, [1]);
});

test('state-only reset emits when new bundled defaults equal an existing override', () => {
  const store = memoryStore(); const fs = createVfs({ store }); fs.write('/x', 'same');
  const next = createVfs({ files: { '/x': 'same' }, store }); const events = [];
  next.watch('/x', event => events.push(event));
  assert.equal(next.write('/x', 'same'), false);
  assert.equal(next.reset('/x'), true);
  assert.deepEqual(events[0].changes, [{ path: '/x', before: 'same', after: 'same' }]);
});

test('long bounded reentrant chains do not recursively grow the JS stack', () => {
  const fs = createVfs(); let count = 0;
  fs.watch('/x', () => { if (++count < 2500) fs.write('/x', String(count)); });
  fs.write('/x', 'start');
  assert.equal(count, 2500); assert.equal(fs.read('/x'), '2499');
});
