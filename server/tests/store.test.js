import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { Store, removeLeftovers } from '../store.js';
import { elements } from '../../web/shared/doc.js';

// A PNG as far as the server checks (its signature), with `body` after it.
const png = body => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), Buffer.from(body)]);
const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'papery-store-'));
const t = (ms, c = 'a') => `${ms.toString(36).padStart(9, '0')}.0000.${c}`;
const op = (n, el, set, c = 'a') => ({ c, n, t: t(n, c), el, set });

test('push, pull since, and dedupe of retried ops', async () => {
  const store = new Store(await tmp());
  assert.deepEqual(await store.push('anna', 'nb1', [op(1, 's1', { v: 1 }), op(2, 's2', { v: 2 })]), { seq: 2, stored: 2 });
  assert.deepEqual(await store.push('anna', 'nb1', [op(2, 's2', { v: 2 }), op(3, 's3', { v: 3 })]), { seq: 3, stored: 1 });
  const r = await store.pull('anna', 'nb1', 1);
  assert.deepEqual(r.ops.map(o => o.el), ['s2', 's3']);
  assert.equal((await store.pull('anna', 'nb1', 3)).ops.length, 0);
  store.close();
});

test('state survives a restart, and a torn last line is ignored', async () => {
  const dir = await tmp();
  let store = new Store(dir);
  await store.push('anna', 'nb', [op(1, 'x', { v: 1 }), op(2, 'y', { v: 2 })]);
  store.close();
  await fs.appendFile(path.join(dir, 'users/anna/docs/nb/log.jsonl'), '{"s":3,"c":"a","n":3,'); // crash mid-write
  store = new Store(dir);
  const r = await store.pull('anna', 'nb', 0);
  assert.equal(r.seq, 2);
  assert.deepEqual(r.ops.map(o => o.el), ['x', 'y']);
  // and writing continues cleanly after the torn line
  await store.push('anna', 'nb', [op(3, 'z', { v: 3 })]);
  store.close();
  assert.equal((await new Store(dir).pull('anna', 'nb', 0)).seq, 3);
});

test('compaction folds the log into a snapshot; old clients get the full state', async () => {
  const dir = await tmp();
  const store = new Store(dir);
  const ops = Array.from({ length: 2001 }, (_, i) => op(i + 1, `s${i % 50}`, { v: i }));
  for (const [a, b] of [[0, 1], [1, 1001], [1001, 2001]]) await store.push('anna', 'nb', ops.slice(a, b)); // at most 1000 a push
  const file = p => path.join(dir, 'users/anna/docs/nb', p);
  assert.equal(await fs.readFile(file('log.jsonl'), 'utf8'), '');
  const r = await store.pull('anna', 'nb', 10);
  assert.deepEqual([r.seq, r.more], [2001, false]);
  assert.equal(elements(r.state).s0.v, 2000);
  // after a restart, the snapshot + new log lines rebuild the same state
  await store.push('anna', 'nb', [op(2002, 's0', { v: 'last' })]);
  store.close();
  // (a device that's behind gets the snapshot, told there's more, then the ops after it)
  const fresh = new Store(dir), again = await fresh.pull('anna', 'nb', 0);
  assert.deepEqual([again.seq, again.more, elements(again.state).s0.v], [2001, true, 2000]);
  const rest = await fresh.pull('anna', 'nb', again.seq);
  assert.deepEqual([rest.seq, rest.ops.map(o => o.set.v)], [2002, ['last']]);
  fresh.close();
});

test('concurrent pushes keep sequence numbers unique and ordered', async () => {
  const store = new Store(await tmp());
  await Promise.all(Array.from({ length: 20 }, (_, i) => store.push('anna', 'nb', [op(1, `e${i}`, { v: i }, `c${i}`)])));
  const r = await store.pull('anna', 'nb', 0);
  assert.deepEqual(r.ops.map(o => o.s), Array.from({ length: 20 }, (_, i) => i + 1));
  store.close();
});

