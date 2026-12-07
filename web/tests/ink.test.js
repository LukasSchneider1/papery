import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inkOn, encode, decode, transformFlat, cut, touches, lassoed, recognize, outline, shapePoints, densify, bbox } from '../assets/ink.js';

const line = (x0, y0, x1, y1, n = 20) => Array.from({ length: n + 1 }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / n, y: y0 + ((y1 - y0) * i) / n, p: 0.5 }));

test('points survive the storage format to 1/100 mm', () => {
  const pts = [{ x: 12.345, y: 0.004, p: 0.731 }, { x: 200, y: 287.5, p: 1 }];
  assert.deepEqual(decode(encode(pts)), [{ x: 12.35, y: 0, p: 0.73 }, { x: 200, y: 287.5, p: 1 }]);
});

test('transformFlat moves and scales around a point, pressure untouched', () => {
  const flat = encode([{ x: 10, y: 10, p: 0.5 }, { x: 20, y: 30, p: 0.9 }]);
  assert.deepEqual(decode(transformFlat(flat, { dx: 5, dy: -2 })), [{ x: 15, y: 8, p: 0.5 }, { x: 25, y: 28, p: 0.9 }]);
  assert.deepEqual(decode(transformFlat(flat, { s: 2, ox: 10, oy: 10 })), [{ x: 10, y: 10, p: 0.5 }, { x: 30, y: 50, p: 0.9 }]);
});

test('area eraser cuts a stroke in two and keeps both ends', () => {
  const pts = line(0, 10, 100, 10, 4); // points 25 mm apart: the cut must land between them
  const pieces = cut(pts, 0.5, { x: 50, y: 0 }, { x: 50, y: 20 }, 2);
  assert.equal(pieces.length, 2);
  assert.ok(pieces[0].at(-1).x < 48 && pieces[0].at(-1).x > 45);
  assert.ok(pieces[1][0].x > 52 && pieces[1][0].x < 55);
  assert.equal(pieces[0][0].x, 0);
  assert.equal(pieces[1].at(-1).x, 100);
});

test('area eraser: missing returns null, covering returns no pieces', () => {
  const pts = line(0, 10, 10, 10);
  assert.equal(cut(pts, 0.5, { x: 0, y: 30 }, { x: 10, y: 30 }, 2), null);
  assert.deepEqual(cut(pts, 0.5, { x: -1, y: 10 }, { x: 11, y: 10 }, 3), []);
});

test('stroke eraser counts the stroke width and catches a fast swipe across', () => {
  const pts = line(0, 10, 100, 10);
  assert.equal(touches(pts, 4, { x: 50, y: 14 }, { x: 50, y: 14 }, 2.1), true); // 2.1 + 2 reaches y=10
  assert.equal(touches(pts, 0.5, { x: 50, y: 14 }, { x: 50, y: 14 }, 2), false);
  assert.equal(touches(pts, 0.5, { x: 50, y: 0 }, { x: 52, y: 30 }, 0.1), true); // swiped right through between samples
  assert.equal(touches([{ x: 5, y: 5, p: 0.5 }], 1, { x: 5, y: 7 }, { x: 5, y: 7 }, 1.6), true); // a dot
});

test('lasso takes strokes mostly inside', () => {
  const loop = [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 50 }, { x: 0, y: 50 }];
  assert.equal(lassoed(loop, line(10, 10, 40, 40)), true);
  assert.equal(lassoed(loop, line(40, 25, 100, 25)), false); // mostly outside
});

test('hold to shape: a rough box becomes a rectangle, a rough circle a circle, a scribble nothing', () => {
  const box = [...line(0, 0, 40, 1), ...line(40, 1, 41, 30), ...line(41, 30, 1, 31), ...line(1, 31, 0, 0)];
  assert.equal(recognize(box, 6).kind, 'rect');
  const circle = Array.from({ length: 60 }, (_, i) => ({ x: 50 + 20 * Math.cos(i / 9.4), y: 50 + 21 * Math.sin(i / 9.4), p: 0.5 }));
  assert.equal(recognize(circle, 6).kind, 'circle');
  assert.equal(recognize(line(0, 0, 50, 2), 6).kind, 'line');
  const zigzag = Array.from({ length: 40 }, (_, i) => ({ x: i * 2, y: (i % 2) * 15, p: 0.5 }));
  assert.equal(recognize(zigzag, 6), null);
});

test('outlines and shape tool points are evenly spaced', () => {
  const rect = outline({ kind: 'rect', c: { x: 50, y: 50 }, rx: 20, ry: 10, ang: 0 }, 0.5, 1);
  const b = bbox(rect);
  assert.deepEqual([Math.round(b.x), Math.round(b.y), Math.round(b.w), Math.round(b.h)], [30, 40, 40, 20]);
  const arrow = shapePoints('arrow', { x: 0, y: 0 }, { x: 50, y: 0 }, 0.5);
  assert.deepEqual(arrow.at(-2), { x: 50, y: 0, p: 0.5 }); // barbs go out from the tip
  assert.ok(densify(line(0, 0, 10, 0, 1), 1).length >= 11);
});

test('graphite ink turns light on dark paper; other colours stay', () => {
  assert.equal(inkOn('#1E2125', true), '#ECEDEA');
  assert.equal(inkOn('#1E2125', false), '#1E2125');
  assert.equal(inkOn('#E0402F', true), '#E0402F');
  // any ink too dark for dark paper turns light, keeping its hue; colours you can see stay
  for (const c of ['#2448D6', '#E0402F', '#18885A', '#7B3FC0', '#E58A00', '#0E7C86']) assert.equal(inkOn(c, true), c); // the palette (tools.js)
  assert.equal(inkOn('#000000', true), '#FFFFFF');
  assert.equal(inkOn('rgb(0, 0, 0)', true), '#FFFFFF');
  const navy = inkOn('#141E50', true), [r, g, b] = [1, 3, 5].map(i => parseInt(navy.slice(i, i + 2), 16));
  assert.ok(b > r && b > g && Math.min(r, g, b) > 120, navy);
  assert.match(inkOn('hsl(0 75% 10%)', true), /^#[0-9A-F]{6}$/);
  assert.equal(inkOn('hsl(0 75% 45%)', true), 'hsl(0 75% 45%)');
  assert.equal(inkOn('#000000', false), '#000000');
  assert.equal(inkOn('nonsense', true), 'nonsense');
});
