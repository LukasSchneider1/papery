// Ink engine: stroke geometry and drawing. Strokes are vectors in page millimetres; nothing here knows
// about the DOM. Ported from the mockup's pixel engine (design/assets/ink.js); the hold-to-shape
// recognition is unchanged, drawing now builds one Path2D per stroke so a page redraws quickly.
const TAU = Math.PI * 2;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/* ---------- storage format ---------- */
// Points are stored flat as integers: x and y in 1/100 mm, pressure in 1/100. Compact JSON, exact enough.
export const encode = pts => pts.flatMap(p => [Math.round(p.x * 100), Math.round(p.y * 100), Math.round((p.p ?? 0.5) * 100)]);
export function decode(flat) {
  const out = [];
  for (let i = 0; i + 2 < flat.length; i += 3) out.push({ x: flat[i] / 100, y: flat[i + 1] / 100, p: flat[i + 2] / 100 });
  return out;
}
// Move and scale stored points without decoding: scale `s` around (ox, oy), then shift by (dx, dy). In mm.
export function transformFlat(flat, { dx = 0, dy = 0, s = 1, ox = 0, oy = 0 }) {
  const out = flat.slice();
  for (let i = 0; i + 2 < out.length; i += 3) {
    out[i] = Math.round((ox + (out[i] / 100 - ox) * s + dx) * 100);
    out[i + 1] = Math.round((oy + (out[i + 1] / 100 - oy) * s + dy) * 100);
  }
  return out;
}

export function bbox(pts, pad = 0) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad };
}
export const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/* ---------- drawing ---------- */
// Width of a pen at point i. Fountain pens follow pressure and taper over the first and last millimetre
// (only known once the stroke ends: `final`); closed outlines (snapped shapes) get no taper.
const TAPER_MM = 1;
function penWidths(pts, { style, w, final = true, closed = false }) {
  const n = pts.length, along = new Array(n).fill(0);
  for (let i = 1; i < n; i++) along[i] = along[i - 1] + dist(pts[i], pts[i - 1]);
  const total = along[n - 1] || 0;
  return pts.map((p, i) => {
    if (style === 'ballpoint') return w * (0.9 + 0.2 * p.p);
    const edge = closed ? Infinity : final ? Math.min(along[i], total - along[i]) : along[i];
    return w * (0.3 + 1.45 * p.p) * Math.min(1, 0.4 + (0.6 * edge) / TAPER_MM);
  });
}

// Every piece goes in with the same winding, so the nonzero fill is their union (no holes where they overlap).
function quad(path, a, b, c, d) {
  const area = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y) + (c.x - a.x) * (d.y - a.y) - (d.x - a.x) * (c.y - a.y);
  const q = area > 0 ? [a, d, c, b] : [a, b, c, d];
  path.moveTo(q[0].x, q[0].y);
  for (let i = 1; i < 4; i++) path.lineTo(q[i].x, q[i].y);
  path.closePath();
}
function disc(path, p, r) {
  path.moveTo(p.x + r, p.y);
  path.arc(p.x, p.y, r, 0, TAU, true); // anticlockwise: the same winding quad() uses
}

// An SVG path string builder with the Path2D methods strokeShape uses, so the server can draw the very
// same geometry into PDFs. Arcs are only ever whole circles here (discs).
export class SvgPath {
  constructor() { this.d = []; }
  moveTo(x, y) { this.d.push(`M${r3(x)} ${r3(y)}`); }
  lineTo(x, y) { this.d.push(`L${r3(x)} ${r3(y)}`); }
  quadraticCurveTo(cx, cy, x, y) { this.d.push(`Q${r3(cx)} ${r3(cy)} ${r3(x)} ${r3(y)}`); }
  closePath() { this.d.push('Z'); }
  arc(x, y, r, a0, a1, anticlockwise) { // a full circle from (x + r, y): two half arcs, in the requested direction
    r = Math.max(r, 0.001); // rounding must not shrink a tiny dot to nothing
    const sweep = anticlockwise ? 0 : 1;
    this.d.push(`A${r3(r)} ${r3(r)} 0 1 ${sweep} ${r3(x - r)} ${r3(y)}A${r3(r)} ${r3(r)} 0 1 ${sweep} ${r3(x + r)} ${r3(y)}`);
  }
  toString() { return this.d.join(''); }
}
const r3 = v => Math.round(v * 1000) / 1000;

