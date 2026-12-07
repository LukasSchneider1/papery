// Mock data + renderers shared by the mockup screens. Throwaway design code, not app code.
const P = (window.P = {});
const icon = (P.icon = (n, cls = '') => `<svg class="i ${cls}" aria-hidden="true"><use href="assets/icons.svg#${n}"/></svg>`);
const f = n => Math.round(n * 100) / 100;

/* ---------- palettes ---------- */
P.covers = { graphite: '#2C312E', fjord: '#33617F', mist: '#9DBBD3', moss: '#4F6E4A', sage: '#A7BEA4', lilac: '#B3A4D8', rose: '#E8B0BF', ochre: '#E3B652' };
P.papers = {
  white: { bg: '#FFFFFF', rule: '#C6D2DD', ink: '#1E2125', name: 'White' },
  cream: { bg: '#FAF4E6', rule: '#DACBAA', ink: '#2A2620', name: 'Cream' },
  dark: { bg: '#24272B', rule: '#414851', ink: '#ECEDEA', name: 'Dark' },
};
P.inks = [['Graphite', '#1E2125'], ['Ultramarine', '#2448D6'], ['Vermilion', '#E0402F'], ['Forest', '#18885A'], ['Plum', '#7B3FC0'], ['Amber', '#E58A00']];
P.highs = [['Lime', '#D4F54A'], ['Sun', '#FFE14D'], ['Pink', '#FF8DC4'], ['Sky', '#82D2FF'], ['Peach', '#FFB27A'], ['Mint', '#8BEFC4']];
const INK = { b: '#2448D6', r: '#E0402F', g: '#18885A', p: '#7B3FC0' };

/* ---------- geometry helpers ---------- */
P.rng = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
P.smooth = pts => {
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return d;
};
P.wcircle = (cx, cy, rx, ry = rx, seed = 1) => {
  const R = P.rng(seed), pts = [], a0 = R() * 6.28;
  for (let i = 0; i <= 16; i++) { const a = a0 + (i / 14) * 6.75, k = 1 + (R() - 0.5) * 0.1; pts.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]); }
  return P.smooth(pts);
};
P.wline = (x1, y1, x2, y2, seed = 1, bend = 0) => {
  const R = P.rng(seed), pts = [], nx = -(y2 - y1), ny = x2 - x1, len = Math.hypot(nx, ny) || 1;
  for (let i = 0; i <= 5; i++) {
    const t = i / 5, b = Math.sin(t * Math.PI) * bend + (i && i < 5 ? (R() - 0.5) * 0.5 : 0);
    pts.push([x1 + (x2 - x1) * t + (nx / len) * b, y1 + (y2 - y1) * t + (ny / len) * b]);
  }
  return P.smooth(pts);
};
const S = (P.S = (d, c, w = 0.5, extra = '') => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`);
const T = (P.T = (x, y, str, c, size = 6.4, extra = '') => `<text x="${x}" y="${y}" fill="${c}" font-size="${size}" font-family="Caveat, cursive" font-weight="500" ${extra}>${str}</text>`);
const HL = (P.HL = (d, c, w = 4.2) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" opacity=".55" class="hlp"/>`);
P.arrow = (x1, y1, x2, y2, c, w = 0.5, seed = 3, bend = 0) => {
  const a = Math.atan2(y2 - y1, x2 - x1), h = 3;
  const head = `M${f(x2 - h * Math.cos(a - 0.45))} ${f(y2 - h * Math.sin(a - 0.45))}L${f(x2)} ${f(y2)}L${f(x2 - h * Math.cos(a + 0.45))} ${f(y2 - h * Math.sin(a + 0.45))}`;
  return S(P.wline(x1, y1, x2, y2, seed, bend), c, w) + S(head, c, w);
};

