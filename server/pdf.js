// Builds a notebook's PDF with pdf-lib: paper, imported PDF pages (embedded as they are, so they stay
// sharp), ink as vector paths from the same geometry the editor draws with, images and text boxes.
import fs from 'node:fs/promises';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, BlendMode, degrees, LineCapStyle, PDFName, PDFString, rgb, pushGraphicsState, popGraphicsState, rectangle, clip, endPath } from 'pdf-lib';
import { pagesOf, byPage, firstPage, cropOf, wrapText, turnOf, darkPaper } from '../web/assets/notebook.js';
import { strokeShape, SvgPath, decode, inkOn, rgbOf } from '../web/assets/ink.js';
import { PAPER_COLORS } from '../web/assets/libmodel.js';

const PT = 72 / 25.4; // PDF points per mm
// Stored fields come from clients: anything odd is clamped here, so one bad element can't stall the
// server (a 10 km page with dotted paper) or make every later PDF of the notebook fail.
const num = (v, lo, hi, def) => (Number.isFinite(+v) && v !== null && v !== '' ? Math.min(hi, Math.max(lo, +v)) : def);
const sanePage = p => ({ ...p, w: num(p.w, 10, 2000, 210), h: num(p.h, 10, 2000, 297), pdfPage: num(p.pdfPage, 0, 1e5, 0) });

const color = css => { const c = rgbOf(css); return c ? rgb(...c) : rgb(0.12, 0.13, 0.15); };

// Paper patterns, as in the editor (symbols.js pageSVG): all sizes in mm.
function drawPaper(page, p, dots) {
  const pc = PAPER_COLORS[p.color] || PAPER_COLORS.white, H = p.h;
  const line = (x0, y0, x1, y1, w, opacity = 1) => page.drawLine({ start: { x: x0 * PT, y: (H - y0) * PT }, end: { x: x1 * PT, y: (H - y1) * PT }, thickness: w * PT, color: color(pc.rule), opacity });
  page.drawRectangle({ x: 0, y: 0, width: p.w * PT, height: p.h * PT, color: color(pc.bg) });
  if (p.paper === 'lined') for (let y = 28; y < p.h - 8; y += 7) line(0, y, p.w, y, 0.25);
  if (p.paper === 'squared') {
    for (let y = 5; y < p.h; y += 5) line(0, y, p.w, y, 0.18, 0.85);
    for (let x = 5; x < p.w; x += 5) line(x, 0, x, p.h, 0.18, 0.85);
  }
  // Dotted: one row of dots drawn once and placed for every row, so a big page stays a few hundred
  // operations instead of one circle each (160 000 on the largest page).
  if (p.paper === 'dotted') for (let y = 2.5; y < p.h; y += 5) page.drawPage(dots, { x: 0, y: (H - y - 2.5) * PT });
}

// One 5 mm high row of dots across a page p.w wide, as an embedded page (a PDF form XObject).
async function dotRow(pdf, p) {
  const pc = PAPER_COLORS[p.color] || PAPER_COLORS.white, row = await PDFDocument.create();
  const page = row.addPage([p.w * PT, 5 * PT]);
  for (let x = 2.5; x < p.w; x += 5) page.drawCircle({ x: x * PT, y: 2.5 * PT, size: 0.38 * PT, color: color(pc.rule) });
  return pdf.embedPage(page);
}

function drawStroke(page, f, H, dark) {
  const shape = strokeShape(decode(f.pts), { tool: f.tool, style: f.style, w: f.w, closed: !!f.closed }, SvgPath);
  const c = color(inkOn(f.color, dark)), marker = f.tool === 'marker';
  const common = { x: 0, y: H * PT, scale: PT, ...(marker ? { blendMode: dark ? BlendMode.Screen : BlendMode.Multiply } : {}) };
  const opacity = marker ? (dark ? 0.4 : 0.5) : 1;
  if (shape.fill) page.drawSvgPath(shape.fill.toString(), { ...common, color: c, opacity });
  if (shape.line) page.drawSvgPath(shape.line.toString(), { ...common, borderColor: c, borderWidth: shape.width, borderOpacity: opacity, borderLineCap: LineCapStyle.Round });
}

// Text boxes, in the editor's own fonts (made plain TrueType in server/fonts/), wrapped like the
// editor does (wrapText), so the PDF breaks lines where the page does. Characters a font lacks come from the
// fallbacks in turn, as a browser falls back to other fonts: DejaVu Sans (Greek, Cyrillic, maths, arrows…),
// Droid Sans Fallback (Chinese, Japanese, Korean), Noto Emoji (emoji, in black and white: pdf-lib can't
// embed colour glyphs). Only what none has becomes "?".
const FONT_FILES = {
  sans: 'schibsted-grotesk.ttf', hand: 'caveat.ttf', mono: 'spline-sans-mono.ttf',
  fallback: 'dejavu-sans.ttf', cjk: 'droid-sans-fallback.ttf', emoji: 'noto-emoji.ttf',
};
const MAIN = ['sans', 'hand', 'mono'], FALLBACKS = ['fallback', 'cjk', 'emoji'];
// Joiners, variation selectors and skin tones only change how the emoji before them looks. Without text shaping
// they'd be drawn as glyphs of their own (or "?"), so they're left out.
const MODIFIER = /^[\u200b-\u200d\ufe00-\ufe0f\u{1f3fb}-\u{1f3ff}]$/u;
const faces = new Map(); // read once per process, and only when first needed: key -> Promise<{ bytes, chars }>
function face(k) {
  if (!faces.has(k)) {
    faces.set(k, fs.readFile(new URL(`./fonts/${FONT_FILES[k]}`, import.meta.url)).then(bytes => ({ bytes, chars: new Set(fontkit.create(bytes).characterSet) })));
  }
  return faces.get(k);
}