// What to draw for one stroke: { fill } and/or { line, width }. All in page mm.
// tool: 'pen' (ballpoint | fountain | calligraphy), 'marker' (soft even path) or 'shape' (even polyline).
// `Path` makes the paths: Path2D in the browser, SvgPath on the server.
export function strokeShape(pts, { tool, style, w, final = true, closed = false }, Path = globalThis.Path2D) {
  const n = pts.length;
  if (!n) return {};
  if (tool === 'marker' || tool === 'shape') {
    const line = new Path();
    line.moveTo(pts[0].x, pts[0].y);
    if (tool === 'marker') {
      for (let i = 1; i < n - 1; i++) line.quadraticCurveTo(pts[i].x, pts[i].y, (pts[i].x + pts[i + 1].x) / 2, (pts[i].y + pts[i + 1].y) / 2);
    } else for (let i = 1; i < n - 1; i++) line.lineTo(pts[i].x, pts[i].y);
    const z = pts[n - 1];
    line.lineTo(z.x, z.y + (n === 1 ? 0.001 : 0)); // a single tap still leaves a dot
    return { line, width: w };
  }
  const fill = new Path();
  if (style === 'calligraphy') {
    // Flat nib held at 45°: thick across the nib, hairline along it.
    const nx = Math.cos(-Math.PI / 4), ny = Math.sin(-Math.PI / 4), half = p => (w * 2.4 * (0.55 + 0.6 * p.p)) / 2;
    for (let i = 1; i < n; i++) {
      const a = pts[i - 1], b = pts[i], ha = half(a), hb = half(b);
      quad(fill, { x: a.x + nx * ha, y: a.y + ny * ha }, { x: b.x + nx * hb, y: b.y + ny * hb }, { x: b.x - nx * hb, y: b.y - ny * hb }, { x: a.x - nx * ha, y: a.y - ny * ha });
    }
    const line = new Path();
    pts.forEach((p, i) => (i ? line.lineTo(p.x, p.y) : line.moveTo(p.x, p.y)));
    if (n === 1) line.lineTo(pts[0].x, pts[0].y + 0.001);
    return { fill, line, width: w * 0.3 };
  }
  // Pen: a quad between each pair of points plus a disc at every point, so changing width never leaves gaps.
  const ws = penWidths(pts, { style, w, final, closed });
  disc(fill, pts[0], ws[0] / 2);
  for (let i = 1; i < n; i++) {
    const a = pts[i - 1], b = pts[i], wa = ws[i - 1] / 2, wb = ws[i] / 2;
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1, ox = -dy / len, oy = dx / len;
    quad(fill, { x: a.x + ox * wa, y: a.y + oy * wa }, { x: b.x + ox * wb, y: b.y + oy * wb }, { x: b.x - ox * wb, y: b.y - oy * wb }, { x: a.x - ox * wa, y: a.y - oy * wa });
    disc(fill, b, wb);
  }
  return { fill };
}

// Draws a stroke shape. Markers are see-through and blend with what's under them (darker on light paper,
// lighter on dark paper), like a real highlighter.
// On dark paper, ink too dark to see (graphite, black, a deep navy…) is drawn light instead, the same
// hue turned bright, as you'd pick for a blackboard; the stored colour stays. Colours you can see stay.
const GRAPHITE = /^(#1e2125|rgb\(30, 33, 37\))$/i;
export function inkOn(color, dark) {
  if (!dark) return color;
  if (GRAPHITE.test(color)) return '#ECEDEA';
  const c = rgbOf(color);
  if (!c) return color;
  const lin = v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  if (0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]) >= 0.05) return color;
  // the same hue and saturation, lightness mirrored (at least 72 %)
  const max = Math.max(...c), min = Math.min(...c), l = (max + min) / 2, d = max - min;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  const h = !d ? 0 : max === c[0] ? ((c[1] - c[2]) / d + 6) % 6 : max === c[1] ? (c[2] - c[0]) / d + 2 : (c[0] - c[1]) / d + 4;
  const L = Math.max(0.72, 1 - l), C = (1 - Math.abs(2 * L - 1)) * s, X = C * (1 - Math.abs((h % 2) - 1)), m = L - C / 2;
  const [r, g, b] = [[C, X, 0], [X, C, 0], [0, C, X], [0, X, C], [X, 0, C], [C, 0, X]][Math.floor(h) % 6];
  return '#' + [r, g, b].map(v => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
}
// '#rgb', '#rrggbb', 'rgb(…)' or 'hsl(h s% l%)' as [r, g, b] in 0…1; null for anything else.
export function rgbOf(css) {
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(css);
  if (m) { const x = m[1].length === 3 ? [...m[1]].map(ch => ch + ch).join('') : m[1]; return [0, 2, 4].map(i => parseInt(x.slice(i, i + 2), 16) / 255); }
  m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(css);
  if (m) return [m[1], m[2], m[3]].map(v => Math.min(255, +v) / 255);
  m = /^hsl\((\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)%\s+(\d+(?:\.\d+)?)%\)$/.exec(css);
  if (m) {
    const h = +m[1] / 360, s = +m[2] / 100, l = +m[3] / 100, q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    const ch = t => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
    return [ch(h + 1 / 3), ch(h), ch(h - 1 / 3)];
  }
  return null;
}

