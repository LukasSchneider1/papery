// Scanning a sheet with the camera: the sheet's corners are found in the photo (you can drag them), and the
// photo is straightened (perspective) into a flat page; "Document" also evens out shadows and makes the paper white.
// The maths works on plain RGBA arrays, so it's tested without a browser; the sheet is in editor.js.

// The projective map from the unit square onto a quad (tl, tr, br, bl), after Heckbert.
export function squareToQuad([p0, p1, p2, p3]) {
  const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dx3 = p0.x - p1.x + p2.x - p3.x;
  const dy1 = p1.y - p2.y, dy2 = p3.y - p2.y, dy3 = p0.y - p1.y + p2.y - p3.y;
  let g = 0, h = 0;
  const den = dx1 * dy2 - dx2 * dy1;
  if ((Math.abs(dx3) > 1e-9 || Math.abs(dy3) > 1e-9) && Math.abs(den) > 1e-9) { // (den 0: three corners in a line; stays affine)
    g = (dx3 * dy2 - dx2 * dy3) / den;
    h = (dx1 * dy3 - dx3 * dy1) / den;
  }
  const a = p1.x - p0.x + g * p1.x, b = p3.x - p0.x + h * p3.x, d = p1.y - p0.y + g * p1.y, e = p3.y - p0.y + h * p3.y;
  return (u, v) => { const w = g * u + h * v + 1; return { x: (a * u + b * v + p0.x) / w, y: (d * u + e * v + p0.y) / w }; };
}

// Corners that make a sheet: a convex quad, in order, not folded over or squashed into a line.
export function convex(quad) {
  const turns = quad.map((a, i) => { const b = quad[(i + 1) % 4], c = quad[(i + 2) % 4]; return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x); });
  const scale = Math.max(...quad.map(p => Math.abs(p.x)), ...quad.map(p => Math.abs(p.y)), 1) ** 2 * 1e-6;
  return turns.every(t => t > scale) || turns.every(t => t < -scale);
}

// The flat page's size in px: the quad's mean side lengths, at most `max` on the long side.
export function flatSize([p0, p1, p2, p3], max = 2400) {
  const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const w = (d(p0, p1) + d(p3, p2)) / 2, h = (d(p0, p3) + d(p1, p2)) / 2, k = Math.min(1, max / Math.max(w, h, 1));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

// The quad (in px of `src`) straightened into a W × H picture, sampled bilinearly.
export function warp(src, quad, W, H) {
  const out = new Uint8ClampedArray(W * H * 4), map = squareToQuad(quad), { data, width: sw, height: sh } = src;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = map((x + 0.5) / W, (y + 0.5) / H);
      const fx = Math.min(sw - 1, Math.max(0, p.x - 0.5)), fy = Math.min(sh - 1, Math.max(0, p.y - 0.5));
      const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(sw - 1, x0 + 1), y1 = Math.min(sh - 1, y0 + 1), ax = fx - x0, ay = fy - y0;
      const i00 = (y0 * sw + x0) * 4, i10 = (y0 * sw + x1) * 4, i01 = (y1 * sw + x0) * 4, i11 = (y1 * sw + x1) * 4, o = (y * W + x) * 4;
      for (let c = 0; c < 4; c++) {
        out[o + c] = (data[i00 + c] * (1 - ax) + data[i10 + c] * ax) * (1 - ay) + (data[i01 + c] * (1 - ax) + data[i11 + c] * ax) * ay;
      }
    }
  }
  return out;
}