function drawText(page, f, H, dark, main, fallbacks) {
  const size = f.pt * 0.3528 * PT * (f.font === 'hand' ? 1.3 : 1); // pt on paper; hand is drawn larger, as in the editor
  const pad = { x: 0.3 * size, y: 0.2 * size }, width = f.w * PT - 2 * pad.x, lh = size * 1.3;
  // A string as runs of one font each.
  const runs = str => {
    const out = [];
    for (let ch of str) {
      if (MODIFIER.test(ch)) continue;
      const cp = ch.codePointAt(0);
      let font = main.chars.has(cp) ? main : fallbacks.find(fb => fb.chars.has(cp));
      if (!font) { font = main; ch = /\s/.test(ch) ? ' ' : '?'; } // a thin or no-break space the font lacks is still a space
      if (out.at(-1)?.font === font) out.at(-1).text += ch; else out.push({ font, text: ch });
    }
    return out;
  };
  const widthOf = str => runs(str).reduce((w, r) => w + r.font.pdf.widthOfTextAtSize(r.text, size), 0);
  const lines = wrapText(f.text, width, widthOf);
  const c = color(inkOn(f.color, dark));
  lines.forEach((ln, i) => {
    let x = f.x * PT + pad.x;
    const y = (H - f.y) * PT - pad.y - size * 0.95 - i * lh;
    for (const r of runs(ln)) {
      page.drawText(r.text, { x, y, size, font: r.font.pdf, color: c });
      x += r.font.pdf.widthOfTextAtSize(r.text, size);
    }
  });
}

// The part of a source page a viewer shows (its crop box, inside the media box), as pdf.js does in the editor.
function shownBox(sp) {
  const m = sp.getMediaBox(), c = sp.getCropBox();
  const left = Math.max(m.x, c.x), bottom = Math.max(m.y, c.y), right = Math.min(m.x + m.width, c.x + c.width), top = Math.min(m.y + m.height, c.y + c.height);
  return right > left && top > bottom ? { left, bottom, right, top } : undefined;
}
// Where something drawn upright goes so it fills a W × H page turned `turn` degrees clockwise (an embedded
// page's own /Rotate, which viewers and pdf.js apply, plus the page's turn in Papery): sides swap at 90 and 270.
function placed(turn, W, H) {
  turn = ((turn % 360) + 360) % 360;
  if (turn === 90) return { x: 0, y: H, width: H, height: W, rotate: degrees(-90) };
  if (turn === 180) return { x: W, y: H, width: W, height: H, rotate: degrees(180) };
  if (turn === 270) return { x: W, y: 0, width: H, height: W, rotate: degrees(90) };
  return { x: 0, y: 0, width: W, height: H };
}