test('bad input is refused before anything is written', async () => {
  const dir = await tmp();
  const store = new Store(dir);
  await assert.rejects(store.push('anna', 'nb', [op(1, 'x', { v: 1 }), { c: 'a' }]), /bad op number/);
  await assert.rejects(store.push('anna', '../evil', [op(1, 'x', { v: 1 })]), /bad document id/);
  await assert.rejects(store.push('anna', 'nb', 'nope'), /list/);
  await assert.rejects(fs.stat(path.join(dir, 'users/anna/docs/nb')));
  store.close();
});

test('assets are named by their hash; names are checked', async () => {
  const store = new Store(await tmp());
  const bytes = Buffer.from('%PDF-1.7 fake');
  const sha = crypto.createHash('sha256').update(bytes).digest('hex');
  assert.equal(await store.putAsset('anna', 'nb', 'application/pdf', bytes), `${sha}.pdf`);
  assert.deepEqual(await fs.readFile(store.assetPath('anna', 'nb', `${sha}.pdf`)), bytes);
  await assert.rejects(store.putAsset('anna', 'nb', 'text/html', bytes), /unsupported/);
  // the named type must match the bytes: a "PNG" that's something else is refused, and leaves nothing behind
  await assert.rejects(store.putAsset('anna', 'nb9', 'image/png', bytes), e => e.status === 415);
  await assert.rejects(store.putAsset('anna', 'nb9', 'application/pdf', Buffer.from('<html>')), e => e.status === 415);
  await assert.rejects(store.putAsset('anna', 'nb9', 'image/jpeg', Buffer.from([0xff, 0xd8, 0xff])), e => e.status === 415); // only the signature
  await assert.rejects(store.putAsset('anna', 'nb9', 'image/gif', Buffer.from('GIF8xxxxxxxxxxxx')), e => e.status === 415);
  assert.deepEqual(await fs.readdir(store.assetDir('anna', 'nb9')), []);
  assert.throws(() => store.assetPath('anna', 'nb', '../../users.json'), /bad asset/);
  // An upload arrives as a stream: same name as the whole buffer; one over the limit leaves nothing behind.
  const { Readable } = await import('node:stream');
  assert.equal(await store.putAsset('anna', 'nb', 'application/pdf', Readable.from([bytes.subarray(0, 4), bytes.subarray(4)])), `${sha}.pdf`);
  await assert.rejects(store.putAsset('anna', 'nb2', 'image/png', Readable.from([Buffer.alloc(600), Buffer.alloc(600)]), 1000), e => e.status === 413);
  assert.deepEqual(await fs.readdir(store.assetDir('anna', 'nb2')), []);
  store.close();
});

test('a pull during a push never reports a seq without its ops', async () => {
  const store = new Store(await tmp());
  await store.push('anna', 'nb', [op(1, 'x', { v: 1 })]);
  const pushing = store.push('anna', 'nb', Array.from({ length: 200 }, (_, i) => op(i + 2, `e${i}`, { v: i })));
  const r = await store.pull('anna', 'nb', 1);
  await pushing;
  assert.equal(r.ops.length, r.seq - 1);
  store.close();
});

test('parallel first loads share one read', async () => {
  const dir = await tmp();
  let store = new Store(dir);
  await store.push('anna', 'nb', [op(1, 'x', { v: 1 })]);
  store.close();
  store = new Store(dir);
  const [a, b] = await Promise.all([store.load('anna', 'nb'), store.load('anna', 'nb')]);
  assert.equal(a, b);
  store.close();
});

test('a failed disk write rolls memory back, so the retry is stored', async () => {
  const dir = await tmp();
  const store = new Store(dir);
  await store.push('anna', 'nb', [op(1, 'x', { v: 1 })]);
  const log = path.join(dir, 'users/anna/docs/nb/log.jsonl');
  await fs.chmod(log, 0o444);
  await assert.rejects(store.push('anna', 'nb', [op(2, 'y', { v: 2 })]));
  assert.equal((await store.pull('anna', 'nb', 0)).seq, 1); // no seq without its op
  await fs.chmod(log, 0o644);
  assert.deepEqual(await store.push('anna', 'nb', [op(2, 'y', { v: 2 })]), { seq: 2, stored: 1 });
  store.close();
  const again = await new Store(dir).pull('anna', 'nb', 0); // after a restart the op is on disk
  assert.deepEqual(again.ops.map(o => o.el), ['x', 'y']);
});

