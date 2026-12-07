import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, applyOp, elements, makeClock } from '../shared/doc.js';
import { pagesOf, newPage, newPages, slot, firstPage, byPage, transform, copies, History, FIRST_PAGE, cropOf, wrapText, turnPage, turnOf } from '../assets/notebook.js';
import { encode, decode } from '../assets/ink.js';

// The parts of sync.js's Doc that History uses, on a real state.
function fakeDoc() {
  const state = emptyState(), clock = makeClock('t');
  let n = 0;
  return {
    state,
    get els() { return elements(state); },
    fields: id => (Object.hasOwn(state.els, id) ? state.els[id].f : null),
    async change(list) { for (const [el, set] of list) applyOp(state, { c: 't', n: ++n, t: clock.next(), el, set }); },
  };
}

test('pages sort by position; inserting never touches the others', () => {
  const p0 = firstPage({ size: [210, 297], paper: 'squared', color: 'cream' });
  assert.equal(p0[0], FIRST_PAGE);
  assert.deepEqual({ ...p0[1], pos: 'x' }, { type: 'page', pos: 'x', paper: 'squared', color: 'cream', w: 210, h: 297 });
  let els = { [p0[0]]: p0[1] };
  const add = at => { const [id, f] = newPage(pagesOf(els), at, { paper: 'lined', color: 'white', w: 1, h: 1 }); els = { ...els, [id]: f }; return id; };
  const end = add(1), front = add(0), mid = add(2);
  assert.deepEqual(pagesOf(els).map(p => p.id), [front, FIRST_PAGE, mid, end]);
});

test('items are grouped per page, bottom to top', () => {
  const els = { a: { type: 'stroke', page: 'p', z: 'b' }, b: { type: 'text', page: 'p', z: 'a' }, c: { type: 'image', page: 'q', z: 'a' }, p: { type: 'page' } };
  const m = byPage(els);
  assert.deepEqual(m.get('p').map(e => e.id), ['b', 'a']);
  assert.deepEqual([...m.keys()].sort(), ['p', 'q']);
});

test('transform and copies: strokes, images and text move and scale together', () => {
  const stroke = { type: 'stroke', page: 'p', z: 'a', w: 1, pts: encode([{ x: 10, y: 10, p: 0.5 }]) };
  const img = { type: 'image', page: 'p', z: 'b', x: 10, y: 20, w: 30, h: 40 };
  const text = { type: 'text', page: 'p', z: 'c', x: 10, y: 10, w: 50, pt: 12 };
  const t = { s: 2, ox: 10, oy: 10, dx: 1 };
  assert.deepEqual(decode(transform(stroke, t).pts), [{ x: 11, y: 10, p: 0.5 }]);
  assert.equal(transform(stroke, t).w, 2);
  assert.deepEqual(transform(img, t), { x: 11, y: 30, w: 60, h: 80 });
  assert.deepEqual(transform(text, t), { x: 11, y: 10, w: 100, pt: 24 });
  let z = 0;
  const out = copies([{ id: 'i', ...img }, { id: 's', ...stroke }], 'q', { dx: 5 }, () => `z${++z}`);
  assert.deepEqual(out.map(([, f]) => [f.type, f.page, f.z]), [['stroke', 'q', 'z1'], ['image', 'q', 'z2']]);
  assert.ok(out.every(([id]) => id !== 'i' && id !== 's'));
});

test('history: undo and redo creations, edits and deletions', async () => {
  const doc = fakeDoc(), h = new History(doc);
  await h.do([['s1', { type: 'stroke', color: 'red' }]]);
  await h.do([['s1', { color: 'blue', w: 2 }]]);
  await h.do([['s1', { del: true }]]);
  assert.equal(doc.els.s1, undefined);
  await h.undo();
  assert.equal(doc.els.s1.color, 'blue');
  await h.undo();
  assert.equal(doc.els.s1.color, 'red');
  assert.equal(doc.els.s1.w, null); // wasn't set before
  await h.undo();
  assert.equal(doc.els.s1, undefined);
  assert.equal(h.canUndo, false);
  await h.redo();
  assert.equal(doc.els.s1.color, 'red');
  await h.redo();
  await h.redo();
  assert.equal(doc.els.s1, undefined);
  // a new action clears what could be redone
  await h.undo();
  await h.do([['s2', { type: 'stroke' }]]);
  assert.equal(h.canRedo, false);
});