// els: the notebook's live elements. readAsset(name) → bytes. Options: only these page ids, paper on/off.
export async function buildPdf({ els, readAsset, book, only = null, paper = true, title = '' }) {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(title);
  pdf.setCreator('Papery');
  let pages = pagesOf(els);
  if (!pages.length) { const [id, f] = firstPage(book); pages = [{ id, ...f }]; } // never opened yet: one blank page
  pages = pages.map(sanePage);
  if (only) pages = pages.filter(p => only.has(p.id));
  if (!pages.length) throw Object.assign(new Error('no such pages'), { status: 400 });
  const items = byPage(els), sources = new Map(), images = new Map(), fonts = new Map();
  // PNG and JPEG only: the editor converts other formats before upload.
  const image = src => {
    if (!images.has(src)) {
      images.set(src, (async () => {
        const bytes = await readAsset(String(src));
        return src.endsWith('.png') ? pdf.embedPng(bytes) : src.endsWith('.jpg') ? pdf.embedJpg(bytes) : null;
      })().catch(() => null));
    }
    return images.get(src);
  };
  // Embedded when first used, and only the characters used (subset).
  const font = k => {
    if (!fonts.has(k)) fonts.set(k, face(k).then(async ({ bytes, chars }) => ({ chars, pdf: await pdf.embedFont(bytes, { subset: true }) })));
    return fonts.get(k);
  };
  // The text's font, and of the fallbacks only those it needs: a fallback is embedded only when it has a character
  // the fonts before it lack (the CJK font is 3.5 MB; read once, but only the used glyphs go into the PDF).
  const fontsFor = async text => {
    const main = await font(MAIN.includes(text.font) ? text.font : 'sans');
    let missing = [...String(text.text)].filter(ch => !MODIFIER.test(ch) && !/\s/.test(ch)).map(ch => ch.codePointAt(0)).filter(cp => !main.chars.has(cp));
    const used = [];
    for (const k of FALLBACKS) {
      if (!missing.length) break;
      const { chars } = await face(k);
      if (!missing.some(cp => chars.has(cp))) continue;
      used.push(await font(k));
      missing = missing.filter(cp => !chars.has(cp));
    }
    return [main, used];
  };

  const rows = new Map(); // `${width}|${color}` -> dot row, for dotted paper
  const dotsFor = p => {
    const k = `${p.w}|${p.color}`;
    if (!rows.has(k)) rows.set(k, dotRow(pdf, p));
    return rows.get(k);
  };

  const made = new Map(); // page id -> pdf-lib page, for links between pages
  for (const p of pages) {
    const page = pdf.addPage([p.w * PT, p.h * PT]);
    made.set(p.id, page);
    // As in the editor (darkPaper), and not when the paper is left out: the page is white then.
    const dark = paper && darkPaper(p);
    if (p.pdf) {
      // An imported PDF page: embedded whole, scaled onto the page.
      if (!sources.has(p.pdf)) sources.set(p.pdf, Promise.resolve().then(() => readAsset(p.pdf)).then(b => PDFDocument.load(b, { ignoreEncryption: true })).catch(() => null));
      const src = await sources.get(p.pdf), sp = src?.getPages()[p.pdfPage];
      // A page with nothing on it has no contents to embed (pdf-lib refuses); it stays blank then.
      if (sp?.node.Contents()) page.drawPage(await pdf.embedPage(sp, shownBox(sp)), placed(sp.getRotation().angle + turnOf(p), p.w * PT, p.h * PT));
    } else if (p.img) {
      // A picture page (a scan or a photo) fills the page.
      const img = await image(p.img);
      if (img) page.drawImage(img, placed(turnOf(p), p.w * PT, p.h * PT));
    } else if (paper) drawPaper(page, p, p.paper === 'dotted' ? await dotsFor(p) : null);
    for (const f of items.get(p.id) || []) {
      if (f.type === 'stroke' && Array.isArray(f.pts)) drawStroke(page, { ...f, w: num(f.w, 0.01, 50, 0.5), pts: f.pts.map(v => num(v, -1e7, 1e7, 0)) }, p.h, dark);
      if (f.type === 'text' && f.text) drawText(page, { ...f, x: num(f.x, -1e4, 1e4, 0), y: num(f.y, -1e4, 1e4, 0), w: num(f.w, 1, 1e4, 50), pt: num(f.pt, 1, 400, 12) }, p.h, dark, ...(await fontsFor(f)));
      if (f.type === 'image') {
        const img = await image(f.src);
        const [x, y, w, h] = [num(f.x, -1e4, 1e4, 0), num(f.y, -1e4, 1e4, 0), num(f.w, 0.1, 1e4, 10), num(f.h, 0.1, 1e4, 10)];
        if (!img) continue;
        // Cropped: the whole picture is placed so its shown part fills the frame, and clipped to the frame.
        const [l, t, r, b] = cropOf(f), fw = w / (r - l), fh = h / (b - t);
        page.pushOperators(pushGraphicsState(), rectangle(x * PT, (p.h - y - h) * PT, w * PT, h * PT), clip(), endPath());
        page.drawImage(img, { x: (x - l * fw) * PT, y: (p.h - y - h - (1 - b) * fh) * PT, width: fw * PT, height: fh * PT });
        page.pushOperators(popGraphicsState());
      }
    }
  }
  addLinks(pdf, els, pages, made);
  return pdf.save();
}

// Links stay links: to a page of this PDF, or to a web address. Links to other notebooks have no target here.
function addLinks(pdf, els, pages, made) {
  const ctx = pdf.context;
  for (const f of Object.values(els)) {
    if (f.type !== 'link' || !made.has(f.page) || typeof f.to !== 'string') continue;
    const p = pages.find(x => x.id === f.page), [kind, ...rest] = f.to.split(':'), v = rest.join(':');
    const target = kind === 'page' ? made.get(v) : null;
    const url = kind === 'web' && /^https?:\/\/[^\s]+$/i.test(v) ? v : null;
    if (!target && !url) continue;
    const [x, y, w, h] = [num(f.x, -1e4, 1e4, 0), num(f.y, -1e4, 1e4, 0), num(f.w, 0, 1e4, 0), num(f.h, 0, 1e4, 0)];
    const annot = ctx.obj({
      Type: 'Annot', Subtype: 'Link', Border: [0, 0, 0],
      Rect: [x * PT, (p.h - y - h) * PT, (x + w) * PT, (p.h - y) * PT],
      ...(target ? { Dest: [target.ref, PDFName.of('Fit')] } : { A: { S: 'URI', URI: PDFString.of(url) } }),
    });
    made.get(f.page).node.addAnnot(ctx.register(annot));
  }
}