test('deleting a notebook for good removes its document and its unshared cover (a day old: one just uploaded may be on its way)', async () => {
  const dir = await tmp();
  const store = new Store(dir);
  const img = await store.putAsset('anna', 'library', 'image/png', png('cover'));
  const other = await store.putAsset('anna', 'library', 'image/png', png('shared'));
  const young = await store.putAsset('anna', 'library', 'image/png', png('young'));
  for (const name of [img, other]) { const d = new Date(Date.now() - 2 * 864e5); await fs.utimes(store.assetPath('anna', 'library', name), d, d); }
  await store.push('anna', 'library', [
    op(1, 'b1', { type: 'notebook', cover: `img:${img}` }),
    op(2, 'b2', { type: 'notebook', cover: `img:${other}` }),
    op(3, 'b3', { type: 'notebook', cover: `img:${other}` }),
    op(4, 'f1', { type: 'folder' }),
    op(5, 'b4', { type: 'notebook', cover: `img:${young}` }),
  ]);
  for (const id of ['b1', 'b2']) await store.push('anna', id, [op(1, 'p', { v: 1 })]);
  await store.pull('anna', 'b1', 0); // loaded in memory too
  await store.push('anna', 'library', [op(6, 'b1', { del: true }), op(7, 'b2', { del: true }), op(8, 'f1', { del: true }), op(9, 'b4', { del: true })]);
  const docs = path.join(dir, 'users/anna/docs');
  assert.deepEqual((await fs.readdir(docs)).sort(), ['library']);
  const assets = await fs.readdir(path.join(docs, 'library/assets'));
  assert.deepEqual(assets.sort(), [other, young].sort()); // b3 still uses one; the other is too new to tell
  assert.equal((await store.pull('anna', 'b1', 0)).seq, 0); // nothing cached either
  store.close();
});

test('a replaced cover or a deleted element frees its picture, once it is a day old', async () => {
  const store = new Store(await tmp());
  const put = async (doc, s) => store.putAsset('anna', doc, 'image/png', png(s));
  const age = async (doc, name) => { const d = new Date(Date.now() - 2 * 864e5); await fs.utimes(store.assetPath('anna', doc, name), d, d); };
  const exists = (doc, name) => fs.stat(store.assetPath('anna', doc, name)).then(() => true, () => false);
  const [a, b, fresh] = [await put('library', 'a'), await put('library', 'b'), await put('library', 'just uploaded')];
  await age('library', a); await age('library', b);
  await store.push('anna', 'library', [op(1, 'nb1', { type: 'notebook', cover: `img:${a}` }), op(2, 'nb2', { type: 'notebook', cover: `img:${b}` })]);
  await store.push('anna', 'library', [op(3, 'nb1', { cover: 'moss' })]);
  assert.equal(await exists('library', a), false, 'the replaced cover goes');
  assert.equal(await exists('library', b), true, 'a cover in use stays');
  assert.equal(await exists('library', fresh), true, 'a new file whose change may still be on its way stays');
  // elements: a deleted one's picture goes, one still used stays
  const [p, q] = [await put('elements', 'p'), await put('elements', 'q')];
  await age('elements', p); await age('elements', q);
  await store.push('anna', 'elements', [op(1, 'e1', { type: 'element', items: [{ type: 'image', src: p }] }), op(2, 'e2', { type: 'element', items: [{ type: 'image', src: q }] })]);
  await store.push('anna', 'elements', [op(3, 'e1', { del: true })]);
  assert.equal(await exists('elements', p), false);
  assert.equal(await exists('elements', q), true);
  store.close();
});

