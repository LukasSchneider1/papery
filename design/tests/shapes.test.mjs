// Run: node --test design/tests
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.window = globalThis;
new Function(readFileSync(new URL('../assets/ink.js', import.meta.url), 'utf8'))();
const { recognize, adjust, outline, inside, closed } = window.Ink;

// Deterministic hand wobble so failures reproduce.
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
const wobble = (pts, amt) => pts.map(p => ({ x: p.x + rnd() * amt, y: p.y + rnd() * amt, p: 0.5 }));
const along = (corners, n = 30, overshoot = 0) => {
  const out = [];
  corners.forEach((a, i) => { const b = corners[(i + 1) % corners.length]; for (let k = 0; k < n; k++) out.push({ x: a.x + (b.x - a.x) * k / n, y: a.y + (b.y - a.y) * k / n }); });
  out.push({ ...corners[0] });
  for (let k = 1; k <= overshoot; k++) out.push({ x: corners[0].x + (corners[1].x - corners[0].x) * k / n, y: corners[0].y + (corners[1].y - corners[0].y) * k / n });
  return out;
};
const ring = (cx, cy, rx, ry, { from = 0, turns = 1, ang = 0, n = 120 } = {}) => Array.from({ length: n + 1 }, (_, i) => {
  const t = from + (turns * 2 * Math.PI * i) / n, x = rx * Math.cos(t), y = ry * Math.sin(t);
  return { x: cx + x * Math.cos(ang) - y * Math.sin(ang), y: cy + x * Math.sin(ang) + y * Math.cos(ang) };
});
const MIN = 30;
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

test('a wobbly circle becomes a circle with the right centre and radius', () => {
  const s = recognize(wobble(ring(200, 150, 80, 80, { from: 1 }), 4), MIN);
  assert.equal(s.kind, 'circle');
  near(s.c.x, 200, 6, 'cx'); near(s.c.y, 150, 6, 'cy'); near(s.r, 80, 6, 'r');
});
test('a circle that overshoots its start is still a circle', () => {
  assert.equal(recognize(wobble(ring(0, 0, 60, 60, { turns: 1.15 }), 3), MIN).kind, 'circle');
});
test('a wide oval becomes an ellipse, also when tilted', () => {
  const s = recognize(wobble(ring(0, 0, 120, 50), 3), MIN);
  assert.equal(s.kind, 'ellipse'); near(Math.max(s.rx, s.ry), 120, 8, 'major'); near(Math.min(s.rx, s.ry), 50, 6, 'minor');
  const t = recognize(wobble(ring(0, 0, 120, 50, { ang: 0.6 }), 3), MIN);
  assert.equal(t.kind, 'ellipse'); assert.ok(Math.abs(t.ang) > 0.3, 'keeps a clear tilt');
});
test('a wobbly box becomes a level rectangle', () => {
  const s = recognize(wobble(along([{ x: 0, y: 0 }, { x: 200, y: 4 }, { x: 198, y: 110 }, { x: -3, y: 106 }]), 3), MIN);
  assert.equal(s.kind, 'rect'); assert.equal(s.ang, 0);
  near(s.rx * 2, 200, 10, 'w'); near(s.ry * 2, 108, 10, 'h');
});
test('a square is a rectangle, not a circle', () => {
  assert.equal(recognize(wobble(along([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }], 30, 4), 2), MIN).kind, 'rect');
});
test('a clearly rotated box keeps its rotation', () => {
  const a = 0.5, c = Math.cos(a), s = Math.sin(a), P = (x, y) => ({ x: x * c - y * s, y: x * s + y * c });
  const r = recognize(wobble(along([P(0, 0), P(160, 0), P(160, 90), P(0, 90)]), 2), MIN);
  assert.equal(r.kind, 'rect'); near(Math.abs(r.ang), 0.5, 0.08, 'angle');
});
test('triangles are recognised, pointy or flat', () => {
  assert.equal(recognize(wobble(along([{ x: 0, y: 150 }, { x: 90, y: 0 }, { x: 180, y: 150 }]), 3), MIN).kind, 'triangle');
  assert.equal(recognize(wobble(along([{ x: 0, y: 0 }, { x: 220, y: 30 }, { x: 40, y: 120 }]), 3), MIN).kind, 'triangle');
});