export function paintShape(ctx, shape, { tool, color, dark = false }) {
  ctx.save();
  ctx.fillStyle = ctx.strokeStyle = inkOn(color, dark);
  ctx.lineCap = ctx.lineJoin = 'round';
  if (tool === 'marker') { ctx.globalAlpha = dark ? 0.4 : 0.5; ctx.globalCompositeOperation = dark ? 'screen' : 'multiply'; }
  if (shape.fill) ctx.fill(shape.fill);
  if (shape.line) { ctx.lineWidth = shape.width; ctx.stroke(shape.line); }
  ctx.restore();
}

// Straight-shape tool: arrows are one polyline (shaft, then both barbs from the tip).
export function shapePoints(kind, a, b, w, step = 0.5) {
  if (kind === 'rect') return outline({ kind: 'rect', c: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, rx: Math.abs(b.x - a.x) / 2, ry: Math.abs(b.y - a.y) / 2, ang: 0 }, 0.5, step);
  if (kind === 'ellipse') return outline({ kind: 'ellipse', c: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, rx: Math.abs(b.x - a.x) / 2, ry: Math.abs(b.y - a.y) / 2, ang: 0 }, 0.5, step);
  const pts = line(a, b, 0.5, step);
  if (kind === 'arrow') {
    const ang = Math.atan2(b.y - a.y, b.x - a.x), h = Math.max(w * 5, 3);
    const barb = o => ({ x: b.x - h * Math.cos(ang + o), y: b.y - h * Math.sin(ang + o), p: 0.5 });
    pts.push(barb(-0.45), { ...b, p: 0.5 }, barb(0.45));
  }
  return pts;
}

/* ---------- erasing and selecting ---------- */
export function segDist(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
function segSegDist(p, q, a, b) {
  const d1 = cross(a, b, p), d2 = cross(a, b, q), d3 = cross(p, q, a), d4 = cross(p, q, b);
  if (((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0))) return 0;
  return Math.min(segDist(p, a, b), segDist(q, a, b), segDist(a, p, q), segDist(b, p, q));
}

// Stroke eraser: does the eraser's path a→b (radius r) touch the stroke (width w)?
export function touches(pts, w, a, b, r) {
  if (pts.length === 1) return segDist(pts[0], a, b) <= r + w / 2;
  for (let i = 1; i < pts.length; i++) if (segSegDist(pts[i - 1], pts[i], a, b) <= r + w / 2) return true;
  return false;
}

// Points at most `step` apart, so an eraser can cut between points that were drawn far apart.
export function densify(pts, step) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], n = Math.ceil(dist(a, b) / step);
    for (let k = 1; k < n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n, p: a.p + ((b.p - a.p) * k) / n });
    out.push(b);
  }
  return out;
}

// Area eraser: cuts out what's within r (+ half the stroke width) of the eraser's path a→b.
// Returns null when nothing was cut, else the pieces that remain (possibly none).
export function cut(pts, w, a, b, r) {
  if (!touches(pts, w, a, b, r)) return null;
  const reach = r + w / 2, dense = densify(pts, Math.max(0.05, reach / 3));
  const pieces = [];
  let run = [];
  for (const p of dense) {
    if (segDist(p, a, b) <= reach) { if (run.length) pieces.push(run); run = []; } else run.push(p);
  }
  if (run.length) pieces.push(run);
  return pieces.filter(piece => piece.length > 1);
}

