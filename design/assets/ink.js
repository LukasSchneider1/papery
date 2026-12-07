// Stroke rendering for the editor mockup (canvas pixels). Three pen styles, marker and shapes.
// Mockup-grade: the real engine will keep strokes as vectors.
(() => {
  const Ink = (window.Ink = {});
  const TAU = Math.PI * 2;

  // Pen: filled quads between points + a disc at every point, so variable width never leaves gaps.
  // `final` adds the fountain pen's end taper, which is only known once the stroke ends;
  // `closed` outlines (snapped shapes) get no taper, so they don't show a thin spot where they meet.
  Ink.pen = (ctx, pts, { style, color, w, final = true, closed = false }) => {
    const n = pts.length;
    if (!n) return;
    ctx.fillStyle = ctx.strokeStyle = color;
    if (style === 'calligraphy') {
      // Flat nib held at 45°: thick across the nib, hairline along it.
      const nx = Math.cos(-Math.PI / 4), ny = Math.sin(-Math.PI / 4);
      const half = p => (w * 2.4 * (0.55 + 0.6 * p.p)) / 2;
      for (let i = 1; i < n; i++) {
        const a = pts[i - 1], b = pts[i], ha = half(a), hb = half(b);
        ctx.beginPath();
        ctx.moveTo(a.x + nx * ha, a.y + ny * ha); ctx.lineTo(b.x + nx * hb, b.y + ny * hb);
        ctx.lineTo(b.x - nx * hb, b.y - ny * hb); ctx.lineTo(a.x - nx * ha, a.y - ny * ha);
        ctx.closePath(); ctx.fill();
      }
      ctx.lineWidth = w * 0.3; ctx.lineCap = ctx.lineJoin = 'round';
      ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke();
      return;
    }
    const width = i => {
      const p = pts[i].p;
      if (style === 'ballpoint') return w * (0.9 + 0.2 * p);
      const edge = closed ? n : final ? Math.min(i, n - 1 - i) : i; // fountain: pressure + tapered ends
      return w * (0.3 + 1.45 * p) * Math.min(1, 0.4 + edge * 0.12);
    };
    let prevW = width(0);
    ctx.beginPath(); ctx.arc(pts[0].x, pts[0].y, prevW / 2, 0, TAU); ctx.fill();
    for (let i = 1; i < n; i++) {
      const a = pts[i - 1], b = pts[i], wb = width(i);
      const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1, ox = -dy / len, oy = dx / len;
      ctx.beginPath();
      ctx.moveTo(a.x + ox * prevW / 2, a.y + oy * prevW / 2); ctx.lineTo(b.x + ox * wb / 2, b.y + oy * wb / 2);
      ctx.lineTo(b.x - ox * wb / 2, b.y - oy * wb / 2); ctx.lineTo(a.x - ox * prevW / 2, a.y - oy * prevW / 2);
      ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.arc(b.x, b.y, wb / 2, 0, TAU); ctx.fill();
      prevW = wb;
    }
  };

  // Marker: one even, freehand path. Drawn opaque; transparency is applied when it lands on the page.
  Ink.marker = (ctx, pts, { color, w }) => {
    if (!pts.length) return;
    ctx.strokeStyle = color; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) ctx.quadraticCurveTo(pts[i].x, pts[i].y, (pts[i].x + pts[i + 1].x) / 2, (pts[i].y + pts[i + 1].y) / 2);
    const z = pts[pts.length - 1]; ctx.lineTo(z.x, z.y + (pts.length === 1 ? 0.01 : 0));
    ctx.stroke();
  };

  Ink.shape = (ctx, a, b, { shape, color, w }) => {
    ctx.strokeStyle = color; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath();
    if (shape === 'rect') ctx.rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    else if (shape === 'ellipse') ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, TAU);
    else {
      ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
      if (shape === 'arrow') {
        const ang = Math.atan2(b.y - a.y, b.x - a.x), h = Math.max(w * 5, 10);
        for (const o of [-0.45, 0.45]) { ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - h * Math.cos(ang + o), b.y - h * Math.sin(ang + o)); }
      }
    }
    ctx.stroke();
  };

  // Hold-to-straighten only fires on strokes that were already meant as lines: long enough, close
  // to the chord and not doubling back. A pause mid-letter or on a curve must not snap.
  Ink.lineish = (pts, minLen) => {
    const a = pts[0], b = pts.at(-1), dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
    if (len < minLen) return false;
    let dev = 0, path = 0;
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i];
      dev = Math.max(dev, Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / len);
      path += Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y);
    }
    return dev <= Math.max(minLen * 0.4, len * 0.12) && path <= len * 1.3;
  };

  // Evenly spaced points from a to b at one pressure, so pen widths and tapers render as on a drawn stroke.
  Ink.line = (a, b, p, step) => {
    const n = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step) + 1);
    return Array.from({ length: n }, (_, i) => ({ x: a.x + (b.x - a.x) * i / (n - 1), y: a.y + (b.y - a.y) * i / (n - 1), p }));
  };

  /* ---------- hold to shape ---------- */
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const pathLen = pts => pts.reduce((s, p, i) => (i ? s + dist(p, pts[i - 1]) : 0), 0);

  // A stroke counts as closed when its last part comes back near its first part, relative to its size.
  // Comparing the parts rather than the two end points lets an overshooting loop count too.
  Ink.closed = (pts, minLen) => {
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    if (size < minLen) return false;
    const k = Math.max(1, Math.floor(pts.length * 0.3)), head = pts.slice(0, k), tail = pts.slice(-k);
    return head.some(a => tail.some(b => dist(a, b) <= size * 0.25));
  };

  // Ray casting; poly is a list of {x, y}.
  Ink.inside = (poly, p) => {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i], b = poly[j];
      if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
    }
    return c;
  };

  function hull(pts) { // monotone chain
    const s = [...pts].sort((a, b) => a.x - b.x || a.y - b.y), cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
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
  function segDist(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
  }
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
      const a = pts[i], b = pts[j], c = pts[k], A = Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y));
      if (A > area) { area = A; best = [a, b, c]; }
    }
    return best;
  }

  // What a held stroke should become: a line, circle, ellipse, rectangle or triangle, or null to keep it freehand.
  Ink.recognize = (pts, minLen) => {
    if (pts.length < 3) return null;
    if (!Ink.closed(pts, minLen)) return Ink.lineish(pts, minLen) ? { kind: 'line', a: pts[0], b: pts.at(-1) } : null;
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
  };

  // While the Pencil is still down, the snapped shape follows the tip:
  // line end → tip; circle radius → distance to tip; rectangle corner under the tip follows, the opposite one stays;
  // ellipse and triangle scale around their centre.
  Ink.adjust = (s, tip0, tip) => {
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
  };

  // The shape as stroke points about `step` apart, at one pressure, so every pen style can draw it.
  Ink.outline = (s, p, step) => {
    if (s.kind === 'line') return Ink.line(s.a, s.b, p, step);
    const poly = corners => corners.flatMap((a, i) => Ink.line(a, corners[(i + 1) % corners.length], p, step).slice(i ? 1 : 0));
    if (s.kind === 'rect') return poly([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => world(s, a * s.rx, b * s.ry)));
    if (s.kind === 'triangle') return poly(s.v);
    const rx = s.kind === 'circle' ? s.r : s.rx, ry = s.kind === 'circle' ? s.r : s.ry, f = { c: s.c, ang: s.ang || 0 };
    const n = Math.max(24, Math.ceil((2 * Math.PI * Math.max(rx, ry)) / step));
    return Array.from({ length: n + 1 }, (_, i) => ({ ...world(f, rx * Math.cos((TAU * i) / n), ry * Math.sin((TAU * i) / n)), p }));
  };

  // A sample squiggle with changing pressure, for the pen-style previews.
  Ink.sample = (W, H) => Array.from({ length: 90 }, (_, i) => {
    const t = i / 89;
    return { x: 12 + t * (W - 24), y: H / 2 + Math.sin(t * Math.PI * 3.2) * H * 0.26, p: 0.25 + 0.7 * Math.sin(t * Math.PI) ** 1.5 };
  });
})();
