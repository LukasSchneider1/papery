import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { PDFDocument, PDFName } from 'pdf-lib';
import { buildPdfIsolated } from '../pdfjob.js';

const page = (pos, f = {}) => ({ type: 'page', pos, w: 210, h: 297, paper: 'lined', ...f });
const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'papery-pdfjob-'));
const outFile = () => path.join(dir, `${crypto.randomBytes(4).toString('hex')}.pdf`);
const exists = f => fs.stat(f).then(() => true, () => false);

// An asset folder holding one PDF whose only page has a content stream of `mb` MB of spaces, deflated
// to a few hundred KB: what an attacker uploads to exhaust the server's memory.
async function bomb(mb) {
  const doc = await PDFDocument.create(), p = doc.addPage([100, 100]);
  const stream = doc.context.stream(zlib.deflateSync(Buffer.alloc(mb << 20, 0x20), { level: 9 }), { Filter: 'FlateDecode' });
  p.node.set(PDFName.of('Contents'), doc.context.register(stream));
  const bytes = await doc.save(), name = `${crypto.createHash('sha256').update(bytes).digest('hex')}.pdf`;
  const assets = await fs.mkdtemp(path.join(os.tmpdir(), 'papery-bomb-'));
  await fs.writeFile(path.join(assets, name), bytes);
  return { assets, name, size: bytes.length };
}

test('a notebook builds in the child process into a file', async () => {
  const out = outFile();
  await buildPdfIsolated({ user: 'anna', els: { a: page('i', { paper: 'dotted' }), b: page('r') }, title: 'T', only: ['b'], paper: true, assetDir: dir }, out);
  assert.equal((await PDFDocument.load(await fs.readFile(out))).getPageCount(), 1);
  const bad = outFile();
  await assert.rejects(buildPdfIsolated({ user: 'anna', els: { a: page('i') }, only: ['nope'], assetDir: dir }, bad), e => e.status === 400 && /no such pages/.test(e.message));
  assert.equal(await exists(bad), false);
});

test('a PDF that inflates beyond the memory cap fails with 422 instead of taking the server down', async () => {
  const { assets, name, size } = await bomb(600);
  assert.ok(size < 2 << 20, `the bomb is small on disk (${size} bytes)`);
  const before = process.memoryUsage().rss, out = outFile();
  await assert.rejects(
    buildPdfIsolated({ user: 'anna', els: { a: page('i', { pdf: name, pdfPage: 0 }) }, assetDir: assets }, out, { memMB: 300 }),
    e => e.status === 422 && /too big to turn into a PDF \((needs more than 300 MB|ran out of memory)/.test(e.message),
  );
  assert.ok(process.memoryUsage().rss - before < 200 << 20, 'the inflated stream never reached this process');
  assert.equal(await exists(out), false);
  await fs.rm(assets, { recursive: true });
});

test('a build that takes too long is stopped; a cancelled one too', async () => {
  const big = { user: 'anna', els: { a: page('i', { paper: 'dotted', w: 2000, h: 2000 }), b: page('r', { paper: 'dotted', w: 2000, h: 2000 }) }, assetDir: dir };
  await assert.rejects(buildPdfIsolated(big, outFile(), { timeMs: 30 }), e => e.status === 422 && /took longer than/.test(e.message));
  const gone = new AbortController();
  setTimeout(() => gone.abort(), 50);
  await assert.rejects(buildPdfIsolated(big, outFile(), { signal: gone.signal }), e => e.status === 499);
});

test('the largest dotted page builds quickly now', async () => {
  const t = Date.now();
  await buildPdfIsolated({ user: 'anna', els: { a: page('i', { paper: 'dotted', w: 2000, h: 2000 }) }, assetDir: dir }, outFile());
  assert.ok(Date.now() - t < 5000, `took ${Date.now() - t} ms`);
});

test('one user\'s builds wait for each other, not for everyone: another user gets a turn at once', async () => {
  const slow = { user: 'mallory', els: Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`p${i}`, page(`i${i}`, { paper: 'dotted', w: 2000, h: 2000 })])), assetDir: dir };
  // one running, one waiting; a third for the same user is refused
  let theirsDone = false;
  const theirs = Promise.all([buildPdfIsolated(slow, outFile()), buildPdfIsolated(slow, outFile())]).then(() => { theirsDone = true; });
  await assert.rejects(buildPdfIsolated(slow, outFile()), e => e.status === 429);
  await buildPdfIsolated({ user: 'anna', els: { a: page('i') }, assetDir: dir }, outFile());
  assert.equal(theirsDone, false, "anna's build didn't wait for mallory's");
  await theirs;
});

test('a few accounts can\'t keep someone else waiting: whoever was served longest ago goes next', async () => {
  const slow = user => ({ user, els: Object.fromEntries(Array.from({ length: 4 }, (_, i) => [`p${i}`, page(`i${i}`, { paper: 'dotted', w: 2000, h: 2000 })])), assetDir: dir });
  const order = [], run = (job, name, opts) => buildPdfIsolated(job, outFile(), opts).then(() => order.push(name));
  const first = [run(slow('mallory'), 'm1'), run(slow('trudy'), 't1')]; // both slots
  const later = [run(slow('mallory'), 'm2'), run(slow('trudy'), 't2'), run({ user: 'anna', els: { a: page('i') }, assetDir: dir }, 'anna')];
  await Promise.all([...first, ...later]);
  assert.ok(order.indexOf('anna') < order.indexOf('m2') && order.indexOf('anna') < order.indexOf('t2'), order.join(' '));
});

test('background builds get one slot at most: an export always finds the other one', async () => {
  const slow = user => ({ user, els: Object.fromEntries(Array.from({ length: 4 }, (_, i) => [`p${i}`, page(`i${i}`, { paper: 'dotted', w: 2000, h: 2000 })])), assetDir: dir });
  const order = [], run = (job, name, opts) => buildPdfIsolated(job, outFile(), opts).then(() => order.push(name));
  const background = [run(slow('mallory'), 'b1', { background: true }), run(slow('trudy'), 'b2', { background: true })];
  // a background build of anna's own doesn't count against her exports
  const own = run(slow('anna'), 'b3', { background: true });
  await run({ user: 'bob', els: { a: page('i') }, assetDir: dir }, 'bob');
  assert.deepEqual(order, ['bob']);
  await Promise.all([...background, own]);
});

test.after(() => fs.rm(dir, { recursive: true, force: true }));
