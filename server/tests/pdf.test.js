import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { PDFDocument, degrees } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { buildPdf } from '../pdf.js';
import { PdfTree, fileName, layout } from '../pdftree.js';
import { LIMITS } from '../pdfjob.js';
import { Store } from '../store.js';
import { encode } from '../../web/assets/ink.js';
import { elements } from '../../web/shared/doc.js';

const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'papery-pdf-'));
const page = (pos, extra = {}) => ({ type: 'page', pos, paper: 'lined', color: 'white', w: 148, h: 210, ...extra });
const stroke = (pg, z) => ({ type: 'stroke', page: pg, z, tool: 'pen', style: 'fountain', color: '#1E2125', w: 0.5, pts: encode([{ x: 10, y: 10, p: 0.5 }, { x: 50, y: 20, p: 0.7 }]) });
const noAssets = async () => { throw new Error('no assets here'); };
const sizes = async bytes => (await PDFDocument.load(bytes)).getPages().map(p => p.getSize()).map(({ width, height }) => [Math.round(width), Math.round(height)]);

test('pages in order and size, filtered on request; a never opened notebook is one blank page', async () => {
  const els = { b: page('r', { w: 210, h: 297, paper: 'squared' }), a: page('i', { color: 'dark', paper: 'dotted' }), s: stroke('a', 'z'), t: { type: 'text', page: 'b', z: 'y', x: 10, y: 10, w: 60, pt: 12, text: 'Grüße 日本\nzweite Zeile', color: '#E0402F', font: 'hand' } };
  assert.deepEqual(await sizes(await buildPdf({ els, readAsset: noAssets })), [[420, 595], [595, 842]]);
  assert.deepEqual(await sizes(await buildPdf({ els, readAsset: noAssets, only: new Set(['b']), paper: false })), [[595, 842]]);
  await assert.rejects(buildPdf({ els, readAsset: noAssets, only: new Set(['nope']) }), /no such pages/);
  assert.deepEqual(await sizes(await buildPdf({ els: {}, readAsset: noAssets, book: { size: [216, 279] } })), [[612, 791]]);
});

test('text boxes use the editor\'s fonts; other characters fall back to DejaVu Sans, Droid Sans Fallback (CJK) and Noto Emoji', async () => {
  const els = {
    p: page('a'),
    h: { type: 'text', page: 'p', z: 'a', x: 10, y: 10, w: 80, pt: 12, text: 'Grüße αβγ жЯ ∑→ 日本 かな 한국 👍🏽 🦜 👩\u200d💻 ❤\ufe0f', color: '#1E2125', font: 'hand' },
    m: { type: 'text', page: 'p', z: 'b', x: 10, y: 60, w: 80, pt: 12, text: 'plain mono', color: '#1E2125', font: 'mono' },
  };
  const out = await PDFDocument.load(await buildPdf({ els, readAsset: noAssets }));
  const fonts = out.getPages()[0].node.Resources().lookup(out.context.obj('Font'));
  const dicts = [...new Set(fonts.keys().map(k => out.context.lookup(fonts.get(k))))]; // (one entry per drawn run, same font)
  const names = [...new Set(dicts.map(d => d.lookup(out.context.obj('BaseFont')).toString()))];
  assert.equal(names.length, 5, names.join());
  for (const n of [/Caveat/, /DejaVuSans/, /SplineSansMono/, /DroidSansFallback/, /NotoEmoji/]) assert.match(names.join(), n);
  // What each font says its glyphs are (ToUnicode): every character found a font. Skin tones, joiners and
  // variation selectors are left out rather than drawn as glyphs of their own.
  const unicode = dicts.map(d => zlib.inflateSync(out.context.lookup(d.get(out.context.obj('ToUnicode'))).getContents()).toString()).join('\n');
  for (const cp of ['00FC', '03B1', '0436', '2211', '2192', '65E5', '304B', 'D55C', 'D83DDC4D', 'D83EDD9C', 'D83DDC69', 'D83DDCBB', '2764']) assert.match(unicode, new RegExp(`<${cp}>`, 'i'), cp);
  for (const cp of ['D83CDFFD', '200D', 'FE0F']) assert.doesNotMatch(unicode, new RegExp(`<${cp}>`, 'i'), cp);
});