test('a full account takes no more files or changes, except ones that make room', async () => {
  const dir = await tmp(), store = new Store(dir, { quota: 100_000 });
  let n = 0;
  const op = (el, set) => ({ c: 'q', n: ++n, t: `${n.toString(36).padStart(9, '0')}.0000.q`, el, set });
  await store.push('anna', 'library', [op('nb', { type: 'notebook', name: 'A' })]);
  await store.putAsset('anna', 'nb', 'image/png', png(crypto.randomBytes(60_000)));
  // two uploads at once that don't fit together: not both get in (bytes under way count for each other).
  // In another account: whether one gets in or neither varies, and the room left below must not.
  await store.push('ben', 'library', [op('nb', { type: 'notebook', name: 'B' })]);
  await store.putAsset('ben', 'nb', 'image/png', png(crypto.randomBytes(60_000)));
  const both = await Promise.allSettled([1, 2].map(() => store.putAsset('ben', 'nb', 'image/png', Readable.from([png(crypto.randomBytes(15_000)), crypto.randomBytes(15_000)]))));
  assert.ok(both.some(r => r.reason?.status === 507));
  assert.ok((await store.usage('ben')) <= 100_000);
  assert.deepEqual((await fs.readdir(store.assetDir('ben', 'nb'))).filter(f => f.endsWith('.tmp')), []);
  await assert.rejects(store.putAsset('anna', 'nb', 'image/png', png(crypto.randomBytes(45_000))), e => e.status === 507);
  assert.ok((await store.usage('anna')) <= 100_000);
  assert.deepEqual((await fs.readdir(store.assetDir('anna', 'nb'))).filter(f => f.endsWith('.tmp')), []);
  // a batch of changes bigger than the room left is refused whole
  await assert.rejects(store.push('anna', 'nb', [op('big', { type: 'text', text: 'z'.repeat(40_000) })]), e => e.status === 507);
  // filled up to the brim with changes (sizes from the room left: files count in whole 4 KB blocks)
  const left = 100_000 - (await store.usage('anna'));
  await store.push('anna', 'nb', [op('t', { type: 'text', text: 'x'.repeat(left - 9000) })]);
  await assert.rejects(store.push('anna', 'nb', [op('t2', { type: 'text', text: 'y'.repeat(10_000) })]), e => e.status === 507);
  await assert.rejects(store.copy('anna', 'nb', 'nb2'), e => e.status === 507);
  // deleting still works, and deleting for good makes room again
  await store.push('anna', 'library', [op('nb', { trashed: 1 })]);
  await store.push('anna', 'library', [op('nb', { del: true })]);
  assert.ok((await store.usage('anna')) < 10_000);
  await store.putAsset('anna', 'nb3', 'image/png', png(crypto.randomBytes(20_000)));
  store.close();
});

test('folders of notebooks the library never heard of go after a week; known ones stay', async () => {
  const dir = await tmp(), store = new Store(dir);
  let n = 0;
  const op = (el, set) => ({ c: 'o', n: ++n, t: `${n.toString(36).padStart(9, '0')}.0000.o`, el, set });
  await store.push('anna', 'library', [op('nb', { type: 'notebook', name: 'A' })]);
  for (const id of ['nb', 'stray', 'fresh']) await store.putAsset('anna', id, 'image/png', png(crypto.randomBytes(100)));
  await store.push('anna', 'elements', [op('e', { type: 'snippet' })]);
  const week = new Date(Date.now() - 8 * 864e5);
  for (const id of ['nb', 'stray', 'elements']) for (const f of await fs.readdir(store.docDir('anna', id), { recursive: true })) await fs.utimes(path.join(store.docDir('anna', id), f), week, week);
  store.forget('anna');
  await store.pull('anna', 'stray', 0); // only read lately: still goes
  await store.sweepAllOrphans();
  assert.deepEqual((await store.listDocs('anna')).sort(), ['elements', 'fresh', 'library', 'nb']);
  store.close();
});

