import test from 'node:test';
import assert from 'node:assert/strict';
import * as fc from 'fast-check';
import { createVfs, memoryStore, normalizePath, VfsError } from '../dist/index.js';

const text = fc.oneof(fc.string(), fc.constantFrom('', '\u0000', 'λ / 🦊', '\r\n', '__proto__'));
const segment = fc.stringMatching(/^[a-z][a-z0-9]{0,7}$/);
const code = expected => error => error instanceof VfsError && error.code === expected;

test('property: arbitrary text survives normalized writes and reopen without bundle mutation', () => {
  fc.assert(fc.property(segment, segment, text, text, (directory, filename, bundled, edited) => {
    const path = `/${directory}/${filename}`;
    const files = Object.freeze({ [path]: bundled });
    const store = memoryStore();
    const fs = createVfs({ files, store });
    assert.equal(fs.read(`//${directory}/./${filename}/`), bundled);
    assert.equal(fs.write(`/${directory}/../${directory}/${filename}`, edited), bundled !== edited);
    assert.equal(fs.read(path), edited);
    assert.equal(createVfs({ files, store }).read(path), edited);
    assert.equal(files[path], bundled);
    assert.equal(fs.rm(path), true);
    assert.equal(createVfs({ files, store }).read(path), undefined);
    assert.equal(fs.reset(path), true);
    assert.equal(createVfs({ files, store }).read(path), bundled);
  }), { seed: 42017, numRuns: 300 });
});

// The oracle uses six independent cells with inherited/edited/deleted states.
// It neither serializes snapshots nor uses the production path/tree helpers.
const paths = ['/a/f0', '/a/f1', '/ab/f0', '/ab/f1', '/z/f0', '/z/f1'];
const resetPaths = ['/', '/a', '/ab', '/a/f0', '/missing'];
const inherited = Symbol('inherited');
const removed = Symbol('removed');
const operations = fc.array(fc.record({
  kind: fc.constantFrom('write', 'rm', 'reset', 'reopen'),
  index: fc.integer({ min: 0, max: paths.length - 1 }),
  value: text,
}), { minLength: 1, maxLength: 80 });

test('property: state sequences agree with independent cell oracle, events and reopened trees', () => {
  fc.assert(fc.property(text, text, operations, (first, second, commands) => {
    const files = { '/a/f0': first, '/ab/f0': second, '/z/f0': '' };
    const store = memoryStore();
    const cells = paths.map(() => inherited);
    const events = [];
    let revision = 0;
    let fs;
    const open = () => {
      fs = createVfs({ files, store });
      fs.watch('/', event => events.push(event), { recursive: true });
      revision = 0;
    };
    const visible = index => cells[index] === inherited ? files[paths[index]] : cells[index] === removed ? undefined : cells[index];
    const assertTree = actual => {
      for (let index = 0; index < paths.length; index++) assert.equal(actual.read(paths[index]), visible(index));
      const directories = [...new Set(paths.filter((_, index) => visible(index) !== undefined).map(path => path.split('/')[1]))].sort();
      assert.deepEqual(actual.list(), directories.map(name => ({ path: `/${name}`, name, kind: 'directory' })));
      for (const directory of ['a', 'ab', 'z']) {
        const children = paths.filter((path, index) => path.split('/')[1] === directory && visible(index) !== undefined);
        if (!children.length) assert.throws(() => actual.list(`/${directory}`), code('NOT_FOUND'));
        else assert.deepEqual(actual.list(`/${directory}`), children.map(path => ({ path, name: path.split('/')[2], kind: 'file' })));
      }
    };
    open();
    for (const command of commands) {
      const before = paths.map((_, index) => visible(index));
      const previous = [...cells];
      const eventCount = events.length;
      let actualChanged;
      let operationPath;
      if (command.kind === 'reopen') {
        open();
      } else if (command.kind === 'write') {
        operationPath = paths[command.index];
        if (visible(command.index) !== command.value) cells[command.index] = command.value;
        actualChanged = fs.write(operationPath, command.value);
      } else if (command.kind === 'rm') {
        operationPath = paths[command.index];
        if (visible(command.index) !== undefined) cells[command.index] = Object.hasOwn(files, operationPath) ? removed : inherited;
        actualChanged = fs.rm(operationPath);
      } else {
        operationPath = resetPaths[command.index % resetPaths.length];
        const selected = operationPath.split('/').filter(Boolean);
        for (let index = 0; index < paths.length; index++) {
          const parts = paths[index].split('/').filter(Boolean);
          if (selected.every((part, partIndex) => parts[partIndex] === part)) cells[index] = inherited;
        }
        actualChanged = fs.reset(operationPath);
      }
      const changed = paths.filter((_, index) => cells[index] !== previous[index]);
      if (command.kind !== 'reopen') {
        assert.equal(actualChanged, changed.length > 0);
        assert.equal(events.length, eventCount + Number(changed.length > 0));
        if (changed.length) {
          assert.deepEqual(events.at(-1), {
            revision: ++revision,
            operation: command.kind,
            path: operationPath,
            changes: changed.map(path => {
              const index = paths.indexOf(path);
              return { path, before: before[index], after: visible(index) };
            }),
          });
        }
      }
      assertTree(fs);
      assertTree(createVfs({ files, store }));
    }
  }), { seed: 91703, numRuns: 200 });
});