test('history: one action with many elements is one step', async () => {
  const doc = fakeDoc(), h = new History(doc);
  await h.do([['a', { type: 'stroke' }], ['b', { type: 'stroke' }]]);
  await h.do([['a', { del: true }], ['b', { del: true }], ['c', { type: 'stroke' }]]); // an eraser cut
  assert.deepEqual(Object.keys(doc.els), ['c']);
  await h.undo();
  assert.deepEqual(Object.keys(doc.els).sort(), ['a', 'b']);
});

test('many pages inserted at once keep their order between the neighbours', () => {
  let els = {};
  const put = list => { for (const [id, f] of list) els = { ...els, [id]: f }; };
  put([newPage([], 0, { w: 1, h: 1 }, 'first'), newPage([{ pos: 'i' }], 1, { w: 1, h: 1 }, 'last')]);
  const pdf = newPages(pagesOf(els), 1, Array.from({ length: 40 }, (_, i) => ({ pdfPage: i })));
  put(pdf);
  const order = pagesOf(els).map(p => p.pdfPage ?? p.id);
  assert.deepEqual(order, ['first', ...Array.from({ length: 40 }, (_, i) => i), 'last']);
});

test('page sizes are always sane numbers, whatever was stored', () => {
  const els = { a: { type: 'page', pos: 'a', w: '"><img>', h: 1e9 }, b: { type: 'page', pos: 'b', w: 148, h: 210 } };
  assert.deepEqual(pagesOf(els).map(p => [p.w, p.h]), [[210, 2000], [148, 210]]);
});

test('an image crop is always a sane part of the picture', () => {
  assert.deepEqual(cropOf({}), [0, 0, 1, 1]);
  assert.deepEqual(cropOf({ crop: [0.25, 0.1, 0.75, 0.9] }), [0.25, 0.1, 0.75, 0.9]);
  assert.deepEqual(cropOf({ crop: [-1, 0, 2, 1] }), [0, 0, 1, 1]); // clamped
  assert.deepEqual(cropOf({ crop: [0.5, 0, 0.5, 1] }), [0, 0, 1, 1]); // nothing left: the whole picture
  assert.deepEqual(cropOf({ crop: 'x' }), [0, 0, 1, 1]);
  assert.deepEqual(cropOf({ crop: [0, 0, null, 1] }), [0, 0, 1, 1]);
  // moved and scaled copies keep the crop
  const [[, copy]] = copies([{ id: 'i1', type: 'image', page: 'p0', z: 'a', x: 0, y: 0, w: 10, h: 10, crop: [0, 0, 0.5, 0.5] }], 'p1', { s: 2 }, () => 'z');
  assert.deepEqual([copy.crop, copy.w, copy.page], [[0, 0, 0.5, 0.5], 20, 'p1']);
});

test('text wraps like the editor\'s box: at spaces, and words wider than the box between letters', () => {
  const len = s => [...s].length; // one unit per letter
  assert.deepEqual(wrapText('hello world foo', 11, len), ['hello world', 'foo']);
  assert.deepEqual(wrapText('a'.repeat(25), 10, len), ['a'.repeat(10), 'a'.repeat(10), 'a'.repeat(5)]);
  assert.deepEqual(wrapText(`hi ${'a'.repeat(23)} bb`, 10, len), ['hi', 'a'.repeat(10), 'a'.repeat(10), 'aaa bb']);
  assert.deepEqual(wrapText('a\n\nb', 10, len), ['a', '', 'b']);
  assert.deepEqual(wrapText('😀😀😀', 2, len), ['😀😀', '😀'], 'never splits a letter in two');
  assert.deepEqual(wrapText('x', 0, len), ['x'], 'at least one letter per line');
  assert.deepEqual(wrapText('', 10, len), ['']);
  assert.deepEqual(wrapText('ab\r\ncd\ref\tg', 10, len), ['ab', 'cd', 'ef    g'], 'Windows breaks and tabs from pasted text');
});