// Ray casting; poly is a list of {x, y}.
export function inside(poly, p) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}
// Lasso: a stroke is in when most of it is inside the loop.
export const lassoed = (poly, pts) => pts.filter(p => inside(poly, p)).length * 2 >= pts.length;

/* ---------- hold to shape ---------- */
// Hold-to-straighten only fires on strokes that were already meant as lines: long enough, close
// to the chord and not doubling back. A pause mid-letter or on a curve must not snap.
export function lineish(pts, minLen) {
  const a = pts[0], b = pts.at(-1), dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
  if (len < minLen) return false;
  let dev = 0, path = 0;
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i];
    dev = Math.max(dev, Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / len);
    path += dist(p, pts[i - 1]);
  }
  return dev <= Math.max(minLen * 0.4, len * 0.12) && path <= len * 1.3;
}

// Evenly spaced points from a to b at one pressure, so pen widths render as on a drawn stroke.
export function line(a, b, p, step) {
  const n = Math.max(2, Math.ceil(dist(a, b) / step) + 1);
  return Array.from({ length: n }, (_, i) => ({ x: a.x + ((b.x - a.x) * i) / (n - 1), y: a.y + ((b.y - a.y) * i) / (n - 1), p }));
}

// A stroke counts as closed when its last part comes back near its first part, relative to its size.
// Comparing the parts rather than the two end points lets an overshooting loop count too.
export function closed(pts, minLen) {
  const { w, h } = bbox(pts), size = Math.max(w, h);
  if (size < minLen) return false;
  const k = Math.max(1, Math.floor(pts.length * 0.3)), head = pts.slice(0, k), tail = pts.slice(-k);
  return head.some(a => tail.some(b => dist(a, b) <= size * 0.25));
}

function hull(pts) { // monotone chain
  const s = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  const half = list => list.reduce((h, p) => { while (h.length > 1 && cross(h.at(-2), h.at(-1), p) <= 0) h.pop(); h.push(p); return h; }, []);
  const lo = half(s), up = half(s.reverse());
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
// Smallest rectangle around the points; one of its sides always lies on a hull edge.
function minRect(h) {
  let best = null;
  for (let i = 0; i < h.length; i++) {
    const a = h[i], b = h[(i + 1) % h.length], ang = Math.atan2(b.y - a.y, b.x - a.x), c = Math.cos(ang), s = Math.sin(ang);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const p of h) { const u = p.x * c + p.y * s, v = -p.x * s + p.y * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best.area) {
      const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
      best = { area, ang, rx: (u1 - u0) / 2, ry: (v1 - v0) / 2, c: { x: cu * c - cv * s, y: cu * s + cv * c } };
    }
  }
  return best;
}
// Hand-drawn boxes and ovals are rarely exactly level: within 10° they are straightened.
function level(r) {
  let a = r.ang, { rx, ry } = r;
  while (a > Math.PI / 4) { a -= Math.PI / 2; [rx, ry] = [ry, rx]; }
  while (a <= -Math.PI / 4) { a += Math.PI / 2; [rx, ry] = [ry, rx]; }
  return { c: r.c, rx, ry, ang: Math.abs(a) < (10 * Math.PI) / 180 ? 0 : a };
}
const local = (f, p) => { const dx = p.x - f.c.x, dy = p.y - f.c.y, c = Math.cos(f.ang), s = Math.sin(f.ang); return { u: dx * c + dy * s, v: -dx * s + dy * c }; };
const world = (f, u, v) => { const c = Math.cos(f.ang), s = Math.sin(f.ang); return { x: f.c.x + u * c - v * s, y: f.c.y + u * s + v * c }; };
// Mean distance from the stroke to each candidate outline, relative to the shape's size; the best fit wins.
const FIT = {
  ellipse: (f, p) => { const { u, v } = local(f, p), rho = Math.hypot(u, v), r = Math.hypot(u / f.rx, v / f.ry) || 1; return Math.abs(rho - rho / r); },
  rect: (f, p) => {
    const { u, v } = local(f, p), dx = Math.abs(u) - f.rx, dy = Math.abs(v) - f.ry;
    return dx > 0 || dy > 0 ? Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) : Math.min(-dx, -dy);
  },
  triangle: (f, p) => Math.min(...f.v.map((a, i) => segDist(p, a, f.v[(i + 1) % 3]))),
};
function biggestTriangle(h) {
  const pts = h.length > 60 ? h.filter((_, i) => i % Math.ceil(h.length / 60) === 0) : h;
  let best = null, area = -1;
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) for (let k = j + 1; k < pts.length; k++) {
    const A = Math.abs(cross(pts[i], pts[j], pts[k]));
    if (A > area) { area = A; best = [pts[i], pts[j], pts[k]]; }
  }
  return best;
}