// Fake cursive line ("handwriting" at thumbnail scale).
P.scribble = (x0, x1, base, R, c, h = 2.1, w = 0.4) => {
  let s = '', x = x0;
  while (x < x1 - 8) {
    const wl = 4 + R() * 18;
    if (x + wl > x1) break;
    const ph = R() * 6, pts = [];
    for (let t = 0; t < wl / 0.5; t += 0.55) {
      const asc = Math.sin(t * 0.41 + ph) > 0.9 ? 1.9 : 1;
      pts.push(`${f(x + t * 0.5 + 0.55 * Math.cos(t * 2.3 + ph))} ${f(base - (h * asc * (1 + Math.sin(t * 2.3 + ph))) / 2)}`);
    }
    s += `<path d="M${pts.join('L')}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
    x += wl + 2.4 + R() * 1.6;
  }
  return s;
};

/* ---------- pages ---------- */
let uid = 0;
P.pageSVG = ({ w = 210, h = 297, paper = 'lined', color = 'white', content = '' } = {}) => {
  const pc = P.papers[color];
  let pat = '';
  if (paper === 'lined') { let d = ''; for (let y = 28; y < h - 8; y += 7) d += `M0 ${y}H${w}`; pat = `<path d="${d}" stroke="${pc.rule}" stroke-width=".25"/>`; }
  if (paper === 'squared') { let d = ''; for (let y = 5; y < h; y += 5) d += `M0 ${y}H${w}`; for (let x = 5; x < w; x += 5) d += `M${x} 0V${h}`; pat = `<path d="${d}" stroke="${pc.rule}" stroke-width=".18" opacity=".85"/>`; }
  if (paper === 'dotted') { const id = 'dots' + ++uid; pat = `<defs><pattern id="${id}" width="5" height="5" patternUnits="userSpaceOnUse"><circle cx="2.5" cy="2.5" r=".38" fill="${pc.rule}"/></pattern></defs><rect width="${w}" height="${h}" fill="url(#${id})"/>`; }
  const body = typeof content === 'function' ? content(pc, w, h) : content;
  return `<svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg" data-paper="${color}" preserveAspectRatio="xMidYMid meet"><rect width="${w}" height="${h}" fill="${pc.bg}"/>${pat}${body}</svg>`;
};

P.contentSVG = ({ w = 210, h = 297, color = 'white', content = '' } = {}) => {
  const pc = P.papers[color];
  const body = typeof content === 'function' ? content(pc, w, h) : content;
  return `<svg class="content" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg" data-paper="${color}">${body}</svg>`;
};

// Highlights behind <tspan data-hl="#color"> need measured text, so they're added after fonts load.
P.applyHighlights = async (scope = document) => {
  await document.fonts.ready;
  scope.querySelectorAll('tspan[data-hl]').forEach(ts => {
    if (ts.dataset.done) return;
    const n = ts.getNumberOfChars();
    if (!n) return;
    const a = ts.getExtentOfChar(0), b = ts.getExtentOfChar(n - 1), text = ts.closest('text');
    const dark = ts.closest('svg').dataset.paper === 'dark';
    text.insertAdjacentHTML('beforebegin', `<rect x="${f(a.x - 0.8)}" y="${f(a.y + a.height * 0.2)}" width="${f(b.x + b.width - a.x + 1.6)}" height="${f(a.height * 0.66)}" rx="1.3" fill="${ts.dataset.hl}" opacity="${dark ? 0.4 : 0.6}" ${dark ? '' : 'style="mix-blend-mode:multiply"'}/>`);
    ts.dataset.done = 1;
  });
};

P.content = {
  dijkstra: pc => {
    const k = pc.ink, { b, r, g, p } = INK;
    let s = T(16, 20, 'Dijkstra — shortest paths', k, 10.5, 'font-weight="700"');
    s += S(P.wline(15, 23.4, 112, 22.8, 3, 0.5), r, 0.7);
    s += T(178, 19, '19.11.', k, 6, 'opacity=".6"');
    s += T(16, 34, 'Idea: greedy — always settle the closest unvisited node', k);
    s += `<text x="16" y="41" fill="${k}" font-size="6.4" font-family="Caveat, cursive" font-weight="500">→ only works with <tspan data-hl="#FFE14D">non-negative edge weights</tspan> <tspan fill="${r}" font-weight="700">!</tspan></text>`;
    s += T(16, 48, 'runtime: O((V + E) · log V) with a binary heap', k);
    // graph
    const N = { A: [28, 80], B: [62, 63], C: [58, 106], D: [99, 76], E: [104, 111] };
    const hlPath = [N.A, N.C, N.B, N.D, N.E];
    for (let i = 0; i < hlPath.length - 1; i++) s += HL(P.wline(...hlPath[i], ...hlPath[i + 1], 40 + i), '#D4F54A', 4.4);
    const E = [['A', 'B', 4, -3, -3], ['A', 'C', 2, -5, 2], ['C', 'B', 1, 4, 0], ['B', 'D', 5, 0, -3], ['C', 'D', 8, 3, 3], ['D', 'E', 3, 4, 0], ['C', 'E', 10, 0, 5]];
    E.forEach(([u, v, wgt, ox, oy], i) => {
      s += S(P.wline(...N[u], ...N[v], 10 + i, 0.8), k, 0.45);
      s += T(f((N[u][0] + N[v][0]) / 2 + ox), f((N[u][1] + N[v][1]) / 2 + oy + 1.5), wgt, r, 5.4, 'font-weight="600"');
    });
    Object.entries(N).forEach(([n, [x, y]], i) => {
      s += `<circle cx="${x}" cy="${y}" r="5" fill="${pc.bg}"/>` + S(P.wcircle(x, y, 5.2, 5, 20 + i), k, 0.5);
      s += T(x, y + 2.2, n, k, 6.6, 'text-anchor="middle" font-weight="700"');
    });
    // table
    s += T(132, 69, 'node   dist   prev', k, 6, 'font-weight="600"') + S(P.wline(131, 71, 182, 70.6, 7), k, 0.35);
    [['A', '0', '–'], ['C', '2', 'A'], ['B', '3', 'C'], ['D', '8', 'B'], ['E', '11', 'D']].forEach(([n, d, pr], i) => {
      const y = 76 + i * 7;
      s += T(134, y, n, k, 6) + T(150, y, d, b, 6, 'font-weight="600"') + T(167, y, pr, k, 6);
    });
    // pseudocode
    s += T(16, 132, 'dist[s] = 0, all others = ∞', k) + T(16, 139, 'Q = min-heap with all nodes', k) + T(16, 146, 'while Q not empty:', k);
    s += T(28, 153, 'u = extract-min(Q)', k) + T(28, 160, 'for (u, v) in E:  relax(u, v)', k);
    s += S(P.wline(134, 136.5, 197, 137, 31) + P.wline(197, 137, 196.5, 158, 32) + P.wline(196.5, 158, 133.5, 157.5, 33) + P.wline(133.5, 157.5, 134, 136.5, 34), r, 0.45);
    s += T(138, 145, 'relax(u, v):', r, 6, 'font-weight="600"') + T(138, 153, 'd[v] = min(d[v], d[u] + w)', r, 5.6);
    s += P.arrow(133, 154, 100, 158, r, 0.45, 5, -3);
    s += T(16, 174, 'Q: why no negative weights?', p, 6.4, 'font-weight="600"');
    s += T(22, 181, '→ a settled node could get cheaper later  ⇒  Bellman-Ford', p);
    s += T(160, 174, 'exam!', r, 6.4, 'font-weight="700"') + S(P.wline(159, 176, 177, 175.6, 9), r, 0.45) + S(P.wline(159.5, 177.4, 176, 177.2, 11), r, 0.45);
    return s;
  },
  mst: pc => {
    const k = pc.ink, R = P.rng(77);
    let s = T(16, 20, 'Lecture 8 — Minimum spanning trees', k, 10.5, 'font-weight="700"') + S(P.wline(15, 23.4, 128, 23, 8, 0.4), INK.g, 0.7);
    s += T(16, 34, 'Prim: grow one tree, always add the cheapest edge leaving it', k);
    s += T(16, 41, 'Kruskal: sort all edges, add if no cycle  (union-find!)', k);
    for (let i = 0; i < 4; i++) s += P.scribble(16, 150 + R() * 40, 55 + i * 7, R, k, 2.1, 0.42);
    return s;
  },
  slide: () => {
    const k = '#1B2430', teal = '#0F7B8A', { b, r } = INK;
    let s = `<text x="20" y="16" font-family="Spline Sans Mono, monospace" font-size="5" fill="#7A8794">OPERATING SYSTEMS · WS 26/27</text>`;
    s += `<text x="20" y="34" font-family="Schibsted Grotesk, sans-serif" font-weight="750" font-size="15" fill="${k}" letter-spacing="-.3">Round-Robin Scheduling</text><rect x="20" y="40" width="34" height="2.2" fill="${teal}"/>`;
    const bl = (y, html) => `<circle cx="23" cy="${y - 2}" r="1.1" fill="${teal}"/><text x="28" y="${y}" font-family="Schibsted Grotesk, sans-serif" font-size="7.2" fill="${k}">${html}</text>`;
    s += bl(60, 'Every process gets a fixed time quantum q');
    s += bl(73, 'When q expires: preempt, back to the end of the ready queue');
    s += bl(86, 'q too large ≈ FCFS,  <tspan data-hl="#FFE14D">q too small → context-switch overhead</tspan>');
    const blocks = [['P1', 0, 4, '#DCE8F5'], ['P2', 4, 7, '#F6E2D3'], ['P3', 7, 11, '#E0EFD8'], ['P1', 11, 15, '#DCE8F5'], ['P3', 15, 17, '#E0EFD8'], ['P1', 17, 20, '#DCE8F5']];
    blocks.forEach(([n, a, z, c]) => {
      s += `<rect x="${40 + a * 10}" y="108" width="${(z - a) * 10}" height="18" fill="${c}" stroke="#9AA8B5" stroke-width=".4"/><text x="${40 + (a + z) * 5}" y="119.5" text-anchor="middle" font-family="Schibsted Grotesk, sans-serif" font-size="6.5" font-weight="600" fill="${k}">${n}</text>`;
    });
    [0, 4, 7, 11, 15, 17, 20].forEach(t => { s += `<text x="${40 + t * 10}" y="133" text-anchor="middle" font-family="Spline Sans Mono, monospace" font-size="4.6" fill="#5C6A78">${t}</text>`; });
    s += `<text x="20" y="171" font-family="Schibsted Grotesk, sans-serif" font-size="4.6" fill="#8A96A3">Chapter 5 · CPU Scheduling</text><text x="300" y="171" text-anchor="end" font-family="Spline Sans Mono, monospace" font-size="4.6" fill="#8A96A3">14</text>`;
    // annotations
    s += S(P.wcircle(95, 117, 19, 13, 4), b, 0.6);
    s += T(118, 100, 'short job!', b, 7, 'font-weight="600"') + P.arrow(124, 102, 106, 107, b, 0.55, 6, 2);
    s += T(72, 152, 'q = 4 ms', r, 7.5, 'font-weight="700"') + P.arrow(80, 145, 80, 136, r, 0.55, 2, 1);
    s += T(255, 60, 'exam!!', r, 8, 'font-weight="700"') + S(P.wline(254, 63, 282, 62.4, 4), r, 0.6) + S(P.wline(255, 65, 280, 64.7, 9), r, 0.6);
    s += T(232, 120, 'avg wait = ?', b, 7) + T(232, 129, '→ tutorial 6', b, 7);
    return s;
  },
  note: pc => {
    const k = pc.ink, { r, b, g } = INK;
    let s = T(18, 26, 'Exam dates', k, 12, 'font-weight="700"') + T(140, 25, 'WS 26/27', k, 7, 'opacity=".55"');
    s += S(P.wline(17, 30, 70, 29.4, 4, 0.4), INK.p, 0.8);
    const items = [['Algorithms', '12.02. · 10:00 · H1', true], ['Linear Algebra II', '16.02. · 14:00', false], ['OS', '23.02. (open book!)', false], ['Databases', 'project due 31.01.', true], ['Theo CS', '27.02. · oral exam', false]];
    items.forEach(([n, d, done], i) => {
      const y = 48 + i * 15;
      s += S(P.wline(18, y - 5, 23, y - 5.2, i) + P.wline(23, y - 5.2, 23.2, y, i + 1) + P.wline(23.2, y, 18.2, y + 0.2, i + 2) + P.wline(18.2, y + 0.2, 18, y - 5, i + 3), k, 0.45);
      if (done) s += S(`M18.8 ${y - 2.6}L20.6 ${y - 0.6}L24.6 ${y - 7}`, g, 0.7);
      s += T(29, y, i === 2 ? `<tspan data-hl="#FF8DC4">${n} — ${d}</tspan>` : `${n} — <tspan opacity=".75">${d}</tspan>`, k, 7.2, i === 0 || i === 3 ? 'opacity=".55"' : '');
    });
    s += T(30, 140, 'ask about old exams in office hours', b, 6.6) + P.arrow(26, 134, 26, 138, b, 0.45, 2, 0.5);
    return s;
  },
};

// Thumbnail-scale page: title scribble + handwriting lines + optional doodle.
P.scribblePage = (seed, { lines = 18, doodle = false } = {}) => pc => {
  const R = P.rng(seed), k = pc.ink;
  let s = P.scribble(16, 70 + R() * 40, 20, R, k, 3.4, 0.7);
  let y = 34;
  for (let i = 0; i < lines; i++, y += 7) {
    if (doodle && i === 5) {
      s += S(P.wcircle(60, y + 8, 22, 11, seed), INK.b, 0.6) + S(P.wline(100, y, 160, y + 18, seed + 1), INK.b, 0.6) + S(P.wline(100, y + 18, 160, y, seed + 2), INK.b, 0.6);
      y += 28; i += 3; continue;
    }
    const indent = R() < 0.25 ? 26 : 16;
    s += P.scribble(indent, 120 + R() * 75, y, R, R() < 0.12 ? INK.r : k);
  }
  return s;
};

// The demo notebook ("Algorithms & Data Structures").
P.notebook = [
  { paper: 'lined', content: P.content.dijkstra },
  { paper: 'lined', content: P.content.mst },
  { paper: 'lined', content: P.scribblePage(3, { lines: 24 }) },
  { paper: 'lined', content: P.scribblePage(4, { lines: 20, doodle: true }) },
  { paper: 'lined', content: P.scribblePage(5, { lines: 31 }) },
  { paper: 'squared', content: P.scribblePage(6, { lines: 14, doodle: true }) },
  { paper: 'lined', content: P.scribblePage(7, { lines: 26 }) },
  { paper: 'lined', content: P.scribblePage(8, { lines: 9 }) },
  { paper: 'blank', content: P.scribblePage(9, { lines: 0, doodle: true }) },
  { paper: 'lined', content: P.scribblePage(10, { lines: 22 }) },
  { paper: 'lined', content: P.scribblePage(11, { lines: 17, doodle: true }) },
  { paper: 'lined', content: P.scribblePage(12, { lines: 6 }) },
];

/* ---------- library symbols ---------- */
const lum = hex => { const n = parseInt(hex.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
function labelPattern(paper, x, y, w, h, c) {
  let d = '';
  if (paper === 'lined') for (let yy = y + 9; yy < y + h - 3; yy += 6) d += `M${x + 5} ${yy}H${x + w - 5}`;
  if (paper === 'squared') { for (let yy = y + 5; yy < y + h; yy += 5) d += `M${x} ${yy}H${x + w}`; for (let xx = x + 5; xx < x + w; xx += 5) d += `M${xx} ${y}V${y + h}`; }
  if (paper === 'dotted') { let o = ''; for (let yy = y + 5; yy < y + h; yy += 5) for (let xx = x + 5; xx < x + w; xx += 5) o += `<circle cx="${xx}" cy="${yy}" r=".75" fill="${c}"/>`; return o; }
  return d ? `<path d="${d}" stroke="${c}" stroke-width=".8"/>` : '';
}
P.symbol = d => {
  const c = P.covers[d.cover] || d.cover;
  if (d.kind === 'pdf') {
    const fg = lum(c) > 0.6 ? '#1B2018' : '#FFFFFF';
    return `<svg viewBox="0 0 120 160"><rect x="18" y="12" width="94" height="144" rx="6" fill="#E3E6E1"/>
      <path d="M10 4h70l26 26v120a6 6 0 0 1-6 6H10a6 6 0 0 1-6-6V10a6 6 0 0 1 6-6z" fill="#FFFFFF"/>
      <path d="M80 4v20a6 6 0 0 0 6 6h20z" fill="#DADED8"/>
      <rect x="18" y="38" width="44" height="5" rx="2.5" fill="#D3D8D1"/><rect x="18" y="50" width="64" height="4" rx="2" fill="#E2E6E0"/><rect x="18" y="59" width="56" height="4" rx="2" fill="#E2E6E0"/>
      <rect x="18" y="72" width="74" height="40" rx="4" fill="${c}" opacity=".28"/><rect x="18" y="120" width="60" height="4" rx="2" fill="#E2E6E0"/>
      <rect x="16" y="134" width="36" height="15" rx="5" fill="${c}"/><text x="34" y="144.6" text-anchor="middle" font-family="Spline Sans Mono, monospace" font-weight="600" font-size="9" fill="${fg}">PDF</text></svg>`;
  }
  if (d.kind === 'note') {
    const pc = P.papers[d.color || 'white'];
    return `<svg viewBox="0 0 120 160"><g transform="rotate(-3 60 80)">
      <path d="M14 12h90a5 5 0 0 1 5 5v105l-28 28H14a5 5 0 0 1-5-5V17a5 5 0 0 1 5-5z" fill="${pc.bg}"/>
      ${labelPattern(d.paper, 9, 22, 100, 110, pc.rule)}
      ${S('M22 40c4-6 7-6 8 0s4 6 7 0 5-5 7 0 4 5 7 0', P.covers.fjord, 2.2)}${S('M22 58c6-3 12 1 18-1s10-2 16 0', pc.ink, 1.6, 'opacity=".5"')}
      <path d="M109 122H86a5 5 0 0 0-5 5v23z" fill="${c}"/></g></svg>`;
  }
  const clip = 'cv' + ++uid;
  const photo = d.coverImg ? `<clipPath id="${clip}"><rect x="4" y="3" width="106" height="152" rx="8"/></clipPath><image href="${d.coverImg}" x="4" y="3" width="106" height="152" preserveAspectRatio="xMidYMid slice" clip-path="url(#${clip})"/>` : '';
  return `<svg viewBox="0 0 120 160">
    <rect x="12" y="7" width="102" height="150" rx="7" fill="#F2F2EE"/><path d="M110 12v140" stroke="#D9DBD5" stroke-width="1.2"/>
    <rect x="4" y="3" width="106" height="152" rx="8" fill="${c}"/>${photo}
    <path d="M12 3h8v152h-8a8 8 0 0 1-8-8V11a8 8 0 0 1 8-8z" fill="#000" opacity=".16"/><path d="M20 3v152" stroke="#fff" stroke-opacity=".18"/>
    <rect x="90" y="3" width="5" height="152" fill="#000" opacity=".2"/>
    ${photo ? '' : `<rect x="34" y="40" width="46" height="31" rx="4" fill="#FFFFFF" opacity=".94"/>${labelPattern(d.paper, 34, 40, 46, 31, '#B8C4CF')}`}
  </svg>`;
};
P.folderSVG = () => `<svg class="f" viewBox="0 0 40 32"><path d="M2 6a4 4 0 0 1 4-4h8.5a3 3 0 0 1 2.2 1l2.6 3H34a4 4 0 0 1 4 4v16a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4z" fill="var(--folder)"/><rect x="7" y="6.5" width="26" height="12" rx="2" fill="var(--surface)" opacity=".85"/><path d="M2 13a4 4 0 0 1 4-4h28a4 4 0 0 1 4 4v13a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4z" fill="var(--folder-2)"/></svg>`;
P.logo = () => `<svg viewBox="0 0 26 26" aria-hidden="true"><path d="M6 3h11l6 6v13a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 5 22V4.5A1.5 1.5 0 0 1 6.5 3z" fill="var(--text)"/><path d="M17 3v4.5A1.5 1.5 0 0 0 18.5 9H23z" fill="var(--accent)"/><path d="M8.6 16.4c1.3-2.4 2.4-2.4 3 0s1.8 2.4 3 0 2-2.2 3 0" stroke="var(--bg)" stroke-width="1.7" fill="none" stroke-linecap="round"/></svg>`;

// Demo "uploaded" cover: an abstract contour pattern drawn here, so no third-party image is involved.
P.demoCover = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 106 152"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1E3A4C"/><stop offset="1" stop-color="#4E8A6E"/></linearGradient></defs><rect width="106" height="152" fill="url(#g)"/>${
  Array.from({ length: 11 }, (_, i) => `<path d="${P.wcircle(70, 52, 8 + i * 9, 6 + i * 8, 30 + i)}" fill="none" stroke="#fff" stroke-opacity="${0.42 - i * 0.03}" stroke-width="1.1"/>`).join('')
}<circle cx="70" cy="52" r="4" fill="#E3B652"/></svg>`);

/* ---------- library data ---------- */
P.docs = [
  { kind: 'notebook', id: 'ads', name: 'Algorithms & Data Structures', cover: 'fjord', paper: 'lined', pages: 12, edited: '2 h ago', fav: true, path: 'Semester 3' },
  { kind: 'pdf', id: 'pdf', name: 'OS — 05 CPU Scheduling', cover: 'moss', pages: 38, edited: 'Yesterday', path: 'Semester 3' },
  { kind: 'notebook', id: 'la2', name: 'Linear Algebra II', cover: 'ochre', paper: 'squared', pages: 27, edited: 'Yesterday', path: 'Semester 3' },
  { kind: 'note', id: 'note', name: 'Exam dates', cover: 'lilac', paper: 'dotted', color: 'cream', pages: 1, edited: 'Mon', fav: true, path: 'Semester 3' },
  { kind: 'notebook', id: 'db', name: 'Databases', cover: 'graphite', paper: 'dotted', pages: 9, edited: 'Mon', path: 'Semester 3' },
  { kind: 'notebook', id: 'tcs', name: 'Theoretical CS', cover: 'rose', coverImg: P.demoCover, paper: 'blank', pages: 31, edited: '12 Nov', path: 'Semester 3' },
  { kind: 'pdf', id: 'se', name: 'SE Project — Kickoff slides', cover: 'fjord', pages: 22, edited: '10 Nov', path: 'Semester 3' },
  { kind: 'note', id: 'oh', name: 'Office hours 14.11.', cover: 'sage', paper: 'lined', pages: 1, edited: '14 Nov', path: 'Semester 3' },
  { kind: 'notebook', id: 'lab', name: 'Lab journal', cover: 'mist', paper: 'squared', pages: 4, edited: '3 Nov', path: 'Semester 3' },
];
P.kindLabel = d => (d.kind === 'note' ? 'Quick note' : d.kind === 'pdf' ? `PDF · ${d.pages} p` : `${d.pages} pages`);
P.docHref = d => 'editor.html#' + d.id;

P.docCard = (d, i = 0) => `
  <div class="doc" data-i="${i}">
    <a class="cover" href="${P.docHref(d)}" aria-label="Open ${d.name}">${P.symbol(d)}${d.fav ? `<span class="fav">${icon('star-fill')}</span>` : ''}</a>
    <div class="name">${d.name}</div>
    <div class="foot"><span class="sub">${d.edited}</span><button class="icon-btn sm" data-menu="m-doc" aria-label="More">${icon('more')}</button></div>
  </div>`;

P.sidebar = active => {
  const nav = (href, ic, label, key, count = '') => `<a href="${href}" ${active === key ? 'aria-current="page"' : ''}>${icon(ic)}${label}${count ? `<span class="count">${count}</span>` : ''}</a>`;
  const node = (label, d, open, key, kids) => `<a href="library.html" ${active === key ? 'aria-current="page"' : ''} style="--d:${d}"><span class="tw ${open ? 'open' : ''}">${kids ? icon('chev-r') : ''}</span>${icon('folder', 'fi')}${label}</a>`;
  return `
    <a class="brand" href="library.html">${P.logo()}papery</a>
    <nav class="nav">
      ${nav('library.html', 'library', 'Library', 'all', '64')}
      ${nav('recents.html', 'clock', 'Recents', 'recents')}
      ${nav('favourites.html', 'star', 'Favourites', 'favourites', '5')}
      ${nav('trash.html', 'trash', 'Trash', 'trash', '3')}
    </nav>
    <div class="nav-head"><span class="eyebrow">Folders</span><button class="icon-btn sm" aria-label="New folder" data-open="dlg-folder">${icon('plus')}</button></div>
    <nav class="nav tree">
      ${node('Semester 3', 0, true, 'sem3', true)}
      ${node('Exercises', 1, false, 'ex', false)}
      ${node('Exam prep', 1, false, 'exam', false)}
      ${node('Semester 2', 0, false, 'sem2', true)}
      ${node('Personal', 0, false, 'pers', true)}
      ${node('Archive', 0, false, 'arch', true)}
    </nav>
    <div class="side-foot"><nav class="nav">${nav('settings.html', 'settings', 'Settings', 'settings')}</nav></div>`;
};

/* ---------- interactions shared by all screens ---------- */
P.toast = (msg, action = 'Undo') => {
  const host = document.querySelector('.screen');
  host.querySelector('.toast')?.remove();
  // plain text: messages carry user-given names (files, documents)
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg;
  if (action) t.append(Object.assign(document.createElement('button'), { textContent: action }));
  host.append(t);
  t.querySelector('button')?.addEventListener('click', () => t.remove());
  setTimeout(() => t.remove(), 4200);
};

// Position a menu/popover under its trigger, compensating for the frame's CSS scale.
P.placeUnder = (el, trigger, align = 'auto') => {
  el.classList.add('open');
  const par = el.offsetParent || document.body, pr = par.getBoundingClientRect(), tr = trigger.getBoundingClientRect();
  const s = pr.width / par.offsetWidth || 1;
  let left = (tr.left - pr.left) / s, top = (tr.bottom - pr.top) / s + 8;
  if (align === 'center') left = (tr.left + tr.width / 2 - pr.left) / s - el.offsetWidth / 2;
  if (align === 'end' || left + el.offsetWidth > par.offsetWidth - 10) left = (tr.right - pr.left) / s - el.offsetWidth;
  // 'left' / 'right': pinned to that screen edge, so every button on one side opens its menu in the same spot
  if (align === 'left') left = 10;
  if (align === 'right') left = par.offsetWidth - el.offsetWidth - 10;
  if (top + el.offsetHeight > par.offsetHeight - 10) top = (tr.top - pr.top) / s - el.offsetHeight - 8;
  el.style.left = Math.max(10, left) + 'px';
  el.style.top = Math.max(10, top) + 'px';
};
document.addEventListener('click', e => {
  const t = e.target.closest('[data-menu]');
  const openMenus = document.querySelectorAll('.menu.open, .pop.open');
  if (t) {
    e.preventDefault();
    const m = document.getElementById(t.dataset.menu);
    const wasOpen = m.classList.contains('open');
    openMenus.forEach(x => x.classList.remove('open'));
    if (!wasOpen) P.placeUnder(m, t, t.dataset.align);
    return;
  }
  if (!e.target.closest('.menu, .pop')) openMenus.forEach(x => x.classList.remove('open'));
  else if (e.target.closest('.menu > button, .menu > a')) openMenus.forEach(x => x.classList.remove('open'));
  const o = e.target.closest('[data-open]');
  if (o) document.getElementById(o.dataset.open).hidden = false;
  const c = e.target.closest('[data-close]');
  if (c) c.closest('[data-dialog]').hidden = true;
  const dr = e.target.closest('[data-drawer]');
  if (dr) document.querySelector('.lib').classList.toggle('drawer-open');
  const tst = e.target.closest('[data-toast]');
  if (tst) P.toast(tst.dataset.toast);
  // generic single-select groups: <div data-group> <button aria-pressed>
  const g = e.target.closest('[data-group] > button, [data-group] > .paper-opt');
  if (g) { g.parentElement.querySelectorAll(':scope > [aria-pressed]').forEach(b => b.setAttribute('aria-pressed', b === g)); g.parentElement.dispatchEvent(new CustomEvent('pick', { detail: g })); }
  const sw = e.target.closest('.switch');
  if (sw) sw.setAttribute('aria-checked', sw.getAttribute('aria-checked') !== 'true');
});