test('turning a page: sides swap, ink, pictures and links turn along, text stays upright; four turns are no turn', () => {
  const page = { id: 'p', type: 'page', w: 210, h: 297, rot: 270 };
  const items = [
    { id: 's', type: 'stroke', pts: encode([{ x: 10, y: 20, p: 0.5 }, { x: 200, y: 290, p: 0.7 }]) },
    { id: 'i', type: 'image', x: 10, y: 20, w: 50, h: 30, crop: [0.1, 0.2, 0.9, 1] },
    { id: 'l', type: 'link', x: 0, y: 0, w: 20, h: 10 },
    { id: 't', type: 'text', x: 20, y: 100, w: 200, pt: 12, text: 'hi' },
  ];
  const asked = [];
  const ops = Object.fromEntries(turnPage(page, items, f => (asked.push(f.id), 10)));
  assert.deepEqual(asked, ['t'], 'the text\'s height is asked for by its id (the editor measures its box)');
  assert.deepEqual(ops.p, { w: 297, h: 210, rot: 0 }, '270 + 90 is 0');
  assert.deepEqual(decode(ops.s.pts).map(({ x, y }) => [x, y]), [[277, 10], [7, 200]], 'top left goes to the top right');
  assert.deepEqual(ops.i, { x: 247, y: 10, w: 30, h: 50, crop: [0, 0.1, 0.8, 0.9] });
  assert.deepEqual(ops.l, { x: 287, y: 0, w: 10, h: 20 });
  assert.equal(ops.t.w, undefined, 'fits the wider page: same width, same line breaks');
  assert.deepEqual([ops.t.x, ops.t.y], [297 - 105 - 100, 120 - 5], 'its middle is where the old middle turned to');
  // four turns: back where it started
  let p = { ...page, rot: 0 }, list = items.map(f => ({ ...f }));
  for (let k = 0; k < 4; k++) {
    const o = Object.fromEntries(turnPage(p, list, () => 10));
    p = { ...p, ...o.p };
    list = list.map(f => ({ ...f, ...o[f.id] }));
  }
  assert.deepEqual([p.w, p.h, p.rot], [210, 297, 0]);
  assert.deepEqual(list[0].pts, items[0].pts);
  for (const k of ['x', 'y', 'w', 'h']) assert.ok(Math.abs(list[1][k] - items[1][k]) < 1e-9, k);
  assert.deepEqual(list[1].crop.map(v => +v.toFixed(9)), items[1].crop);
});

test('a stored page turn is always 0, 90, 180 or 270', () => {
  assert.deepEqual([{}, { rot: 90 }, { rot: 450 }, { rot: -90 }, { rot: 'x' }, { rot: 95 }].map(turnOf), [0, 90, 90, 270, 0, 90]);
});

test('two devices that added a page at the same spot don\'t block adding or moving pages there', () => {
  // Both inserted between 'i' and the end, so both got the same position.
  const els = { a: { type: 'page', pos: 'i' }, x: { type: 'page', pos: 'r' }, y: { type: 'page', pos: 'r' }, z: { type: 'page', pos: 'w' } };
  const pages = pagesOf(els);
  assert.deepEqual(pages.map(p => p.id), ['a', 'x', 'y', 'z']);
  assert.deepEqual(slot(pages, 2), ['r', 'w'], 'between the twins there is no room: after both');
  const [, f] = newPage(pages, 2, {});
  assert.ok(f.pos > 'r' && f.pos < 'w');
  for (const p of newPages(pages, 2, [{}, {}])) assert.ok(p[1].pos > 'r' && p[1].pos < 'w');
  assert.deepEqual(slot(pages, 4), ['w', '']);
  assert.deepEqual(slot(pages, 0), ['', 'i']);
});