test('pushes are bounded: changes per push, size of a notebook, deletions only of what exists', async () => {
  const dir = await tmp(), store = new Store(dir, { quota: 50_000, docLimit: 30_000 });
  let n = 0;
  const op = (el, set) => ({ c: 'b', n: ++n, t: `${n.toString(36).padStart(9, '0')}.0000.b`, el, set });
  await assert.rejects(store.push('anna', 'nb', Array.from({ length: 1001 }, (_, i) => op(`e${i}`, { v: 1 }))), e => e.status === 413);
  await store.push('anna', 'nb', [op('a', { text: 'x'.repeat(25_000) })]);
  await assert.rejects(store.push('anna', 'nb', [op('b', { text: 'y'.repeat(10_000) })]), e => e.status === 507 && /notebook is full/.test(e.message));
  await store.push('anna', 'nb', [op('a', { del: true })]); // deleting still works in a full notebook
  // a full account: deleting what exists works; "deleting" new ids or with a big value is writing, and refused
  await store.push('anna', 'nb2', [op('c', { text: 'z'.repeat(20_000) })]);
  await assert.rejects(store.push('anna', 'nb2', [op('d', { text: 'w'.repeat(10_000) })]), e => e.status === 507);
  await assert.rejects(store.push('anna', 'nb2', Array.from({ length: 500 }, (_, i) => op(`new${i}`, { del: true }))), e => e.status === 507);
  await assert.rejects(store.push('anna', 'nb2', [op('c', { del: 'v'.repeat(20_000) })]), e => e.status === 507);
  await store.push('anna', 'nb2', [op('c', { del: true })]);
  store.close();
});

test('documents in memory are dropped, longest unused first, past the memory limit', async () => {
  const dir = await tmp(), store = new Store(dir, { memoryLimit: 25_000 });
  let n = 0;
  const op = (el, set) => ({ c: 'm', n: ++n, t: `${n.toString(36).padStart(9, '0')}.0000.m`, el, set });
  for (const id of ['d1', 'd2', 'd3']) await store.push('anna', id, [op('a', { text: id.repeat(5_000) })]);
  store.docs.clear();
  for (const id of ['d1', 'd2', 'd3']) { await store.load('anna', id); await new Promise(r => setTimeout(r, 5)); }
  assert.deepEqual([...store.docs.keys()].sort(), ['anna/d2', 'anna/d3']);
  assert.equal((await store.pull('anna', 'd1', 0)).ops.length, 1); // read again from disk when needed
  store.close();
});

test('documents written to at once may pass the memory limit, and the cache shrinks back once they are done', async () => {
  const dir = await tmp(), store = new Store(dir, { memoryLimit: 25_000 });
  let n = 0;
  const op = (el, set) => ({ c: 'm', n: ++n, t: `${n.toString(36).padStart(9, '0')}.0000.m`, el, set });
  // Grown by writes only (no load in between that would trim): several accounts writing at the same time
  await Promise.all(['anna', 'ben', 'cleo'].map(u => store.push(u, 'nb', [op('a', { text: 'w'.repeat(20_000) })])));
  assert.equal(store.docs.size, 1, 'only the one written last stays'); // which one that is varies
  await store.copy('cleo', 'nb', 'nb2');
  assert.ok(store.docs.size <= 1);
  assert.equal((await store.pull('anna', 'nb', 0)).ops.length, 1);
  store.close();
});

