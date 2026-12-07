// Notebook document model. A notebook is a doc whose elements are pages and what's on them:
//   page:   { type: 'page', pos, paper, color, w, h, pdf?, pdfPage?, img?, rot? } (w, h in mm; pos sorts the pages;
//           pdf + pdfPage: an imported PDF page under the ink; img: a picture filling the page, e.g. a scan;
//           rot: how far that PDF page or picture is turned clockwise, 0, 90, 180 or 270 degrees)
//   stroke: { type: 'stroke', page, z, tool, style, color, w, pts, closed } (pts: see ink.js encode)
//   image:  { type: 'image', page, z, x, y, w, h, src, crop? }              (src: asset name of this doc;
//           crop: [left, top, right, bottom] of the picture shown, as fractions of it; x, y, w, h frame that part)
//   text:   { type: 'text', page, z, x, y, w, text, pt, color, font }
// Positions are page millimetres from the top left. z orders things on a page (a clock string, so it sorts).
import { between, newId } from '../shared/doc.js';
import { transformFlat } from './ink.js';

// The first page has a fixed id: two devices opening a new notebook offline create the same page, not two.
export const FIRST_PAGE = 'p0';

// Sizes come from stored data: always numbers within paper limits here, so nothing downstream (layout,
// markup, PDFs) ever sees anything else.
const mm = (v, def) => Math.min(2000, Math.max(10, +v || def));
export const pagesOf = els => Object.entries(els)
  .filter(([, e]) => e.type === 'page')
  .map(([id, e]) => ({ id, ...e, w: mm(e.w, 210), h: mm(e.h, 297) }))
  .sort((a, b) => (a.pos < b.pos ? -1 : a.pos > b.pos ? 1 : a.id < b.id ? -1 : 1));

// The positions a page inserted before index `at` of the sorted list goes between. Two devices that
// inserted at the same spot gave their pages the same position; between those there's no room, so
// the new page goes after all pages that share its left neighbour's position.
export function slot(pages, at) {
  const lo = pages[at - 1]?.pos || '';
  let i = at;
  while (lo && i < pages.length && !(pages[i].pos > lo)) i++;
  return [lo, pages[i]?.pos || ''];
}

// Light ink only where dark paper is actually shown: not under an imported PDF page or a picture page.
export const darkPaper = p => !p.pdf && !p.img && p.color === 'dark';

// A new page inserted before index `at` of the sorted page list.
export function newPage(pages, at, fields, id = newId()) {
  return [id, { type: 'page', pos: between(...slot(pages, at)), ...fields }];
}

// Several new pages, in this order, inserted before index `at` (an imported PDF).
export function newPages(pages, at, list) {
  const [start, hi] = slot(pages, at);
  let lo = start;
  return list.map(fields => {
    const pos = between(lo, hi);
    lo = pos;
    return [newId(), { type: 'page', pos, ...fields }];
  });
}

export function firstPage(book) {
  const [w, h] = Array.isArray(book?.size) ? book.size : [148, 210];
  return newPage([], 0, { paper: book?.paper || 'lined', color: book?.color || 'white', w, h }, FIRST_PAGE);
}

// The part of an image that's shown, always a sane [l, t, r, b] (stored values may be anything).
export function cropOf(e) {
  const c = Array.isArray(e.crop) ? e.crop.map(Number) : [];
  if (c.length !== 4 || !c.every(Number.isFinite)) return [0, 0, 1, 1];
  const [l, t, r, b] = c.map(v => Math.min(1, Math.max(0, v)));
  return r - l > 0.001 && b - t > 0.001 ? [l, t, r, b] : [0, 0, 1, 1];
}

export const isItem = e => e.type === 'stroke' || e.type === 'image' || e.type === 'text';

// What's on each page, bottom to top.
export function byPage(els) {
  const out = new Map();
  for (const [id, e] of Object.entries(els)) {
    if (!isItem(e)) continue;
    if (!out.has(e.page)) out.set(e.page, []);
    out.get(e.page).push({ id, ...e });
  }
  for (const list of out.values()) list.sort((a, b) => (a.z < b.z ? -1 : a.z > b.z ? 1 : 0));
  return out;
}

// Fields that move and scale an item: scale `s` around (ox, oy), then shift by (dx, dy). Text keeps its
// width-to-size ratio, so a scaled box wraps the same way.
export function transform(e, t) {
  const { dx = 0, dy = 0, s = 1, ox = 0, oy = 0 } = t;
  const at = (x, y) => ({ x: ox + (x - ox) * s + dx, y: oy + (y - oy) * s + dy });
  if (e.type === 'stroke') return { pts: transformFlat(e.pts, t), w: e.w * s };
  const p = at(e.x, e.y);
  if (e.type === 'image') return { x: p.x, y: p.y, w: e.w * s, h: e.h * s };
  return { x: p.x, y: p.y, w: e.w * s, pt: Math.max(4, Math.round(e.pt * s * 10) / 10) };
}