// What a held stroke should become: a line, circle, ellipse, rectangle or triangle, or null to keep it freehand.
export function recognize(pts, minLen) {
  if (pts.length < 3) return null;
  if (!closed(pts, minLen)) return lineish(pts, minLen) ? { kind: 'line', a: pts[0], b: pts.at(-1) } : null;
  const h = hull(pts);
  if (h.length < 3) return null;
  const r = level(minRect(h)), scale = (r.rx + r.ry) / 2;
  if (Math.min(r.rx, r.ry) < minLen * 0.15) return null; // out and back along one line: no area, so no shape
  const cands = [{ kind: 'ellipse', ...r }, { kind: 'rect', ...r }, { kind: 'triangle', v: biggestTriangle(h) }];
  const err = f => pts.reduce((s, p) => s + FIT[f.kind](f, p), 0) / pts.length / scale;
  const best = cands.map(f => ({ f, e: err(f) })).sort((a, b) => a.e - b.e)[0];
  if (best.e > 0.12) return null;
  const f = best.f;
  if (f.kind === 'ellipse' && Math.min(f.rx, f.ry) / Math.max(f.rx, f.ry) >= 0.85) return { kind: 'circle', c: f.c, r: scale };
  return f;
}

// While the Pencil is still down, the snapped shape follows the tip:
// line end → tip; circle radius → distance to tip; rectangle corner under the tip follows, the opposite one stays;
// ellipse and triangle scale around their centre.
export function adjust(s, tip0, tip) {
  if (s.kind === 'line') return { ...s, b: tip };
  if (s.kind === 'circle') return { ...s, r: dist(s.c, tip) };
  if (s.kind === 'rect') {
    const t0 = local(s, tip0), su = Math.sign(t0.u) || 1, sv = Math.sign(t0.v) || 1; // corner nearest where the hold began
    const fixed = world(s, -su * s.rx, -sv * s.ry), t = local(s, tip), fl = local(s, fixed);
    const c = world(s, (fl.u + t.u) / 2, (fl.v + t.v) / 2);
    return { ...s, c, rx: Math.abs(t.u - fl.u) / 2, ry: Math.abs(t.v - fl.v) / 2 };
  }
  const c = s.kind === 'triangle' ? { x: (s.v[0].x + s.v[1].x + s.v[2].x) / 3, y: (s.v[0].y + s.v[1].y + s.v[2].y) / 3 } : s.c;
  const k = dist(c, tip) / (dist(c, tip0) || 1);
  if (s.kind === 'ellipse') return { ...s, rx: s.rx * k, ry: s.ry * k };
  return { ...s, v: s.v.map(p => ({ x: c.x + (p.x - c.x) * k, y: c.y + (p.y - c.y) * k })) };
}

// The shape as stroke points about `step` apart, at one pressure, so every pen style can draw it.
export function outline(s, p, step) {
  if (s.kind === 'line') return line(s.a, s.b, p, step);
  const poly = corners => corners.flatMap((a, i) => line(a, corners[(i + 1) % corners.length], p, step).slice(i ? 1 : 0));
  if (s.kind === 'rect') return poly([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => world(s, a * s.rx, b * s.ry)));
  if (s.kind === 'triangle') return poly(s.v);
  const rx = s.kind === 'circle' ? s.r : s.rx, ry = s.kind === 'circle' ? s.r : s.ry, f = { c: s.c, ang: s.ang || 0 };
  const n = Math.max(24, Math.ceil((TAU * Math.max(rx, ry)) / step));
  return Array.from({ length: n + 1 }, (_, i) => ({ ...world(f, rx * Math.cos((TAU * i) / n), ry * Math.sin((TAU * i) / n)), p }));
}

// A sample squiggle with changing pressure, for the pen-style and size previews (in canvas pixels).
export const sample = (W, H) => Array.from({ length: 90 }, (_, i) => {
  const t = i / 89;
  return { x: 12 + t * (W - 24), y: H / 2 + Math.sin(t * Math.PI * 3.2) * H * 0.26, p: 0.25 + 0.7 * Math.sin(t * Math.PI) ** 1.5 };
});