test('strokes that are not shapes stay freehand', () => {
  assert.equal(recognize(ring(0, 0, 80, 80, { turns: 0.6 }), MIN), null, 'open arc');
  assert.equal(recognize(Array.from({ length: 200 }, (_, i) => { const t = (i / 199) * 2 * Math.PI; return { x: 80 * Math.sin(t), y: 80 * Math.sin(t) * Math.cos(t) }; }), MIN), null, 'figure eight');
  assert.equal(recognize(Array.from({ length: 300 }, (_, i) => { const t = (i / 299) * 6 * Math.PI; return { x: t * 8 * Math.cos(t), y: t * 8 * Math.sin(t) }; }), MIN), null, 'spiral');
  assert.equal(recognize(wobble(ring(0, 0, 8, 8), 0.5), MIN), null, 'small o in handwriting');
  assert.equal(recognize(Array.from({ length: 200 }, (_, i) => ({ x: (i % 20) * 6 + (i / 10), y: ((i * 37) % 23) * 5 })), MIN), null, 'scribble');
  assert.equal(recognize(along([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }]).slice(0, 95), MIN), null, 'box left open');
});
test('an open straight stroke is still a line', () => {
  const s = recognize(wobble(Array.from({ length: 40 }, (_, i) => ({ x: i * 5, y: 0 })), 2), MIN);
  assert.equal(s.kind, 'line');
});

test('while held: circle radius follows the tip', () => {
  const s = { kind: 'circle', c: { x: 0, y: 0 }, r: 50 };
  assert.equal(adjust(s, { x: 50, y: 0 }, { x: 0, y: 120 }).r, 120);
});
test('while held: the rectangle corner under the tip moves, the opposite one stays', () => {
  const s = { kind: 'rect', c: { x: 50, y: 25 }, rx: 50, ry: 25, ang: 0 }; // box 0,0 → 100,50
  const r = adjust(s, { x: 2, y: 1 }, { x: -20, y: -30 }); // grabbed near the top-left corner
  near(r.c.x - r.rx, -20, 1e-9, 'left'); near(r.c.y - r.ry, -30, 1e-9, 'top');
  near(r.c.x + r.rx, 100, 1e-9, 'right stays'); near(r.c.y + r.ry, 50, 1e-9, 'bottom stays');
});
test('while held: ellipse and triangle scale around their centre', () => {
  const e = adjust({ kind: 'ellipse', c: { x: 0, y: 0 }, rx: 100, ry: 40, ang: 0 }, { x: 100, y: 0 }, { x: 150, y: 0 });
  near(e.rx, 150, 1e-9, 'rx'); near(e.ry, 60, 1e-9, 'ry');
  const t = adjust({ kind: 'triangle', v: [{ x: -30, y: 0 }, { x: 30, y: 0 }, { x: 0, y: 90 }] }, { x: 0, y: 90 }, { x: 0, y: 150 });
  near(t.v[2].y, 150, 1e-9, 'apex follows'); near(t.v[0].x, -60, 1e-9, 'base widens');
});
test('while held: line end follows the tip', () => {
  assert.deepEqual(adjust({ kind: 'line', a: { x: 0, y: 0 }, b: { x: 10, y: 0 } }, { x: 10, y: 0 }, { x: 5, y: 9 }).b, { x: 5, y: 9 });
});

test('outlines are closed, evenly dense and lie on the shape', () => {
  for (const s of [{ kind: 'circle', c: { x: 0, y: 0 }, r: 40 }, { kind: 'rect', c: { x: 0, y: 0 }, rx: 60, ry: 20, ang: 0.3 }, { kind: 'triangle', v: [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 0, y: 50 }] }]) {
    const o = outline(s, 0.5, 2);
    near(o[0].x, o.at(-1).x, 1e-6, s.kind + ' closes'); near(o[0].y, o.at(-1).y, 1e-6, s.kind + ' closes');
    assert.ok(o.slice(1).every((p, i) => Math.hypot(p.x - o[i].x, p.y - o[i].y) <= 2.2), s.kind + ' spacing');
    assert.ok(o.every(p => p.p === 0.5));
  }
  const c = outline({ kind: 'circle', c: { x: 5, y: 5 }, r: 40 }, 0.5, 2);
  assert.ok(c.every(p => Math.abs(Math.hypot(p.x - 5, p.y - 5) - 40) < 1e-9));
});

test('inside() and closed() helpers', () => {
  const sq = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
  assert.ok(inside(sq, { x: 5, y: 5 })); assert.ok(!inside(sq, { x: 15, y: 5 }));
  assert.ok(closed(ring(0, 0, 50, 50), MIN)); assert.ok(!closed(ring(0, 0, 50, 50, { turns: 0.7 }), MIN));
});

// A stroke drawn out and back along one line, or a dot, has no area: never a degenerate 0-size shape,
// also with the jitter of a real hand.
test('zero-area strokes never become closed shapes', () => {
  const there = along([{ x: 0, y: 0 }, { x: 200, y: 0 }]);
  for (const pts of [there, wobble(there, 2), wobble(along([{ x: 0, y: 0 }, { x: 120, y: 90 }]), 2), Array.from({ length: 20 }, () => ({ x: 5, y: 5 }))]) {
    const s = recognize(pts, MIN);
    assert.ok(s === null || s.kind === 'line', `got ${s && s.kind}`);
  }
});