test('snapshots: one line per element, the old single-object ones still read; big ones never stall the server', async () => {
  const dir = await tmp();
  const old = { seq: 2, clients: { a: 2 }, els: { x: { f: { v: 1 }, t: { v: t(1) } }, y: { f: { v: 2 }, t: { v: t(2) } } } };
  await fs.mkdir(path.join(dir, 'users/anna/docs/nb'), { recursive: true });
  await fs.writeFile(path.join(dir, 'users/anna/docs/nb/snapshot.json'), JSON.stringify({ state: old }));
  let store = new Store(dir);
  assert.deepEqual(elements((await store.pull('anna', 'nb', 0)).state), { x: { v: 1 }, y: { v: 2 } });
  // ~40 MB of elements, folded into a snapshot
  const text = 'z'.repeat(20_000);
  for (let b = 0; b < 2; b++) await store.push('anna', 'nb', Array.from({ length: 1000 }, (_, i) => op(3 + b * 1000 + i, `e${b * 1000 + i}`, { text })));
  const snap = await fs.readFile(path.join(dir, 'users/anna/docs/nb/snapshot.json'), 'utf8');
  assert.match(snap, /^\{"seq":2002,"clients":/);
  assert.equal(snap.split('\n').filter(Boolean).length, 1 + 2002);
  // reading it back and sending it whole both leave the event loop free (no step longer than ~50 ms)
  store.close();
  store = new Store(dir);
  let worst = 0, last = performance.now();
  const lag = setInterval(() => { const now = performance.now(); worst = Math.max(worst, now - last); last = now; }, 5);
  let sent = 0;
  for await (const piece of (await store.pullPieces('anna', 'nb', 0)).pieces) sent += piece.length;
  clearInterval(lag);
  const r = await store.pull('anna', 'nb', 0);
  assert.equal(r.seq, 2002);
  assert.equal(elements(r.state).e1999.text.length, 20_000);
  assert.equal(elements(r.state).x.v, 1);
  assert.ok(sent > 40e6);
  assert.ok(worst < 100, `the event loop stalled for ${Math.round(worst)} ms`);
  store.close();
});

test('an element is made of bounded pieces: 4 MB per field, 64 fields; even the biggest never stalls the server', async () => {
  const dir = await tmp();
  let store = new Store(dir);
  let n = 0;
  const o = (el, set) => op(++n, el, set, 'h');
  await assert.rejects(store.push('anna', 'nb', [o('a', { text: 'x'.repeat(4 << 20) })]), e => e.status === 400 && /too big/.test(e.message));
  await assert.rejects(store.push('anna', 'nb', [o('a', Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`f${i}`, 1]))), o('a', Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`g${i}`, 1])))]), e => e.status === 400 && /64 fields/.test(e.message));
  assert.equal((await store.pull('anna', 'nb', 0)).seq, 0); // refused whole
  // a huge element: 24 fields of almost 4 MB, ~100 MB (as several pushes, like the app would)
  const big = 'y'.repeat((4 << 20) - 16);
  for (let i = 0; i < 24; i += 2) await store.push('anna', 'nb', [o('huge', { [`f${i}`]: big, [`f${i + 1}`]: big })]);
  await store.compact(store.docDir('anna', 'nb'), await store.load('anna', 'nb'));
  store.close();
  store = new Store(dir);
  let worst = 0, last = performance.now();
  const lag = setInterval(() => { const now = performance.now(); worst = Math.max(worst, now - last); last = now; }, 5);
  let sent = 0;
  for await (const piece of (await store.pullPieces('anna', 'nb', 0)).pieces) sent += piece.length;
  clearInterval(lag);
  assert.ok(sent > 95e6);
  assert.ok(worst < 100, `the event loop stalled for ${Math.round(worst)} ms`);
  store.close();
});

test('a pull reads the files as they were when it began: later writes and a new snapshot don\'t mix in', async () => {
  const dir = await tmp(), store = new Store(dir);
  let n = 0;
  const o = (el, set) => op(++n, el, set, 'p');
  await store.push('anna', 'nb', [o('a', { v: 1 }), o('b', { v: 2 })]);
  const begun = await store.pullPieces('anna', 'nb', 0); // opened, not read yet (a slow reader)
  for (let i = 0; i < 2; i++) await store.push('anna', 'nb', Array.from({ length: 1000 }, (_, j) => o(`x${i}-${j}`, { v: j })));
  assert.equal(await fs.readFile(path.join(store.docDir('anna', 'nb'), 'log.jsonl'), 'utf8'), ''); // compacted meanwhile
  let text = '';
  for await (const p of begun.pieces) text += p;
  const r = JSON.parse(text);
  assert.deepEqual([r.seq, r.ops.map(x => x.el)], [2, ['a', 'b']]);
  // the document is no longer needed in memory for that: pulls of an evicted one work the same
  store.docs.clear();
  const now = await store.pull('anna', 'nb', 0);
  assert.equal(Object.keys(now.state.els).length, 2002);
  store.close();
});