export const turnOf = p => ((Math.round((+p.rot || 0) / 90) % 4) + 4) % 4 * 90; // stored data: always one of the four

// A page turned 90° clockwise, with what's on it: [[id, fields]] for the page and each item or link (a list of
// { id, ...fields }). Ink, pictures and links turn with the page; a picture's pixels are turned by the caller
// (its crop is turned here). Text stays upright, its box centred where it was turned to; textH(f) → its height.
export function turnPage(p, items, textH) {
  const H = p.h, W2 = p.h, H2 = p.w, at = (x, y) => ({ x: H - y, y: x });
  const rect = (x, y, w, h) => ({ x: H - y - h, y: x, w: h, h: w });
  const ops = [[p.id, { w: W2, h: H2, rot: (turnOf(p) + 90) % 360 }]];
  for (const { id, ...f } of items) {
    if (f.type === 'stroke') {
      const pts = f.pts.slice();
      for (let i = 0; i + 2 < pts.length; i += 3) [pts[i], pts[i + 1]] = [Math.round(H * 100) - f.pts[i + 1], f.pts[i]];
      ops.push([id, { pts }]);
    } else if (f.type === 'image') {
      const [l, t, r, b] = cropOf(f);
      ops.push([id, { ...rect(f.x, f.y, f.w, f.h), ...(f.crop ? { crop: [1 - b, l, 1 - t, r] } : {}) }]);
    } else if (f.type === 'link') ops.push([id, rect(f.x, f.y, f.w, f.h)]);
    else if (f.type === 'text') {
      const h = textH({ id, ...f }), w = Math.min(f.w, W2), c = at(f.x + f.w / 2, f.y + h / 2);
      ops.push([id, { x: Math.max(0, Math.min(W2 - w, c.x - w / 2)), y: Math.max(0, Math.min(H2 - h, c.y - h / 2)), ...(w !== f.w ? { w } : {}) }]);
    }
  }
  return ops;
}

// Copies of items for a page (paste, duplicate): new ids, stacked on top in their old order.
export function copies(items, page, t, nextZ) {
  return [...items].sort((a, b) => (a.z < b.z ? -1 : 1)).map(({ id, ...e }) => [newId(), { ...e, ...transform(e, t), page, z: nextZ() }]);
}

// Undo and redo for one editing session. Every change goes through do(); it remembers the previous
// value of each field it sets, so undo works on whatever changed, also after other devices' edits.
export class History {
  constructor(doc, limit = 200) {
    Object.assign(this, { doc, limit, undos: [], redos: [] });
  }

  async do(list) {
    if (!list.length) return;
    const fwd = [], inv = [];
    for (const [id, set] of list) {
      const prev = this.doc.fields(id);
      // A new element is taken back by deleting it, and redoing that has to bring it back.
      if (!prev) { inv.unshift([id, { del: true }]); fwd.push([id, { ...set, del: set.del ?? false }]); continue; }
      // Anything else gets its old values back; null means the field wasn't set (and del: null is alive).
      inv.unshift([id, Object.fromEntries(Object.keys(set).map(k => [k, Object.hasOwn(prev, k) ? prev[k] : null]))]);
      fwd.push([id, set]);
    }
    this.undos.push({ fwd, inv });
    if (this.undos.length > this.limit) this.undos.shift();
    this.redos = [];
    await this.doc.change(list);
  }

  get canUndo() { return this.undos.length > 0; }
  get canRedo() { return this.redos.length > 0; }

  async undo() {
    const e = this.undos.pop();
    if (!e) return false;
    this.redos.push(e);
    await this.doc.change(e.inv);
    return true;
  }

  async redo() {
    const e = this.redos.pop();
    if (!e) return false;
    this.undos.push(e);
    await this.doc.change(e.fwd);
    return true;
  }
}

// A text box's lines, as the editor's box wraps them (white-space: pre-wrap; overflow-wrap: anywhere):
// at spaces, and a word wider than the box breaks between letters. measure(str) → its width, like `width`.
export function wrapText(text, width, measure) {
  const lines = [];
  // (Windows line breaks and tabs, as pasted from other apps: plain breaks and spaces, like the box shows them)
  for (const para of String(text || '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n')) {
    let cur = '';
    for (const word of para.split(/(\s+)/)) {
      if (!word) continue;
      if (cur.trim() && measure((cur + word).trimEnd()) > width) { lines.push(cur.trimEnd()); cur = word.trimStart(); } else cur += word;
      // a word too wide for a line of its own: as many letters per line as fit (at least one)
      for (let ch = [...cur.trimEnd()]; ch.length > 1 && measure(ch.join('')) > width; ch = [...cur.trimEnd()]) {
        let n = 1;
        while (n < ch.length - 1 && measure(ch.slice(0, n + 1).join('')) <= width) n++;
        lines.push(ch.slice(0, n).join(''));
        cur = cur.slice(ch.slice(0, n).join('').length);
      }
    }
    lines.push(cur);
  }
  return lines;
}