test('property: lexical normalization is idempotent and parent traversal cannot escape root', () => {
  fc.assert(fc.property(fc.array(segment, { minLength: 1, maxLength: 10 }), parts => {
    const canonical = '/' + parts.join('/');
    const equivalent = '//' + parts.map(part => `./${part}//`).join('') + './';
    assert.equal(normalizePath(equivalent), canonical);
    assert.equal(normalizePath(normalizePath(equivalent)), canonical);
    assert.equal(normalizePath(canonical + '/..'.repeat(parts.length)), '/');
    assert.throws(() => normalizePath(canonical + '/..'.repeat(parts.length + 1)), code('PATH'));
  }), { seed: 31729, numRuns: 300 });
});

test('property: recursive reset and watches use whole segments', () => {
  fc.assert(fc.property(segment, text, text, (name, left, right) => {
    const fs = createVfs();
    const seen = [];
    fs.watch(`/${name}`, event => seen.push(event), { recursive: true });
    fs.write(`/${name}/file`, left);
    fs.write(`/${name}x/file`, right);
    assert.equal(seen.length, 1);
    fs.reset(`/${name}`);
    assert.equal(fs.read(`/${name}/file`), undefined);
    assert.equal(fs.read(`/${name}x/file`), right);
    assert.equal(seen.length, 2);
    assert.equal(fs.reset(`/${name}`), false);
    assert.equal(seen.length, 2);
  }), { seed: 21943, numRuns: 250 });
});

test('property: reset collision rejects atomically and broader reset recovers', () => {
  fc.assert(fc.property(segment, segment, text, text, (parent, child, bundled, edited) => {
    const basePath = `/${parent}/${child}`;
    const files = { [basePath]: bundled };
    const store = memoryStore();
    const fs = createVfs({ files, store });
    fs.rm(basePath);
    fs.write(`/${parent}`, edited);
    const events = [];
    fs.watch('/', event => events.push(event), { recursive: true });
    const persistedBefore = store.load();
    assert.throws(() => fs.reset(basePath), code('COLLISION'));
    assert.equal(store.load(), persistedBefore);
    assert.equal(events.length, 0);
    assert.equal(fs.read(`/${parent}`), edited);
    assert.equal(createVfs({ files, store }).read(`/${parent}`), edited);
    assert.equal(fs.reset(`/${parent}`), true);
    assert.equal(fs.read(basePath), bundled);
    assert.equal(createVfs({ files, store }).read(basePath), bundled);
    assert.equal(events.length, 1);
  }), { seed: 72103, numRuns: 250 });
});