// "Document": grey, the paper white and the writing dark, also under a shadow. Each pixel is compared with
// the paper's brightness around it (the brightest of its neighbourhood, smoothed), not with one global level.
export function documentLook(data, W, H) {
  const lum = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) lum[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  const B = Math.max(8, Math.round(Math.max(W, H) / 48)), gw = Math.ceil(W / B), gh = Math.ceil(H / B);
  let grid = new Float32Array(gw * gh);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const g = Math.floor(y / B) * gw + Math.floor(x / B); if (lum[y * W + x] > grid[g]) grid[g] = lum[y * W + x]; }
  const smooth = new Float32Array(gw * gh); // 3 × 3 mean, so one dark block (a big drawing) doesn't make a hole
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    let s = 0, n = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const xx = x + i, yy = y + j; if (xx >= 0 && yy >= 0 && xx < gw && yy < gh) { s += grid[yy * gw + xx]; n++; } }
    smooth[y * gw + x] = s / n;
  }
  grid = smooth;
  const out = new Uint8ClampedArray(W * H * 4), LO = 0.4, HI = 0.88;
  for (let y = 0; y < H; y++) {
    const gy = Math.min(gh - 1, Math.max(0, (y + 0.5) / B - 0.5)), y0 = Math.floor(gy), y1 = Math.min(gh - 1, y0 + 1), ay = gy - y0;
    for (let x = 0; x < W; x++) {
      const gx = Math.min(gw - 1, Math.max(0, (x + 0.5) / B - 0.5)), x0 = Math.floor(gx), x1 = Math.min(gw - 1, x0 + 1), ax = gx - x0;
      const bg = (grid[y0 * gw + x0] * (1 - ax) + grid[y0 * gw + x1] * ax) * (1 - ay) + (grid[y1 * gw + x0] * (1 - ax) + grid[y1 * gw + x1] * ax) * ay;
      const v = Math.min(1, Math.max(0, (lum[y * W + x] / Math.max(bg, 1) - LO) / (HI - LO)));
      const o = (y * W + x) * 4;
      out[o] = out[o + 1] = out[o + 2] = 255 * v ** 1.4;
      out[o + 3] = 255;
    }
  }
  return out;
}

// The sheet in a (small) photo: the biggest bright, roughly four-cornered area, as corners (tl, tr, br, bl)
// in fractions of the photo. Paper is brighter than what it lies on; where that isn't so, or nothing
// sheet-like is found, null (the corners then start near the photo's edges).
export function findSheet(data, W, H) {
  const lum = new Uint8Array(W * H), hist = new Float64Array(256);
  for (let i = 0; i < W * H; i++) { lum[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]; hist[lum[i]]++; }
  // Otsu: the brightness that best splits the photo into two groups
  let sum = 0, sumB = 0, wB = 0, best = -1, level = 128, gap = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    sumB += i * hist[i];
    const wF = W * H - wB;
    if (!wB || !wF) continue;
    const d = (sum - sumB) / wF - sumB / wB, between = wB * wF * d * d;
    if (between > best) { best = between; level = i; gap = d; }
  }
  if (gap < 40) return null; // no clearly brighter part
  // the biggest connected bright area
  const label = new Int32Array(W * H), stack = [];
  let biggest = 0, size = 0;
  for (let start = 0, n = 0; start < W * H; start++) {
    if (lum[start] <= level || label[start]) continue;
    let count = 0;
    label[start] = ++n; stack.push(start);
    while (stack.length) {
      const i = stack.pop(), x = i % W;
      count++;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) {
        if (j >= 0 && j < W * H && !label[j] && lum[j] > level) { label[j] = n; stack.push(j); }
      }
    }
    if (count > size) { size = count; biggest = n; }
  }
  if (size < W * H * 0.1) return null;
  // its outline: the left- and rightmost point of each row, and their convex hull
  const pts = [];
  for (let y = 0; y < H; y++) {
    let l = -1, r = -1;
    for (let x = 0; x < W; x++) if (label[y * W + x] === biggest) { if (l < 0) l = x; r = x; }
    if (l >= 0) pts.push({ x: l, y }, { x: r + 1, y }, { x: l, y: y + 1 }, { x: r + 1, y: y + 1 });
  }
  const hull = convexHull(pts);
  // four hull points spanning the most area: start at the extremes along the diagonals, then improve each in turn
  const pick = f => hull.reduce((a, b) => (f(b) > f(a) ? b : a));
  const q = [pick(p => -p.x - p.y), pick(p => p.x - p.y), pick(p => p.x + p.y), pick(p => -p.x + p.y)];
  for (let round = 0; round < 3; round++) {
    for (let i = 0; i < 4; i++) {
      q[i] = pick(p => { const t = [...q]; t[i] = p; return area(t); });
    }
  }
  // a sheet's shape: four corners hold nearly all of the outline (a round thing loses a third), and it's filled
  if (!convex(q) || area(q) < W * H * 0.1 || area(q) < area(hull) * 0.9 || size < area(q) * 0.85) return null;
  return q.map(p => ({ x: p.x / W, y: p.y / H }));
}

const area = q => Math.abs(q.reduce((s, p, i) => { const n = q[(i + 1) % q.length]; return s + p.x * n.y - n.x * p.y; }, 0)) / 2;

function convexHull(points) {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y), cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = list => {
    const out = [];
    for (const pt of list) { while (out.length >= 2 && cross(out.at(-2), out.at(-1), pt) <= 0) out.pop(); out.push(pt); }
    out.pop();
    return out;
  };
  return [...half(p), ...half(p.reverse())];
}