// pdf-lib's subsetter shifts every glyph after one with odd-length data: it comes out blank (tools/fonts/prepare.py).
test('every font\'s glyph data has even lengths, so subsetting keeps each glyph whole', async () => {
  for (const file of (await fs.readdir(new URL('../fonts/', import.meta.url))).filter(f => f.endsWith('.ttf'))) {
    const { offsets } = fontkit.create(await fs.readFile(new URL(`../fonts/${file}`, import.meta.url))).loca;
    assert.ok(offsets.every(o => o % 2 === 0), file);
  }
});

test('only the used glyphs of a fallback go into the PDF; what no font has becomes "?"', async () => {
  const els = { p: page('a'), t: { type: 'text', page: 'p', z: 'a', x: 10, y: 10, w: 80, pt: 12, text: '日本 \u{10FFFD}', color: '#1E2125', font: 'sans' } };
  const bytes = await buildPdf({ els, readAsset: noAssets });
  assert.ok(bytes.length < 60_000, `${bytes.length} bytes`); // the whole CJK font is 3.5 MB
  const out = await PDFDocument.load(bytes);
  const fonts = out.getPages()[0].node.Resources().lookup(out.context.obj('Font'));
  const unicode = fonts.keys().map(k => {
    const d = out.context.lookup(fonts.get(k));
    return d.lookup(out.context.obj('BaseFont')).toString() + zlib.inflateSync(out.context.lookup(d.get(out.context.obj('ToUnicode'))).getContents()).toString();
  }).find(u => /SchibstedGrotesk/.test(u));
  assert.match(unicode, /<003F>/i); // "?" in the main font
});

test('joiners and variation selectors alone pull in no fallback font', async () => {
  const els = { p: page('a'), t: { type: 'text', page: 'p', z: 'a', x: 10, y: 10, w: 80, pt: 12, text: 'a\u200bb\ufe0f', color: '#1E2125', font: 'sans' } };
  const out = await PDFDocument.load(await buildPdf({ els, readAsset: noAssets }));
  const fonts = out.getPages()[0].node.Resources().lookup(out.context.obj('Font'));
  const names = fonts.keys().map(k => out.context.lookup(fonts.get(k)).lookup(out.context.obj('BaseFont')).toString());
  assert.ok(names.every(n => /SchibstedGrotesk/.test(n)), names.join());
});

test('a word wider than its text box breaks into lines inside the box, as in the editor', async () => {
  const els = { p: page('a'), t: { type: 'text', page: 'p', z: 'a', x: 10, y: 10, w: 40, pt: 12, text: 'x'.repeat(60), color: '#1E2125', font: 'mono' } };
  const out = await PDFDocument.load(await buildPdf({ els, readAsset: noAssets }), { updateMetadata: false });
  const ops = out.getPages()[0].node.normalizedEntries().Contents.asArray().map(r => zlib.inflateSync(out.context.lookup(r).getContents()).toString()).join('\n');
  const at = [...ops.matchAll(/1 0 0 1 ([\d.]+) ([\d.]+) Tm/g)].map(m => [+m[1], +m[2]]);
  assert.ok(at.length >= 4, `lines: ${at.length}`);
  assert.ok(at.every(([x]) => Math.abs(x - at[0][0]) < 0.01), 'every line starts at the box\'s left edge');
  assert.equal(new Set(at.map(([, y]) => y)).size, at.length, 'one line each');
});

test('imported PDF pages and images are embedded; a broken asset leaves the page blank instead of failing', async () => {
  const src = await PDFDocument.create();
  src.addPage([300, 200]); src.addPage([200, 300]).drawText('page two');
  const srcBytes = await src.save();
  // a 1×1 PNG
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360f8cf000000030101005cc6e1c70000000049454e44ae426082', 'hex');
  const assets = { 'a.pdf': srcBytes, 'i.png': png, 'bad.pdf': Buffer.from('nope') };
  const els = {
    p1: page('a', { w: 105.83, h: 70.56, pdf: 'a.pdf', pdfPage: 1 }), p2: page('b', { pdf: 'bad.pdf', pdfPage: 0 }), p3: page('c', { pdf: 'a.pdf', pdfPage: 0 }), // empty page: no contents
    im: { type: 'image', page: 'p1', z: 'a', x: 5, y: 5, w: 20, h: 20, src: 'i.png' },
  };
  const out = await PDFDocument.load(await buildPdf({ els, readAsset: async n => assets[n] }));
  assert.equal(out.getPageCount(), 3);
  const xobjects = out.getPages()[0].node.Resources().lookup(out.context.obj('XObject'));
  assert.ok(xobjects && xobjects.keys().length >= 2, 'the source page and the image are embedded');
});

