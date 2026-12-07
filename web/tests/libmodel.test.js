import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, applyOp, elements } from '../shared/doc.js';
import * as L from '../assets/libmodel.js';

// A tiny in-memory library: apply changes the way Doc.change() does.
function lib() {
  const state = emptyState();
  let n = 0;
  return {
    apply(changes) { for (const [el, set] of changes) applyOp(state, { c: 't', n: ++n, t: `${String(n).padStart(9, '0')}.0000.t`, el, set }); return changes[0]?.[0]; },
    get els() { return elements(state); },
  };
}

test('folders, notebooks and paths', () => {
  const l = lib();
  const uni = l.apply(L.newFolder('  Uni  '));
  const sem = l.apply(L.newFolder('Semester 3', uni));
  const nb = l.apply(L.newBook({ name: 'Algorithms', parent: sem }));
  assert.equal(l.els[uni].name, 'Uni');
  assert.deepEqual(L.foldersIn(l.els, '').map(f => f.name), ['Uni']);
  assert.deepEqual(L.booksIn(l.els, sem).map(b => b.id), [nb]);
  assert.deepEqual(L.pathTo(l.els, nb), [uni, sem]);
  assert.deepEqual(L.pathTo(l.els, sem), [uni, sem]);
  assert.deepEqual(L.descendants(l.els, uni).sort(), [sem, nb].sort());
});

test('trash hides contents, restore brings them back, purge deletes the subtree', () => {
  const l = lib();
  const f = l.apply(L.newFolder('Old'));
  const sub = l.apply(L.newFolder('Sub', f));
  const nb = l.apply(L.newBook({ name: 'Inside', parent: sub }));
  l.apply(L.trash(f));
  assert.equal(L.inTrash(l.els, nb), true);
  assert.deepEqual(L.allBooks(l.els), []);
  assert.deepEqual(L.trashTop(l.els).map(e => e.id), [f]); // only the folder, not its contents
  l.apply(L.restore(l.els, f));
  assert.equal(L.allBooks(l.els).length, 1);
  l.apply(L.trash(f));
  l.apply(L.emptyTrash(l.els));
  assert.deepEqual(l.els, {});
});

test('restoring an item whose folder is still trashed puts it at the top level', () => {
  const l = lib();
  const f = l.apply(L.newFolder('F'));
  const nb = l.apply(L.newBook({ name: 'N', parent: f }));
  l.apply(L.trash(nb));
  l.apply(L.trash(f));
  l.apply(L.restore(l.els, nb));
  assert.equal(l.els[nb].parent, '');
  assert.deepEqual(L.booksIn(l.els, '').map(b => b.id), [nb]);
});

test('items whose folder was deleted elsewhere show up at the top level', () => {
  const l = lib();
  const f = l.apply(L.newFolder('F'));
  const nb = l.apply(L.newBook({ name: 'N', parent: f }));
  l.apply([[f, { del: true }]]); // another device purged only the folder
  assert.deepEqual(L.booksIn(l.els, '').map(b => b.id), [nb]);
});

test('a folder cannot move into itself or its children', () => {
  const l = lib();
  const a = l.apply(L.newFolder('A'));
  const b = l.apply(L.newFolder('B', a));
  const c = l.apply(L.newFolder('C'));
  assert.throws(() => L.move(l.els, a, b));
  assert.throws(() => L.move(l.els, a, a));
  assert.deepEqual(L.moveTargets(l.els, a).map(f => f.id), [c]);
  l.apply(L.move(l.els, c, b));
  assert.deepEqual(L.pathTo(l.els, c), [a, b, c]);
});

test('a parent cycle from two devices can not hang the app', () => {
  const l = lib();
  const a = l.apply(L.newFolder('A'));
  const b = l.apply(L.newFolder('B'));
  // device 1 moved A into B, device 2 moved B into A, both offline: the merge has a cycle
  l.apply([[a, { parent: b }], [b, { parent: a }]]);
  assert.equal(L.inTrash(l.els, a), false);
  assert.deepEqual(L.foldersIn(l.els, '').map(f => f.name).sort(), ['A', 'B']); // still reachable
});

test('search ignores case and accents, sort by name is natural', () => {
  const l = lib();
  l.apply(L.newBook({ name: 'Lineare Algebra' }));
  l.apply(L.newBook({ name: 'Übung 10' }));
  l.apply(L.newBook({ name: 'Übung 9' }));
  assert.deepEqual(L.search(l.els, 'LINEAR').map(e => e.name), ['Lineare Algebra']);
  assert.equal(L.search(l.els, 'ubung').length, 2);
  assert.deepEqual(L.sortList(L.allBooks(l.els), 'name').map(b => b.name), ['Lineare Algebra', 'Übung 9', 'Übung 10']);
  assert.deepEqual(L.search(l.els, '   '), []);
});

test('every English UI string has a German one', async () => {
  // i18n.js reads document/localStorage at import; give it just enough to load in Node.
  globalThis.document ??= { documentElement: {} };
  globalThis.localStorage ??= { getItem: () => null };
  const { keys } = await import('../assets/i18n.js');
  assert.deepEqual(keys('en').filter(k => !keys('de').includes(k)), []);
});
