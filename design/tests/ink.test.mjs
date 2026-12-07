// Run: node --test design/tests
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.window = globalThis;
new Function(readFileSync(new URL('../assets/ink.js', import.meta.url), 'utf8'))();
const { lineish, line } = window.Ink;

const pts = (f, n = 40) => Array.from({ length: n }, (_, i) => ({ ...f(i / (n - 1)), p: 0.5 }));
const MIN = 30;

test('a wobbly but straight-ish stroke counts as a line', () => {
  assert.ok(lineish(pts(t => ({ x: t * 300, y: Math.sin(t * 20) * 6 })), MIN));
});
test('diagonal and vertical lines count too', () => {
  assert.ok(lineish(pts(t => ({ x: t * 200, y: t * 200 })), MIN));
  assert.ok(lineish(pts(t => ({ x: 4, y: -t * 120 })), MIN));
});
test('short strokes (letters, dots) never snap', () => {
  assert.equal(lineish(pts(t => ({ x: t * 20, y: 0 })), MIN), false);
  assert.equal(lineish([{ x: 0, y: 0, p: 0.5 }], MIN), false);
});
test('curves and arcs do not snap', () => {
  assert.equal(lineish(pts(t => ({ x: Math.cos(Math.PI * t) * 100, y: Math.sin(Math.PI * t) * 100 })), MIN), false);
  assert.equal(lineish(pts(t => ({ x: t * 300, y: Math.sin(t * Math.PI) * 60 })), MIN), false);
});
test('strokes that double back (zigzag, scribble along a line) do not snap', () => {
  assert.equal(lineish(pts(t => ({ x: t < 0.5 ? t * 600 : 300 - (t - 0.5) * 200, y: 0 })), MIN), false);
  assert.equal(lineish(pts(t => ({ x: t * 200 + Math.sin(t * 60) * 40, y: 0 }), 200), MIN), false);
});
test('a closed loop does not snap', () => {
  assert.equal(lineish(pts(t => ({ x: Math.cos(2 * Math.PI * t) * 80, y: Math.sin(2 * Math.PI * t) * 80 })), MIN), false);
});

test('line() spans exactly a to b with even spacing and one pressure', () => {
  const l = line({ x: 0, y: 0 }, { x: 30, y: 40 }, 0.7, 2);
  assert.deepEqual([l[0].x, l[0].y], [0, 0]);
  assert.deepEqual([l.at(-1).x, l.at(-1).y], [30, 40]);
  const gaps = l.slice(1).map((p, i) => Math.hypot(p.x - l[i].x, p.y - l[i].y));
  assert.ok(gaps.every(g => g <= 2 + 1e-9 && Math.abs(g - gaps[0]) < 1e-9));
  assert.ok(l.every(p => p.p === 0.7));
});
test('line() of zero length still yields a drawable two-point stroke', () => {
  assert.equal(line({ x: 5, y: 5 }, { x: 5, y: 5 }, 0.5, 1).length, 2);
});