test('imported pages keep their rotation and show only their crop box, as in the editor', async () => {
  const src = await PDFDocument.create();
  src.addPage([300, 200]).setRotation(degrees(90));
  src.getPages()[0].drawText('x');
  src.addPage([400, 400]).setCropBox(50, 60, 200, 100);
  src.getPages()[1].drawText('y');
  const bytes = await src.save(), mm = 25.4 / 72;
  const els = { a: page('a', { w: 200 * mm, h: 300 * mm, pdf: 's.pdf', pdfPage: 0 }), b: page('b', { w: 200 * mm, h: 100 * mm, pdf: 's.pdf', pdfPage: 1 }) };
  const out = await PDFDocument.load(await buildPdf({ els, readAsset: async () => bytes }));
  const ops = i => out.getPages()[i].node.normalizedEntries().Contents.asArray().map(r => zlib.inflateSync(out.context.lookup(r).getContents()).toString()).join('\n');
  assert.match(ops(0), /1 0 0 1 0 300 cm\s+0(\.0+\d+)? -1 1 0(\.0+\d+)? 0 0 cm/, 'turned a quarter clockwise, from the top left corner');
  const xo = out.getPages()[1].node.Resources().lookup(out.context.obj('XObject'));
  const bbox = out.context.lookup(xo.get(xo.keys()[0])).dict.lookup(out.context.obj('BBox')).asArray().map(n => n.asNumber());
  assert.deepEqual(bbox, [50, 60, 250, 160], 'only the crop box');
});

test('a page turned in Papery turns its PDF page and its picture along (on top of the PDF\'s own /Rotate)', async () => {
  const src = await PDFDocument.create();
  src.addPage([300, 200]).setRotation(degrees(90)); // shown 200 × 300
  src.getPages()[0].drawText('x');
  const bytes = await src.save(), mm = 25.4 / 72;
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360f8cf000000030101005cc6e1c70000000049454e44ae426082', 'hex');
  const els = {
    a: page('a', { w: 300 * mm, h: 200 * mm, pdf: 's.pdf', pdfPage: 0, rot: 90 }), // 90 + 90: upside down, 300 × 200
    b: page('b', { w: 200 * mm, h: 100 * mm, img: 'i.png', rot: 270 }),
  };
  const out = await PDFDocument.load(await buildPdf({ els, readAsset: async n => (n.endsWith('.png') ? png : bytes) }));
  const ops = i => out.getPages()[i].node.normalizedEntries().Contents.asArray().map(r => zlib.inflateSync(out.context.lookup(r).getContents()).toString()).join('\n');
  // the first two matrices: where the drawing starts, and its turn (rounded: pdf-lib writes cos 90° as 6e-17)
  const cms = i => [...ops(i).matchAll(/((?:-?[\d.e-]+ ){6})cm/g)].slice(0, 2).map(m => m[1].trim().split(' ').map(v => Math.round(+v * 1000) / 1000 + 0));
  assert.deepEqual(cms(0), [[1, 0, 0, 1, 300, 200], [-1, 0, 0, -1, 0, 0]], 'half a turn, from the top right corner');
  assert.deepEqual(cms(1), [[1, 0, 0, 1, 200, 0], [0, 1, -1, 0, 0, 0]], 'three quarters: from the bottom right corner');
});

