import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, applyOp, mergeState, checkOp, elements, makeClock, between } from '../../web/shared/doc.js';

const op = (c, n, t, el, set) => ({ c, n, t, el, set });
const clock = (ms, count, c) => `${ms.toString(36).padStart(9, '0')}.${count.toString(36).padStart(4, '0')}.${c}`;

test('ops from different devices merge to the same state whichever device comes first', () => {
  const ops = [
    op('ipad', 1, clock(100, 0, 'ipad'), 's1', { pts: [1, 2], color: 'red' }),
    op('mac', 1, clock(105, 0, 'mac'), 's1', { color: 'blue' }),
    op('ipad', 2, clock(110, 0, 'ipad'), 's2', { pts: [3] }),
    op('mac', 2, clock(120, 0, 'mac'), 's2', { del: true }),
  ];
  const a = emptyState(), c = emptyState();
  ops.forEach(o => applyOp(a, o));
  // Each device's own ops stay in order (queue and server log guarantee that); devices interleave freely.
  [ops[1], ops[0], ops[3], ops[2]].forEach(o => applyOp(c, o));
  assert.deepEqual(elements(a), elements(c));
  assert.deepEqual(elements(a), { s1: { pts: [1, 2], color: 'blue' } });
});

test('newer clock wins per field, older one is ignored', () => {
  const s = emptyState();
  applyOp(s, op('a', 1, clock(200, 0, 'a'), 'x', { v: 'new' }));
  applyOp(s, op('b', 1, clock(100, 0, 'b'), 'x', { v: 'old', w: 1 }));
  assert.deepEqual(elements(s).x, { v: 'new', w: 1 });
});

test('ties on wall time are broken by counter, then client id', () => {
  const s = emptyState();
  applyOp(s, op('b', 1, clock(100, 0, 'b'), 'x', { v: 'b' }));
  applyOp(s, op('a', 1, clock(100, 0, 'a'), 'x', { v: 'a' }));
  assert.equal(elements(s).x.v, 'b');
});

test('a retried op is dropped', () => {
  const s = emptyState();
  const o = op('a', 1, clock(1, 0, 'a'), 'x', { v: 1 });
  assert.equal(applyOp(s, o), true);
  assert.equal(applyOp(s, o), false);
});

test('delete and undo are just fields', () => {
  const s = emptyState();
  applyOp(s, op('a', 1, clock(1, 0, 'a'), 'x', { v: 1 }));
  applyOp(s, op('a', 2, clock(2, 0, 'a'), 'x', { del: true }));
  assert.deepEqual(elements(s), {});
  assert.ok(elements(s, { deleted: true }).x);
  applyOp(s, op('a', 3, clock(3, 0, 'a'), 'x', { del: false }));
  assert.equal(elements(s).x.v, 1);
});

test('checkOp rejects malformed and dangerous ops', () => {
  const good = op('a', 1, clock(1, 0, 'a'), 'x', { v: 1 });
  assert.equal(checkOp(good), null);
  for (const bad of [
    null, [], { ...good, c: '../x' }, { ...good, n: 0 }, { ...good, n: 1.5 }, { ...good, t: 'yesterday' },
    { ...good, el: 'a/b' }, { ...good, el: '__proto__' }, { ...good, c: '__proto__' }, { ...good, set: [] }, { ...good, set: {} }, { ...good, set: JSON.parse('{"__proto__": 1}') },
    { ...good, set: { 'a b': 1 } }, { ...good, set: Object.fromEntries(Array.from({ length: 65 }, (_, i) => [`k${i}`, i])) },
  ]) assert.notEqual(checkOp(bad), null, JSON.stringify(bad));
});

test('clock never goes backwards and sorts after what it observed', () => {
  let now = 1000;
  const c = makeClock('a', () => now);
  const t1 = c.next(), t2 = c.next();
  assert.ok(t2 > t1);
  now = 500; // wall clock jumped back
  assert.ok(c.next() > t2);
  c.observe(clock(9999, 3, 'z'));
  const t3 = c.next();
  assert.ok(t3 > clock(9999, 3, 'z'));
});

test('between() always fits a key between two others', () => {
  let keys = [between()];
  for (let i = 0; i < 300; i++) {
    const at = (i * 7919) % (keys.length + 1); // insert at varied spots, including both ends
    const k = between(keys[at - 1] || '', keys[at] || '');
    assert.ok((at === 0 || keys[at - 1] < k) && (at === keys.length || k < keys[at]), `${keys[at - 1]} < ${k} < ${keys[at]}`);
    keys.splice(at, 0, k);
  }
  assert.ok(keys.every(k => k.length < 40));
  assert.throws(() => between('b', 'a'));
});

test('ids that shadow Object.prototype are plain ids', () => {
  const s = emptyState();
  applyOp(s, op('constructor', 1, clock(1, 0, 'constructor'), 'constructor', { toString: 'x', hasOwnProperty: 2 }));
  applyOp(s, op('toString', 1, clock(2, 0, 'toString'), 'toString', { valueOf: 1 }));
  assert.deepEqual(elements(s), { constructor: { toString: 'x', hasOwnProperty: 2 }, toString: { valueOf: 1 } });
  assert.equal(applyOp(s, op('constructor', 1, clock(3, 0, 'constructor'), 'x', { v: 1 })), false);
});

test('between() refuses keys it could never have made instead of looping', () => {
  assert.throws(() => between('a', 'a0'), /bad key/);
  assert.throws(() => between('a0', 'b'), /bad key/);
  assert.throws(() => between('A', ''), /bad key/);
});

test('clock counter overflow borrows a millisecond and keeps the format', () => {
  const c = makeClock('a', () => 5);
  c.observe(clock(5, 36 ** 4 - 1, 'z'));
  const t = c.next();
  assert.equal(checkOp({ c: 'a', n: 1, t, el: 'x', set: { v: 1 } }), null);
  assert.ok(t > clock(5, 36 ** 4 - 1, 'z'));
  c.observe('garbage'); // ignored
  assert.ok(c.next() > t);
});

test('merging two states equals applying all their ops, in either direction', () => {
  const ops = [
    op('ipad', 1, clock(100, 0, 'ipad'), 's1', { pts: [1], color: 'red' }),
    op('mac', 1, clock(105, 0, 'mac'), 's1', { color: 'blue' }),
    op('ipad', 2, clock(110, 0, 'ipad'), 's2', { pts: [3] }),
    op('mac', 2, clock(120, 0, 'mac'), 's2', { del: true }),
    op('ipad', 3, clock(130, 0, 'ipad'), 'constructor', { v: 1 }),
  ];
  const all = emptyState();
  ops.forEach(o => applyOp(all, o));
  // Tab A saw ipad 1-3 and mac 1; tab B saw ipad 1 and mac 1-2.
  const build = list => { const s = emptyState(); list.forEach(i => applyOp(s, ops[i])); return s; };
  const a = build([0, 1, 2, 4]), b = build([0, 1, 3]);
  const ab = structuredClone(a), ba = structuredClone(b);
  assert.equal(mergeState(ab, b), true);
  assert.equal(mergeState(ba, a), true);
  for (const m of [ab, ba]) {
    assert.deepEqual(elements(m, { deleted: true }), elements(all, { deleted: true }));
    assert.deepEqual(m.clients, all.clients);
  }
  assert.equal(mergeState(ab, b), false); // nothing new the second time
  // A retried op after a merge is still recognised as a duplicate.
  assert.equal(applyOp(ab, ops[3]), false);
});
