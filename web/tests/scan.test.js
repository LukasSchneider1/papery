import { test } from 'node:test';
import assert from 'node:assert/strict';
import { squareToQuad, convex, flatSize, warp, documentLook, findSheet } from '../assets/scan.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);

test('the square maps onto the quad: corners land on the corners, also in perspective', () => {
  const quad = [{ x: 10, y: 20 }, { x: 90, y: 5 }, { x: 110, y: 140 }, { x: 0, y: 120 }];
  const m = squareToQuad(quad);
  [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([u, v], i) => { const p = m(u, v); near(p.x, quad[i].x); near(p.y, quad[i].y); });
  // a rectangle is just a scale and a shift
  const r = squareToQuad([{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 100 }, { x: 0, y: 100 }]);
  near(r(0.5, 0.5).x, 100); near(r(0.5, 0.5).y, 50);
});

test('corners in a line or folded over are no sheet, and never give NaN', () => {
  const sq = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
  assert.equal(convex(sq), true);
  assert.equal(convex([...sq].reverse()), true);
  assert.equal(convex([sq[0], sq[2], sq[1], sq[3]]), false); // crossed
  const line = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }, { x: 0, y: 10 }]; // three in a line
  assert.equal(convex(line), false);
  const p = squareToQuad(line)(0.5, 0.5);
  assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
});

test('the flat page keeps the sheet\'s proportions, at most the size asked for', () => {
  assert.deepEqual(flatSize([{ x: 0, y: 0 }, { x: 210, y: 0 }, { x: 210, y: 297 }, { x: 0, y: 297 }]), { w: 210, h: 297 });
  assert.deepEqual(flatSize([{ x: 0, y: 0 }, { x: 2100, y: 0 }, { x: 2100, y: 2970 }, { x: 0, y: 2970 }], 297), { w: 210, h: 297 });
});

test('straightening: a skewed red sheet on grey becomes a red page', () => {
  // a 60 × 60 grey picture with a red quad in it
  const W = 60, H = 60, data = new Uint8ClampedArray(W * H * 4), quad = [{ x: 15, y: 10 }, { x: 50, y: 14 }, { x: 46, y: 52 }, { x: 8, y: 47 }];
  const inside = (x, y) => quad.every((a, i) => { const b = quad[(i + 1) % 4]; return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) >= 0; });
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data.set(inside(x + 0.5, y + 0.5) ? [220, 30, 30, 255] : [128, 128, 128, 255], (y * W + x) * 4);
  const out = warp({ data, width: W, height: H }, quad, 30, 30);
  let red = 0;
  for (let i = 0; i < out.length; i += 4) if (out[i] > 180 && out[i + 1] < 80) red++;
  assert.ok(red / (30 * 30) > 0.9, `only ${red} of 900 red`);
});

test('document look: paper turns white and ink black, also in a shadow', () => {
  // paper at 200 on the left, a shadowed 110 on the right, a dark stroke (40 / 20) across both
  const W = 96, H = 48, data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const shade = x < W / 2 ? 200 : 110, ink = y >= 22 && y < 26;
    const v = ink ? shade * 0.2 : shade;
    data.set([v, v, v, 255], (y * W + x) * 4);
  }
  const out = documentLook(data, W, H), at = (x, y) => out[(y * W + x) * 4];
  assert.ok(at(10, 5) > 240 && at(80, 5) > 240, `paper ${at(10, 5)}, shadowed paper ${at(80, 5)}`);
  assert.ok(at(10, 23) < 30 && at(80, 23) < 30, `ink ${at(10, 23)}, ink in the shadow ${at(80, 23)}`);
});

// A photo: a dark desk, a bright sheet (with some writing) between the corners `q`.
function photo(W, H, q, desk = 70, paper = 225) {
  const data = new Uint8ClampedArray(W * H * 4);
  const inside = (x, y) => q.every((a, i) => { const b = q[(i + 1) % 4]; return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) >= 0; });
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = inside(x + 0.5, y + 0.5) ? paper : desk + ((x * 7 + y * 13) % 20);
    if (v === paper && y % 12 === 0 && x % 5 < 3) v = 40; // lines of writing
    data.set([v, v, v, 255], (y * W + x) * 4);
  }
  return data;
}

test('the sheet is found in a photo, tilted and in perspective', () => {
  const W = 200, H = 150;
  for (const q of [
    [{ x: 40, y: 20 }, { x: 160, y: 25 }, { x: 170, y: 130 }, { x: 30, y: 125 }],
    [{ x: 100, y: 5 }, { x: 190, y: 70 }, { x: 110, y: 145 }, { x: 15, y: 80 }], // turned about 40°
  ]) {
    const got = findSheet(photo(W, H, q), W, H);
    assert.ok(got, 'found');
    // the found corners, in some order starting anywhere, lie within 3 px of the real ones
    for (const c of q) assert.ok(got.some(g => Math.hypot(g.x * W - c.x, g.y * H - c.y) < 3), `${JSON.stringify(c)} in ${JSON.stringify(got.map(g => [g.x * W, g.y * H]))}`);
    assert.ok(convex(got.map(g => ({ x: g.x * W, y: g.y * H }))));
  }
});

test('no sheet to find: an even photo or a tiny bright spot gives null', () => {
  const W = 120, H = 90;
  assert.equal(findSheet(photo(W, H, [{ x: -9, y: -9 }, { x: -5, y: -9 }, { x: -5, y: -5 }, { x: -9, y: -5 }]), W, H), null); // just the desk
  assert.equal(findSheet(photo(W, H, [{ x: 50, y: 40 }, { x: 56, y: 40 }, { x: 56, y: 46 }, { x: 50, y: 46 }]), W, H), null);
  const blob = photo(W, H, [{ x: 10, y: 10 }, { x: 110, y: 10 }, { x: 110, y: 80 }, { x: 10, y: 80 }]);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if ((x - 60) ** 2 / 2500 + (y - 45) ** 2 / 1225 > 1) blob.set([70, 70, 70, 255], (y * W + x) * 4); // a round bright thing
  assert.equal(findSheet(blob, W, H), null);
});