test('a cropped image shows only its part, clipped to its frame; a picture page fills the page', async () => {
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360f8cf000000030101005cc6e1c70000000049454e44ae426082', 'hex');
  const els = {
    p1: page('a', { w: 100, h: 200 }), p2: page('b', { w: 100, h: 200, img: 'scan.png' }),
    // shows the right half of the picture in a 20 × 10 mm frame at (10, 30): the whole picture is 40 mm wide
    im: { type: 'image', page: 'p1', z: 'a', x: 10, y: 30, w: 20, h: 10, src: 'i.png', crop: [0.5, 0, 1, 1] },
    odd: { type: 'image', page: 'p1', z: 'b', x: 0, y: 0, w: 5, h: 5, src: 'i.png', crop: ['x', 2, null] }, // shown whole
  };
  const out = await PDFDocument.load(await buildPdf({ els, readAsset: async n => (n.endsWith('.png') ? png : null) }));
  const ops = i => out.getPages()[i].node.normalizedEntries().Contents.asArray().map(s => zlib.inflateSync(out.context.lookup(s).getContents()).toString()).join('\n');
  const n = v => (v * 72 / 25.4).toFixed(2);
  const a = ops(0).replace(/(\d+\.\d+)/g, m => (+m).toFixed(2));
  assert.match(a, new RegExp(`${n(10)} ${n(200 - 40)} ${n(20)} ${n(10)} re\\s+W\\s+n`), 'clipped to the frame');
  assert.match(a, new RegExp(`1 0 0 1 ${n(-10)} ${n(160)} cm\\s+1 0 0 1 0 0 cm\\s+${n(40)} 0 0 ${n(10)} 0 0 cm`), 'whole picture (40 mm), shifted left by its hidden half');
  assert.match(a, new RegExp(`${n(5)} 0 0 ${n(5)} 0 0 cm`), 'a broken crop shows the whole picture');
  assert.match(ops(1).replace(/(\d+\.\d+)/g, m => (+m).toFixed(2)), new RegExp(`${n(100)} 0 0 ${n(200)} 0 0 cm`), 'the picture page fills the page');
});

test('file names are safe everywhere; layout follows folders, skips trash, numbers duplicates', () => {
  assert.equal(fileName('a/b:c*?"<>|d'), 'a-b-c------d');
  assert.equal(fileName('  ..hidden.  '), 'hidden');
  assert.equal(fileName('CON'), 'CON_');
  assert.equal(fileName(''), 'Untitled');
  assert.equal([...fileName('x'.repeat(300))].length, 100);
  const els = {
    f: { type: 'folder', name: 'Semester 3', parent: '' }, g: { type: 'folder', name: 'Math', parent: 'f' },
    a: { type: 'notebook', name: 'Analysis', parent: 'g', created: 1 }, b: { type: 'notebook', name: 'analysis', parent: 'g', created: 2 },
    c: { type: 'notebook', name: 'Old', parent: '', trashed: 5, created: 3 }, d: { type: 'notebook', name: 'Lost', parent: 'gone', created: 4 },
    h: { type: 'folder', name: 'Lost.pdf', parent: '' }, e: { type: 'notebook', name: 'Inside', parent: 'h', created: 5 },
  };
  assert.deepEqual(layout(els), { a: 'Semester 3/Math/Analysis.pdf', b: 'Semester 3/Math/analysis (2).pdf', d: 'Lost.pdf', e: 'Lost.pdf_/Inside.pdf' });
});

test('the PDF folder follows the library: build, rename, move, trash', async () => {
  const dir = await tmp(), store = new Store(dir), tree = new PdfTree(store, dir, 50);
  let n = 0;
  const t = () => `${(++n).toString(36).padStart(9, '0')}.0000.c`;
  const lib = async set => store.push('anna', 'library', Object.entries(set).map(([el, f]) => ({ c: 'c', n, t: t(), el, set: f })).map((o, i) => ({ ...o, n: n - Object.keys(set).length + i + 1 })));
  await lib({ f: { type: 'folder', name: 'Uni', parent: '' }, nb: { type: 'notebook', name: 'Physics', parent: 'f', size: [148, 210], created: 1 } });
  await store.push('anna', 'nb', [{ c: 'd', n: 1, t: t(), el: 'p0', set: page('i') }, { c: 'd', n: 2, t: t(), el: 's', set: stroke('p0', 'a') }]);
  const root = path.join(dir, 'users/anna/PDF');
  await tree.relayout('anna');
  assert.deepEqual(await sizes(await fs.readFile(path.join(root, 'Uni/Physics.pdf'))), [[420, 595]]);
  await lib({ nb: { name: 'Physik', parent: '' } });
  await fs.writeFile(path.join(root, 'Uni/Old.pdf.xyz.moving'), 'left by a crash mid-move');
  await tree.relayout('anna');
  assert.ok(await fs.stat(path.join(root, 'Physik.pdf')));
  assert.deepEqual(await fs.readdir(root), ['Physik.pdf']); // the emptied folder went too, and the crash's leftover
  // a change to the notebook rebuilds its PDF after the delay
  const before = (await fs.stat(path.join(root, 'Physik.pdf'))).mtimeMs;
  await new Promise(r => setTimeout(r, 20));
  tree.changed('anna', 'nb');
  await new Promise(r => setTimeout(r, 300));
  await tree.running.get('anna');
  assert.ok((await fs.stat(path.join(root, 'Physik.pdf'))).mtimeMs > before);
  // a change that never got its PDF (server stopped first) is caught up on the next start
  await store.push('anna', 'nb', [{ c: 'd', n: 3, t: t(), el: 's2', set: stroke('p0', 'b') }]);
  const stale = (await fs.stat(path.join(root, 'Physik.pdf'))).mtimeMs;
  await new Promise(r => setTimeout(r, 20));
  await tree.catchUp('anna');
  assert.ok((await fs.stat(path.join(root, 'Physik.pdf'))).mtimeMs > stale);
  await lib({ nb: { trashed: Date.now() } });
  await tree.relayout('anna');
  assert.deepEqual(await fs.readdir(root), []);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(dir, 'users/anna/pdf-index.json'), 'utf8')), {});
  assert.deepEqual(elements((await store.load('anna', 'library')).state).nb.trashed > 0, true);
  tree.close(); store.close();
});