test('documents are read into memory only as far as there is room: big ones one after another', async () => {
  const dir = await tmp();
  let store = new Store(dir);
  let n = 0;
  for (const id of ['b1', 'b2', 'b3']) await store.push('anna', id, [op(++n, 'a', { text: 'q'.repeat(25_000) }, 'l')]);
  store.close();
  store = new Store(dir, { memoryLimit: 30_000 });
  let most = 0;
  const read = store.read.bind(store);
  store.read = async (...a) => { most = Math.max(most, store.loadingBytes); return read(...a); };
  await Promise.all(['b1', 'b2', 'b3'].map(id => store.load('anna', id)));
  assert.ok(most <= 30_000, `${most} bytes were being read at once`);
  // pulls don't read documents into memory at all
  store.docs.clear();
  assert.equal((await store.pull('anna', 'b1', 0)).ops.length, 1);
  assert.equal(store.docs.size, 0);
  store.close();
});

test('a torn line ending inside a character is cut exactly; the line before it stays whole', async () => {
  const dir = await tmp();
  let store = new Store(dir);
  await store.push('anna', 'nb', [op(1, 'x', { text: 'Grüße 漢字' })]);
  store.close();
  const log = path.join(dir, 'users/anna/docs/nb/log.jsonl'), before = (await fs.stat(log)).size;
  await fs.appendFile(log, Buffer.concat([Buffer.from('{"s":2,"c":"a","n":2,"t":"x","el":"y","set":{"text":"'), Buffer.from('漢').subarray(0, 2)]));
  store = new Store(dir);
  assert.deepEqual((await store.pull('anna', 'nb', 0)).ops.map(o => o.set.text), ['Grüße 漢字']); // a pull sends whole lines only
  await store.load('anna', 'nb'); // reading it into memory cuts the torn part off
  assert.equal((await fs.stat(log)).size, before);
  store.close();
});

test('the quota counts appends as the walk counts files; a full notebook and a full account say which', async () => {
  const dir = await tmp(), store = new Store(dir, { quota: 1 << 30, docLimit: 300_000 });
  let n = 0;
  for (let i = 0; i < 30; i++) await store.push('anna', `d${i}`, [op(++n, 'a', { v: i }, 'q')]); // many small notebooks
  for (let i = 0; i < 20; i++) await store.push('anna', 'd0', [op(++n, `b${i}`, { text: 'w'.repeat(3000) }, 'q')]);
  const counted = await store.usage('anna');
  store.recount('anna');
  assert.equal(counted, await store.usage('anna'));
  await store.push('anna', 'big', [op(++n, 'a', { text: 'x'.repeat(290_000) }, 'q')]);
  assert.match((await store.tooFull('anna', 'big', 100_000)).message, /notebook is full/);
  assert.equal(await store.tooFull('anna', 'other', 100_000), null);
  store.quota = counted + 1000;
  assert.match((await store.tooFull('anna', 'other', 100_000)).message, /account’s storage is full/);
  store.close();
});

test('temp files a crash left behind are removed on start; nothing else is', async () => {
  const dir = await tmp(), nb = path.join(dir, 'users/anna/docs/nb');
  await fs.mkdir(path.join(nb, 'assets'), { recursive: true });
  for (const f of ['snapshot.json.1a2b3c4d.tmp', 'log.jsonl.5e6f7a8b.tmp', 'assets/upload.abcdef123456.tmp', 'snapshot.json', 'log.jsonl', 'assets/x.png'])
    await fs.writeFile(path.join(nb, f), 'x');
  await fs.writeFile(path.join(dir, 'users.json.123.deadbeef.tmp'), '{');
  // Names people chose, in the PDF folder: a folder and a file that only end in .tmp stay
  const pdf = path.join(dir, 'users/anna/PDF');
  await fs.mkdir(path.join(pdf, 'Drafts.tmp'), { recursive: true });
  await fs.writeFile(path.join(pdf, 'Drafts.tmp/notes.tmp'), 'x');
  await fs.writeFile(path.join(pdf, 'Maths.pdf.0a1b2c3d.tmp'), 'x'); // a PDF half-built when it crashed
  assert.equal(await removeLeftovers(dir), 5);
  assert.deepEqual((await fs.readdir(nb, { recursive: true })).sort(), ['assets', 'assets/x.png', 'log.jsonl', 'snapshot.json']);
  assert.deepEqual((await fs.readdir(pdf, { recursive: true })).sort(), ['Drafts.tmp', 'Drafts.tmp/notes.tmp']);
  assert.deepEqual(await fs.readdir(dir), ['users']);
});