test('a PDF that couldn\'t be built isn\'t tried again until the notebook changes, also after a restart', async () => {
  const dir = await tmp(), store = new Store(dir);
  await store.push('anna', 'library', [{ c: 'c', n: 1, t: '000000001.0000.c', el: 'nb', set: { type: 'notebook', name: 'Huge', parent: '', created: 1 } }]);
  await store.push('anna', 'nb', [{ c: 'd', n: 1, t: '000000002.0000.c', el: 'p0', set: page('i') }]);
  const file = path.join(dir, 'users/anna/PDF/Huge.pdf'), { timeMs } = LIMITS;
  LIMITS.timeMs = 1; // every build fails as too slow
  await assert.rejects(new PdfTree(store, dir, 50).build('anna', 'nb'), e => e.status === 422);
  LIMITS.timeMs = timeMs;
  await new PdfTree(store, dir, 50).relayout('anna'); // a restart: not tried again
  await assert.rejects(fs.stat(file));
  await store.push('anna', 'nb', [{ c: 'd', n: 2, t: '000000003.0000.c', el: 'p1', set: page('r') }]);
  await new PdfTree(store, dir, 50).build('anna', 'nb'); // changed: tried, and it works now
  assert.ok(await fs.stat(file));
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(dir, 'users/anna/pdf-failed.json'), 'utf8')), {});
  store.close();
});

test('odd stored values are clamped instead of stalling or breaking the PDF', async () => {
  const els = {
    p: page('i', { w: 1e7, h: 'x', paper: 'dotted' }),
    t: { type: 'text', page: 'p', z: 'a', x: 'NaN', y: null, w: -5, pt: 0, text: 'still here', color: '#000', font: 'sans' },
    s: { ...stroke('p', 'b'), w: 1e9 },
    q: { type: 'page', pos: 'r', w: 100, h: 100, pdf: 'missing.pdf', pdfPage: 3 },
  };
  const t0 = Date.now();
  assert.deepEqual(await sizes(await buildPdf({ els, readAsset: noAssets })), [[5669, 842], [283, 283]]);
  assert.ok(Date.now() - t0 < 5000);
});

test('links become PDF links: to a page of the PDF, or to the web', async () => {
  const els = {
    a: page('i'), b: page('r'),
    l1: { type: 'link', page: 'a', x: 10, y: 10, w: 40, h: 10, to: 'page:b' },
    l2: { type: 'link', page: 'a', x: 10, y: 30, w: 40, h: 10, to: 'web:https://example.org/x' },
    l3: { type: 'link', page: 'a', x: 10, y: 50, w: 40, h: 10, to: 'web:javascript:alert(1)' },
    l4: { type: 'link', page: 'a', x: 10, y: 70, w: 40, h: 10, to: 'doc:other' },
  };
  const out = await PDFDocument.load(await buildPdf({ els, readAsset: noAssets }));
  const annots = out.getPages()[0].node.Annots().asArray().map(r => out.context.lookup(r));
  assert.equal(annots.length, 2);
  const text = annots.map(a => a.toString()).join('\n');
  assert.match(text, /\/Dest/);
  assert.match(text, /example\.org/);
  assert.doesNotMatch(text, /javascript/);
});
