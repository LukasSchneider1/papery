// The editor: one notebook, its pages, and everything written on them. Pages and items are elements of the
// notebook's document (see notebook.js). This file draws them and turns pointer input back into changes;
// every change goes through History, so it can be undone, and through Sync, so it's saved at once.
import { Sync } from './sync.js';
import { t } from './i18n.js';
import { $, esc, icon, toast, openMenu, closeMenus, sheet, ask, look, setLook } from './ui.js';
import * as Ink from './ink.js';
import * as N from './notebook.js';
import * as Tools from './tools.js';
import { pageSVG } from './symbols.js';
import { openPdf, pageSizes, drawPage, pdfOutline } from './pdfdoc.js';
import { openOverview } from './overview.js';
import { convex, flatSize, warp, documentLook, findSheet } from './scan.js';
import { cleanName, trash, restore, inTrash, PAPERS, PAPER_COLORS } from './libmodel.js';
import { newId, ID, between } from '../shared/doc.js';

const { st } = Tools;
const MAX_PX = 16e6; // iPad Safari won't make canvases bigger than this
const HOLD_MS = 500; // hold the pen still this long to snap a stroke into a shape
const PULL = 180; // px of extra scrolling at the end that adds a page
const dpr = () => Math.min(3, devicePixelRatio || 1);
const now = () => performance.now();

/* ---------- open the notebook ---------- */
const bookId = new URLSearchParams(location.search).get('doc') || '';
const sync = await Sync.start();
const lib = await sync.open('library');
if (ID.test(bookId) && !lib.els[bookId]) await lib.pull(); // first visit on this device: the library may still be on its way
const book = () => lib.els[bookId];
if (!ID.test(bookId) || !book()) await gone(t('notFound'));
const doc = await sync.open(bookId);
const history = new N.History(doc);
// A new notebook gets its first page here (or the pages of the PDF it was made from, see the library's
// Import PDF). Ask the server first, so an existing notebook's page isn't recreated.
const params = new URLSearchParams(location.search);
if (!N.pagesOf(doc.els).length) {
  await doc.pull();
  const src = params.get('import');
  if (!N.pagesOf(doc.els).length && !doc.gone) {
    const pdf = src && /^[0-9a-f]{64}\.pdf$/.test(src) ? await pdfSource(src).then(openPdf).catch(() => null) : null;
    const list = pdf && (await pdfPages(src, pdf).catch(() => null));
    if (src && !list) setTimeout(() => toast(t('pdfUnreadable')), 300); // a blank page instead
    const made = list ? N.newPages([], 0, list) : [N.firstPage(book())];
    await doc.change([...made, ...(list ? await outlineOps(pdf, made) : [])]);
  }
}
if (params.has('import')) window.history.replaceState(null, '', `editor.html?doc=${encodeURIComponent(bookId)}`); // (`history` below is the undo history)
lib.change(bookId, { opened: Date.now() });

// The editor's own elements stay, hidden under the message: listeners that still run (save state, library
// and notebook changes) keep finding what they update, instead of throwing.
async function gone(msg) {
  if (!$('ed').querySelector('.ed-gone')) {
    for (const el of $('ed').children) el.hidden = true;
    $('ed').insertAdjacentHTML('beforeend', `<div class="ed-gone"><div class="empty-inner"><h2>${esc(msg)}</h2><a class="btn" href="${esc(libHref())}">${icon('back')}${esc(t('library'))}</a></div></div>`);
  }
  return new Promise(() => {}); // stop here
}

// Home goes back to the library view the notebook was opened from (its folder, a search, Recents…), which
// the library keeps for this browser tab; a notebook opened some other way goes back to its own folder.
function libHref() {
  let back = null;
  try { back = sessionStorage.getItem('papery-back'); } catch { /* blocked */ }
  if (back?.startsWith('#/')) return `./${back}`;
  const parent = lib.els[book()?.parent];
  return parent && !parent.trashed ? `./#/f/${encodeURIComponent(book().parent)}` : './';
}

/* ---------- chrome ---------- */
const title = () => book()?.name || t('untitled');
// Tabs: the notebooks opened on this device stay in the top row until closed (per device and account).
const PANE = new URLSearchParams(location.search).has('pane'); // this editor is the right half of a split view
if (PANE) $('ed').classList.add('pane');
const TABS = `papery-tabs-${sync.me.name}`;
let tabs = (() => { try { return JSON.parse(localStorage.getItem(TABS)) || []; } catch { return []; } })().filter(id => typeof id === 'string');
if (!tabs.includes(bookId) && !PANE) tabs.push(bookId);
if (tabs.length > 12) tabs = tabs.filter(id => id === bookId || tabs.indexOf(id) >= tabs.length - 12); // the oldest go
const saveTabs = () => { try { localStorage.setItem(TABS, JSON.stringify(tabs)); } catch { /* storage blocked */ } };
saveTabs();
const openable = id => lib.els[id]?.type === 'notebook' && !lib.els[id].trashed;
function renderTabs() {
  const x = id => `<button class="tab-x" data-close="${esc(id)}" aria-label="${esc(t('closeTab'))}">${icon('x')}</button>`;
  $('tabs').innerHTML = tabs.filter(id => id === bookId || openable(id)).map(id => (id === bookId
    ? `<div class="tab" role="tab" aria-selected="true" id="tab" data-menu tabindex="0"><span class="tab-name" id="title">${esc(title())}</span>${icon('chev-d', 'tab-chev')}${x(id)}</div>`
    : `<a class="tab" role="tab" aria-selected="false" href="editor.html?doc=${encodeURIComponent(id)}"><span class="tab-name">${esc(lib.els[id].name || t('untitled'))}</span>${x(id)}</a>`)).join('');
  requestAnimationFrame(() => $('tab')?.scrollIntoView({ inline: 'nearest', block: 'nearest' }));
}
function closeTab(id) {
  const i = tabs.indexOf(id);
  tabs = tabs.filter(x => x !== id);
  saveTabs();
  if (id !== bookId) return renderTabs();
  // Closing the open notebook: its neighbour opens, or the library when it was the last one.
  const next = tabs.filter(openable)[Math.min(i, tabs.length - 1)] || tabs.filter(openable).at(-1);
  location.href = next ? `editor.html?doc=${encodeURIComponent(next)}` : './';
}
function chrome() {
  renderTabs();
  document.title = `${title()} · Papery`;
  if (!PANE) $('home').href = libHref();
}
chrome();
$('tabAdd').setAttribute('aria-label', t('openInTab'));
$('tabAdd').title = t('openInTab');
$('tabAdd').addEventListener('click', e => {
  const recent = Object.entries(lib.els).filter(([id]) => openable(id) && !tabs.includes(id))
    .sort((a, b) => Math.max(b[1].opened || 0, b[1].edited || 0) - Math.max(a[1].opened || 0, a[1].edited || 0)).slice(0, 8);
  menu(e.currentTarget, `<div class="menu-label eyebrow">${esc(t('recents'))}</div>${recent.length
    ? recent.map(([id, b]) => `<a href="editor.html?doc=${encodeURIComponent(id)}">${icon(b.kind === 'note' ? 'note' : 'notebook')}${esc(b.name || t('untitled'))}</a>`).join('')
    : `<p class="menu-empty">${esc(t('allOpen'))}</p>`}<div class="sep"></div><a href="${esc(libHref())}">${icon('library')}${esc(t('library'))}</a>`);
});
for (const [id, key] of [['splitBtn', 'splitView'], ['outlineBtn', 'outlineAndBookmarks'], ['readBtn', 'readOnly'], ['pagesBtn', 'pagesTitle'], ['home', 'library'], ['undo', 'undo'], ['redo', 'redo'], ['moreBtn', 'more'], ['zoomIn', 'zoomIn'], ['zoomOut', 'zoomOut'], ['prev', 'prevPage'], ['next', 'nextPage'], ['zoomLbl', 'zoomReset'], ['shareBtn', 'export']]) {
  $(id).setAttribute('aria-label', t(key));
  $(id).title = t(key);
}
$('tools').setAttribute('aria-label', t('tools'));
$('dock').setAttribute('aria-label', t('toolOptions'));
sync.onStatus((s, n) => {
  $('saveState').dataset.s = s;
  $('saveState').textContent = s === 'offline' ? (n ? t('offline', { n }) : t('offlineNone')) : s === 'full' ? t('full', { n }) : t(s);
});
// Moved to the trash on another device (or its folder was): you can keep writing (it's still a notebook,
// as when opened from the trash), but you're told, with a way back.
let wasTrashed = !!book() && inTrash(lib.els, bookId), leaving = false; // (leaving: trashed here, on the way out)
lib.on(() => {
  if (!book()) return gone(t('deletedElsewhere'));
  const trashed = inTrash(lib.els, bookId);
  if (trashed && !wasTrashed && !leaving) toast(t('trashedElsewhere'), t('restore'), () => lib.change(restore(lib.els, bookId)));
  wasTrashed = trashed;
  if (split && !openable(split.id)) setSplit(null);
  chrome();
});

const fingerDraws = () => !!look().finger;
const applyLook = () => {
  $('ed').classList.toggle('flow-h', look().flow === 'h');
  $('ed').classList.toggle('finger', fingerDraws());
};
applyLook();

/* ---------- the model, indexed for drawing ---------- */
let pages = []; // sorted page list: { id, pos, paper, color, w, h }
const items = new Map(); // page id -> Map(item id -> fields)
const where = new Map(); // item id -> page id
const nodes = new Map(); // page id -> { el, canvas, p, visible }
const byEl = new WeakMap(); // page element -> node

function indexAll() {
  items.clear(); where.clear();
  for (const [id, f] of Object.entries(doc.els)) if (N.isItem(f)) put(id, doc.fields(id));
}
function put(id, f) {
  if (!items.has(f.page)) items.set(f.page, new Map());
  items.get(f.page).set(id, f);
  where.set(id, f.page);
}
// Updates the index for changed elements; returns whether the page list changed.
function indexIds(ids) {
  let pagesChanged = false;
  for (const id of ids) {
    const f = doc.fields(id), old = where.get(id);
    if (old) { items.get(old)?.delete(id); where.delete(id); invalidate(old); }
    if (f?.type === 'page' || nodes.has(id)) pagesChanged = true;
    if (f && !f.del && N.isItem(f)) { put(id, f); invalidate(f.page); }
    if (f?.type === 'link') { for (const n of nodes.values()) if (n.el.querySelector(`.plink[data-id="${id}"]`)) invalidateText(n.p.id); invalidateText(f.page); }
  }
  return pagesChanged;
}
const pageItems = pid => [...(items.get(pid) || [])].sort((a, b) => (a[1].z < b[1].z ? -1 : a[1].z > b[1].z ? 1 : 0));

doc.on((remote, ids) => {
  if (doc.gone) return gone(t('deletedElsewhere'));
  if (!ids) { indexAll(); syncPages(); for (const id of nodes.keys()) invalidate(id); }
  else if (indexIds(ids)) syncPages();
  if (remote && sel && ids && sel.ids.some(id => ids.has(id))) clearSel(); // someone else changed what's selected
  syncUndo();
});

/* ---------- pages ---------- */
const pullTile = document.createElement('div');
pullTile.className = 'pull-add';
pullTile.innerHTML = `<span class="pull-ring">${icon('plus')}</span><span class="pull-lbl"></span>`;

// Vertical flow: pages near the view get canvases, the rest give their pixels back. (The horizontal flow
// decides that itself: the shown page and its two neighbours.)
const io = new IntersectionObserver(entries => {
  if (paged()) return;
  for (const e of entries) {
    const node = byEl.get(e.target);
    if (!node) continue;
    node.visible = e.isIntersecting;
    if (node.visible) { fit(node); invalidate(node.p.id); } else release(node);
  }
}, { root: $('scroll'), rootMargin: '60% 60%' });

function syncPages() {
  pages = N.pagesOf(doc.els);
  const keep = new Set(pages.map(p => p.id));
  for (const [id, node] of nodes) {
    if (keep.has(id)) continue;
    // A page that goes (deleted, undone, or on another device) takes its text box selection and typing with it,
    // or Delete and ⌘D would act on a box that's no longer anywhere.
    if (editing && node.el.contains(editing)) { editing.querySelector('.tb-text').contentEditable = 'false'; editing = null; }
    if (selT && node.el.contains(selT)) deselectT();
    io.unobserve(node.el); node.el.remove(); nodes.delete(id);
  }
  let prev = null;
  pages.forEach((p, i) => {
    let node = nodes.get(p.id);
    if (!node) {
      const el = document.createElement('div');
      el.className = 'page';
      el.innerHTML = `<svg></svg><canvas class="ink"></canvas><span class="bm-ribbon" hidden></span><span class="pg-no"></span>`;
      node = { el, canvas: el.querySelector('canvas'), p: null, visible: false };
      nodes.set(p.id, node); byEl.set(el, node);
      io.observe(el);
    }
    const look = `${p.paper}|${p.color}|${p.w}|${p.h}|${p.pdf || ''}|${p.pdfPage ?? ''}|${p.img || ''}|${N.turnOf(p)}`;
    if (look !== node.look) {
      node.look = look;
      node.el.style.setProperty('--ar', `${p.w} / ${p.h}`);
      node.el.classList.toggle('landscape', p.w > p.h);
      node.el.toggleAttribute('data-paper-dark', N.darkPaper(p));
      node.el.firstElementChild.outerHTML = pageSVG(p);
      node.el.querySelector('canvas.pdfbg')?.remove();
      node.bg = null;
      if (p.pdf) { node.bg = document.createElement('canvas'); node.bg.className = 'pdfbg'; node.canvas.before(node.bg); }
      invalidate(p.id);
    }
    node.p = p;
    node.el.dataset.id = p.id;
    node.el.querySelector('.bm-ribbon').hidden = !p.bm;
    node.el.querySelector('.pg-no').textContent = i + 1;
    const want = prev ? prev.nextSibling : $('pages').firstChild;
    if (node.el !== want) $('pages').insertBefore(node.el, want);
    prev = node.el;
    invalidateText(p.id);
  });
  $('pages').append(pullTile);
  if (paged()) {
    // The shown page was deleted (here or elsewhere): its neighbour takes over.
    const i = pages.findIndex(p => p.id === curId);
    curIdx = i >= 0 ? i : Math.min(curIdx, pages.length - 1);
    curId = pages[curIdx]?.id;
    layoutPaged();
  }
  updatePill();
}

// Canvas resolution follows the page's size at 100 % (zoomed in, the detail layer below adds sharpness);
// pages far off screen give their pixels back.
function fit(node) {
  const w = node.el.clientWidth, h = node.el.clientHeight;
  if (!w || !h) return false;
  const s = Math.min(dpr(), Math.sqrt(MAX_PX / (w * h))), W = Math.round(w * s), H = Math.round(h * s);
  if (node.canvas.width === W && node.canvas.height === H) return false;
  node.canvas.width = W; node.canvas.height = H;
  return true;
}
const release = node => {
  node.canvas.width = node.canvas.height = 0;
  dropDetail(node);
  if (node.bg) { node.bgTask?.cancel(); node.bg.width = node.bg.height = 0; node.bgKey = ''; }
};
function refit() {
  if (paged()) layoutPaged();
  camera();
  for (const node of nodes.values()) if (node.visible && fit(node)) invalidate(node.p.id);
}
new ResizeObserver(() => { clearTimeout(refit.t); refit.t = setTimeout(refit, 120); }).observe($('scroll'));

/* ---------- drawing pages ---------- */
const dirty = new Set(), dirtyText = new Set();
let frame = 0;
const versions = new Map(); // page id -> counter, bumped whenever the page needs drawing again (thumbnails use it)
function invalidate(pid) { dirty.add(pid); versions.set(pid, (versions.get(pid) || 0) + 1); schedule(); }
function invalidateText(pid) { dirtyText.add(pid); schedule(); }
const schedule = () => { if (!frame) frame = requestAnimationFrame(flush); };
function flush() {
  frame = 0;
  for (const pid of dirty) { renderPage(pid); dirtyText.add(pid); }
  dirty.clear();
  for (const pid of dirtyText) renderTexts(pid);
  dirtyText.clear();
  if (sel?.stale) drawSel();
}

// Decoded points and Path2Ds are cached per stored point list: a changed stroke has a new list.
const decoded = new WeakMap(), shapes = new WeakMap();
function ptsOf(f) {
  let d = decoded.get(f.pts);
  if (!d) { const pts = Ink.decode(f.pts); d = { pts, box: Ink.bbox(pts, f.w) }; decoded.set(f.pts, d); }
  return d;
}
function shapeOf(f) {
  const key = `${f.tool}|${f.style}|${f.w}|${f.closed}`;
  let s = shapes.get(f.pts);
  if (!s || s.key !== key) { s = { key, shape: Ink.strokeShape(ptsOf(f).pts, { tool: f.tool, style: f.style, w: f.w, closed: !!f.closed }) }; shapes.set(f.pts, s); }
  return s.shape;
}
const boxOf = f => (f.type === 'stroke' ? ptsOf(f).box : f.type === 'image' ? { x: f.x, y: f.y, w: f.w, h: f.h } : textBox(f));

// Images are assets of this notebook, decoded once.
const bitmaps = new Map(); // src -> ImageBitmap | Promise
// (Asset names are content hashes, so one picture is one bitmap, whichever document it's fetched from.)
function bitmap(src, from = bookId) {
  const b = bitmaps.get(src);
  if (b instanceof ImageBitmap) return b;
  if (!b) {
    bitmaps.set(src, sync.fileBlob(from, src).then(createImageBitmap)
      .then(bmp => {
        bitmaps.set(src, bmp);
        if (sel?.ids.some(id => items.get(sel.page)?.get(id)?.src === src)) sel.stale = true; // a selected picture: its own canvas too
        for (const [p, m] of items) for (const f of m.values()) if (f.src === src) invalidate(p);
        for (const p of pages) if (p.img === src) invalidate(p.id);
      })
      .catch(() => setTimeout(() => bitmaps.delete(src), 10_000))); // offline: try again later
  }
  return null;
}

function drawItem(ctx, f, dark) {
  if (f.type === 'stroke') Ink.paintShape(ctx, shapeOf(f), { tool: f.tool, color: f.color, dark });
  else if (f.type === 'image') {
    const bmp = bitmap(f.src);
    if (bmp) drawImage(ctx, bmp, f);
    else { ctx.fillStyle = 'rgba(127,127,127,.12)'; ctx.fillRect(f.x, f.y, f.w, f.h); }
  }
}
// An image item shows its cropped part in its frame.
function drawImage(ctx, bmp, f) {
  const [l, t, r, b] = N.cropOf(f), W = bmp.width, H = bmp.height;
  ctx.drawImage(bmp, l * W, t * H, (r - l) * W, (b - t) * H, f.x, f.y, f.w, f.h);
}
// A picture page (a scan or a photo): the picture fills the page (turned with it), under everything on it.
function drawPageImg(ctx, p) {
  const bmp = p.img && bitmap(p.img), turn = N.turnOf(p), [w, h] = turn % 180 ? [p.h, p.w] : [p.w, p.h];
  if (!bmp) return;
  ctx.save();
  ctx.translate(p.w / 2, p.h / 2);
  ctx.rotate((turn * Math.PI) / 180);
  ctx.drawImage(bmp, -w / 2, -h / 2, w, h);
  ctx.restore();
}

// `draft` is a gesture in progress that changes existing items (eraser): hide some, show others instead.
let draft = null; // { page, hide: Set, add: Map(id -> fields with decoded pts) }
function renderPage(pid) {
  const node = nodes.get(pid);
  if (!node?.visible) return;
  fit(node); // the page's size on screen may have changed (paper size, window)
  if (!node.canvas.width) return;
  if (node.bg) renderPdf(node);
  const ctx = node.canvas.getContext('2d'), k = node.canvas.width / node.p.w;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, node.canvas.width, node.canvas.height);
  ctx.setTransform(k, 0, 0, k, 0, 0);
  drawItems(ctx, node);
  renderDetail(node);
}

// Zoomed in, a page canvas would have to be huge to stay sharp (and Safari limits canvas size), so the
// part of the page on screen, plus a margin for panning, gets its own canvas at full screen resolution:
// the "detail". It's drawn again when the view rests after panning or zooming. The coarse page canvas
// stays under it for the edges, cut out where the detail covers it.
const DETAIL_MARGIN = 0.3; // of the view's size, on each side
function detailRegion(node) {
  if (zoom < 1.05 || !node.visible) return null;
  const r = node.el.getBoundingClientRect(), v = $('scroll').getBoundingClientRect();
  const x0 = Math.max(r.left, v.left - v.width * DETAIL_MARGIN), x1 = Math.min(r.right, v.right + v.width * DETAIL_MARGIN);
  const y0 = Math.max(r.top, v.top - v.height * DETAIL_MARGIN), y1 = Math.min(r.bottom, v.bottom + v.height * DETAIL_MARGIN);
  if (x1 - x0 < 2 || y1 - y0 < 2) return null;
  const s = Math.min(dpr(), Math.sqrt(MAX_PX / ((x1 - x0) * (y1 - y0)))); // device px per screen px
  return { fx: (x0 - r.left) / r.width, fy: (y0 - r.top) / r.height, fw: (x1 - x0) / r.width, fh: (y1 - y0) / r.height, W: Math.round((x1 - x0) * s), H: Math.round((y1 - y0) * s) };
}
function placeLayer(c, g) {
  Object.assign(c.style, { inset: 'auto', left: `${g.fx * 100}%`, top: `${g.fy * 100}%`, width: `${g.fw * 100}%`, height: `${g.fh * 100}%` });
}
// The coarse page canvas, cut out where the detail lies (else its blurry ink would show around the sharp one).
function cutOut(c, g) {
  if (!g) { c.style.clipPath = ''; return; }
  const W = c.clientWidth, H = c.clientHeight, x = g.fx * W, y = g.fy * H, w = g.fw * W, h = g.fh * H;
  c.style.clipPath = `path(evenodd, "M0 0H${W}V${H}H0Z M${x} ${y}h${w}v${h}h${-w}Z")`;
}
function renderDetail(node) {
  const g = detailRegion(node);
  if (!g) return dropDetail(node);
  if (!node.detail) { node.detail = document.createElement('canvas'); node.detail.className = 'detail'; node.canvas.after(node.detail); }
  const c = node.detail, p = node.p;
  Object.assign(c, { width: g.W, height: g.H });
  placeLayer(c, g);
  const k = g.W / (g.fw * p.w);
  node.view = { g, k, x0: g.fx * p.w, y0: g.fy * p.h }; // mm → detail px, also used by the live layer
  const ctx = c.getContext('2d');
  ctx.setTransform(k, 0, 0, k, -node.view.x0 * k, -node.view.y0 * k);
  drawItems(ctx, node);
  cutOut(node.canvas, g);
  if (node.bg) renderPdfDetail(node, g);
}
function dropDetail(node) {
  if (!node.detail && !node.view) return;
  node.detail?.remove(); node.detail = null;
  node.dbg?.remove(); node.dbg = null; node.dbgKey = '';
  node.view = null;
  cutOut(node.canvas, null);
  if (node.bg) cutOut(node.bg, null);
}
// Panning: once the view rests, the detail follows.
$('scroll').addEventListener('scroll', () => {
  if (zoom < 1.05) return;
  clearTimeout(renderDetail.t);
  renderDetail.t = setTimeout(() => { for (const node of nodes.values()) if (node.visible && !act) renderDetail(node); }, 90);
}, { passive: true });

function drawItems(ctx, node) {
  const pid = node.p.id, dark = N.darkPaper(node.p);
  const hide = sel?.page === pid ? new Set(sel.ids) : null;
  drawPageImg(ctx, node.p);
  for (const [id, f] of pageItems(pid)) {
    if (hide?.has(id) || (draft?.page === pid && draft.hide.has(id))) continue;
    drawItem(ctx, f, dark);
  }
  if (draft?.page === pid) {
    for (const f of draft.add.values()) Ink.paintShape(ctx, Ink.strokeShape(f.dpts, f), { tool: f.tool, color: f.color, dark });
  }
}

// Imported PDF pages are drawn by pdf.js into their own canvas under the ink, again when the size changes.
const pdfs = new Map(); // asset name -> Promise<pdf.js document>
// What pdf.js reads: the bytes, while the PDF is still only on this device (imported offline), else its URL.
async function pdfSource(src) {
  const local = await sync.file(bookId, src).catch(() => null);
  return local ? new Uint8Array(await local.arrayBuffer()) : `api/docs/${encodeURIComponent(bookId)}/assets/${encodeURIComponent(src)}`;
}
function pdfOf(src) {
  if (!pdfs.has(src)) {
    const p = pdfSource(src).then(openPdf);
    p.catch(() => setTimeout(() => pdfs.delete(src), 10_000)); // offline: try again later
    pdfs.set(src, p);
  }
  return pdfs.get(src);
}
async function renderPdf(node) {
  const { p } = node, key = `${p.pdf}|${p.pdfPage}|${N.turnOf(p)}|${node.canvas.width}x${node.canvas.height}`;
  if (node.bgKey === key) return;
  node.bgKey = key;
  node.bgTask?.cancel();
  try {
    const pdf = await pdfOf(p.pdf);
    if (node.bgKey !== key) return;
    // Drawn off screen and copied over at the end, so the old picture stays until the new one is ready.
    const c = Object.assign(document.createElement('canvas'), { width: node.canvas.width, height: node.canvas.height });
    node.bgTask = await drawPage(pdf, p.pdfPage, c, null, N.turnOf(p));
    await node.bgTask.promise;
    if (node.bgKey !== key) return;
    Object.assign(node.bg, { width: c.width, height: c.height });
    node.bg.getContext('2d').drawImage(c, 0, 0);
  } catch (e) {
    if (e?.name !== 'RenderingCancelledException' && node.bgKey === key) node.bgKey = ''; // failed: try again on the next draw
  }
}
// Zoomed in: the PDF page's part under the detail, sharp. Drawn off screen, swapped in when ready.
async function renderPdfDetail(node, g) {
  const { p } = node, key = `${p.pdf}|${p.pdfPage}|${N.turnOf(p)}|${g.W}x${g.H}|${g.fx.toFixed(4)},${g.fy.toFixed(4)}`;
  if (node.dbgKey === key) return;
  node.dbgKey = key;
  node.dbgTask?.cancel();
  try {
    const pdf = await pdfOf(p.pdf);
    const c = Object.assign(document.createElement('canvas'), { width: g.W, height: g.H });
    node.dbgTask = await drawPage(pdf, p.pdfPage, c, g, N.turnOf(p));
    await node.dbgTask.promise;
    if (node.dbgKey !== key || !node.detail) return;
    if (!node.dbg) { node.dbg = document.createElement('canvas'); node.dbg.className = 'detail'; node.bg.after(node.dbg); }
    Object.assign(node.dbg, { width: g.W, height: g.H });
    placeLayer(node.dbg, g);
    node.dbg.getContext('2d').drawImage(c, 0, 0);
    cutOut(node.bg, g);
  } catch (e) {
    if (e?.name !== 'RenderingCancelledException' && node.dbgKey === key) node.dbgKey = '';
  }
}

// The imported PDF's table of contents as outline entries on the new pages (only for the pages taken).
async function outlineOps(pdf, pageOps) {
  const byIndex = new Map(pageOps.map(([id, f]) => [f.pdfPage, id]));
  return (await pdfOutline(pdf).catch(() => [])).filter(o => byIndex.has(o.index))
    .map(o => [newId(), { type: 'outline', page: byIndex.get(o.index), title: o.title, depth: o.depth, z: sync.clock.next() }]);
}

// The pages of an uploaded PDF, as new page fields (one per PDF page, or `from`..`to`, 1-based).
async function pdfPages(src, pdf, from = 1, to = Infinity) {
  pdf ||= await pdfOf(src);
  return (await pageSizes(pdf)).slice(from - 1, to).map((s, k) => ({ paper: 'blank', color: 'white', w: s.w, h: s.h, pdf: src, pdfPage: from - 1 + k }));
}

/* ---------- text boxes: live DOM on top of the ink, so they stay editable ---------- */
const ptToCqw = (pt, p) => ((pt * 0.3528) / p.w) * 100; // font size in % of the page width, so it scales with zoom
function textBox(f) {
  const el = document.querySelector(`.tbox[data-id="${f.id || ''}"]`);
  const node = nodes.get(f.page);
  if (!el || !node) return { x: f.x, y: f.y, w: f.w, h: (f.pt * 0.3528) * 1.6 };
  return { x: f.x, y: f.y, w: f.w, h: (el.offsetHeight / node.el.clientHeight) * node.p.h };
}
function renderTexts(pid) {
  const node = nodes.get(pid);
  if (!node) return;
  const seen = new Set();
  for (const [id, f] of pageItems(pid)) {
    if (f.type !== 'text') continue;
    seen.add(id);
    let el = node.el.querySelector(`:scope > .tbox[data-id="${id}"]`);
    if (!el) {
      el = document.querySelector(`.tbox[data-id="${id}"]`) || document.createElement('div'); // moved here from another page
      el.className = 'tbox';
      el.dataset.id = id;
      if (!el.firstChild) el.innerHTML = '<div class="tb-text"></div>';
      node.el.append(el);
    }
    // The box being typed in keeps what was changed while typing (place, width, size, font, colour): those
    // are saved with the text when typing ends.
    if (el === editing) styleText(el, { ...f, ...textFields(el) }, node.p);
    else { styleText(el, f, node.p); el.querySelector('.tb-text').textContent = f.text ?? ''; }
  }
  for (const el of node.el.querySelectorAll(':scope > .tbox[data-id]')) if (!seen.has(el.dataset.id) && el !== editing) { if (selT === el) selT = null; el.remove(); }
  // A selection that holds text boxes is as tall as they are, known only now that they're laid out (after a paste or duplicate).
  if (sel?.page === pid) sel.stale = true;
  // Links: a marked area with a small badge.
  node.el.querySelectorAll(':scope > .plink').forEach(el => el.remove());
  for (const [id, f] of linksOn(pid)) {
    node.el.insertAdjacentHTML('beforeend', `<span class="plink" data-id="${esc(id)}" style="left:${(f.x / node.p.w) * 100}%;top:${(f.y / node.p.h) * 100}%;width:${(f.w / node.p.w) * 100}%;height:${(f.h / node.p.h) * 100}%">${icon('link')}</span>`);
  }
}
function styleText(el, f, p) {
  Object.assign(el.style, { left: `${(f.x / p.w) * 100}%`, top: `${(f.y / p.h) * 100}%`, width: `${(f.w / p.w) * 100}%`, color: Ink.inkOn(f.color, N.darkPaper(p)), fontSize: `${ptToCqw(f.pt, p)}cqw`, transform: '' });
  el.dataset.color = f.color; // the stored colour; the shown one may be lightened for dark paper
  el.dataset.font = f.font;
  el.dataset.pt = f.pt;
}

/* ---------- where am I ---------- */
const nodeAt = i => nodes.get(pages[i]?.id);
// Horizontal flow shows one page at a time (`curId`); vertical flow is one long scroll of all pages.
const paged = () => $('ed').classList.contains('flow-h');
let curId = null, curIdx = 0, zoom = 1;
function current() {
  if (paged()) return Math.max(0, pages.findIndex(p => p.id === curId));
  const r = $('scroll').getBoundingClientRect();
  let best = 0, bestD = Infinity;
  pages.forEach((p, i) => {
    const pr = nodes.get(p.id).el.getBoundingClientRect();
    const d = Math.abs(pr.top + pr.height / 3 - (r.top + r.height / 3));
    if (d < bestD) { bestD = d; best = i; }
  });
  return best;
}
function updatePill() { $('pgLbl').textContent = `${current() + 1} / ${pages.length}`; if (typeof sideFoot === 'function') sideFoot(); }
$('scroll').addEventListener('scroll', updatePill, { passive: true });

// The horizontal flow: the shown page fits the view; its neighbours wait just outside, left and right,
// so a swipe can pull them in. Positions are in unzoomed px of the view (the camera scales them).
const GAP = 28;
function layoutPaged() {
  const s = $('scroll'), cs = getComputedStyle($('pages')), vw = s.clientWidth;
  const pad = { l: parseFloat(cs.paddingLeft), r: parseFloat(cs.paddingRight), t: parseFloat(cs.paddingTop), b: parseFloat(cs.paddingBottom) };
  const aw = vw - pad.l - pad.r, ah = s.clientHeight - pad.t - pad.b;
  const show = new Map([[curIdx - 1, 'prev'], [curIdx, 'cur'], [curIdx + 1, 'next']]);
  pages.forEach((p, i) => {
    const node = nodes.get(p.id), role = show.get(i);
    node.el.classList.remove('prev', 'cur', 'next');
    if (!role) { if (node.visible) { node.visible = false; release(node); } return; }
    node.el.classList.add(role);
    const k = Math.max(0.05, Math.min(aw / p.w, ah / p.h)), pw = p.w * k, ph = p.h * k;
    const off = role === 'prev' ? -1 : role === 'next' ? 1 : 0;
    Object.assign(node.el.style, { width: `${pw}px`, height: `${ph}px`, left: `${pad.l + (aw - pw) / 2 + off * (vw + GAP)}px`, top: `${pad.t + (ah - ph) / 2}px` });
    if (!node.visible) { node.visible = true; invalidate(p.id); }
  });
}
// Back to the vertical flow: pages lose their one-page sizes, and the observer decides again what's visible.
function unpage() {
  for (const node of nodes.values()) { node.el.classList.remove('prev', 'cur', 'next'); node.el.removeAttribute('style'); node.el.style.setProperty('--ar', `${node.p.w} / ${node.p.h}`); }
  io.disconnect();
  for (const node of nodes.values()) io.observe(node.el);
}
// Shows page i straight away (no animation).
function setPage(i) {
  curIdx = Math.max(0, Math.min(pages.length - 1, i));
  curId = pages[curIdx]?.id;
  layoutPaged();
  camera();
  updatePill();
}
// Turns to page i: the strip of pages slides over, with the iOS-like ease-out of a flick.
let turning = false, settling = null;
function turnPage(i, from = 0, v = 0) {
  if (!paged()) return nodeAt(Math.max(0, Math.min(pages.length - 1, i)))?.el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  if (settling) { from = 0; finishSettle(); } // pressed again while sliding: finish this turn now, start the next
  const dir = Math.sign(i - curIdx);
  if (!dir || i < 0 || i >= pages.length) return settle(0);
  clearSel(); endText(); deselectT();
  if (zoom !== 1) setZoom(1);
  turning = true;
  settle(-dir * ($('scroll').clientWidth + GAP), () => { turning = false; setPage(i); }, from, v);
  settling.target = i;
}
// Slides the strip to `to` px; `done` runs right after, in the same frame as resetting the strip, so the
// page that slid in stays exactly where it is while it becomes the shown page. A flick hands over its speed
// (`v`, px/ms): the slide starts about as fast as the finger moved and eases out gently from there.
function settle(to, done, from, v = 0) {
  const pg = $('pages'), dist = Math.abs(to - (from ?? parseFloat(pg.style.getPropertyValue('--swipe') || 0)));
  // The curve below starts at about 2.5× its average speed: pick the time that matches the flick.
  const ms = Math.round(Math.min(520, Math.max(340, Math.abs(v) > 0.2 ? (dist * 2.5) / Math.abs(v) : 460)));
  pg.style.setProperty('--settle', `${ms}ms`);
  pg.classList.add('settle');
  const me = settling = { done, timer: setTimeout(finishSettle, ms + 20) };
  requestAnimationFrame(() => { if (settling === me) pg.style.setProperty('--swipe', `${to}px`); }); // after the transition is on
}
function finishSettle() {
  const s = settling;
  if (!s) return;
  settling = null;
  clearTimeout(s.timer);
  $('pages').classList.remove('settle');
  s.done?.();
  $('pages').style.setProperty('--swipe', '0px');
}
const goPage = i => turnPage(i);
// One page on or back: counted from where a turn in progress is headed, so quick presses don't get lost.
const stepPage = d => goPage((paged() && settling?.target !== undefined ? settling.target : current()) + d);
const showId = id => requestAnimationFrame(() => {
  const i = pages.findIndex(p => p.id === id);
  if (i < 0) return;
  if (paged()) setPage(i); else nodeAt(i).el.scrollIntoView({ behavior: 'smooth', block: 'start' });
});
$('prev').onclick = () => stepPage(-1);
$('next').onclick = () => stepPage(1);

// Page millimetres under a pointer, and how many mm one screen pixel is on that page.
function toMM(e, node) {
  const r = node.el.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * node.p.w, y: ((e.clientY - r.top) / r.height) * node.p.h };
}
const mmPerPx = node => node.p.w / node.el.getBoundingClientRect().width;
Tools.setScale(() => { const n = nodeAt(current()); return n ? 1 / mmPerPx(n) : 4; });

// Where new things land: the middle of what's visible of the current page.
function visibleCentre() {
  const node = nodeAt(current()), r = node.el.getBoundingClientRect(), v = $('scroll').getBoundingClientRect(), k = mmPerPx(node);
  return { node, x: node.p.w / 2, y: Math.min(node.p.h * 0.85, Math.max(node.p.h * 0.15, (v.top + v.height / 2 - r.top) * k)) };
}

/* ---------- changes ---------- */
let lastEdited = 0;
async function commit(list) {
  if (!list.length) return;
  await history.do(list);
  syncUndo();
  // The library shows when a notebook was last edited; once a minute is plenty.
  if (Date.now() - lastEdited > 60_000) { lastEdited = Date.now(); lib.change(bookId, { edited: lastEdited }); }
}
const z = () => sync.clock.next(); // stacking order: later is on top
function syncUndo() {
  if (PANE) {
    // The pane's own (hidden) buttons too: ⌘Z in the pane clicks them, and a disabled button does nothing.
    $('undo').disabled = !history.canUndo;
    $('redo').disabled = !history.canRedo;
    return parent.postMessage({ papery: 'undoState', u: history.canUndo, r: history.canRedo }, location.origin);
  }
  const [u, r] = splitFocus && split ? split.undo : [history.canUndo, history.canRedo];
  $('undo').disabled = !u;
  $('redo').disabled = !r;
}
async function step(fn) {
  endText(); clearSel(); clearLoop();
  if (await fn()) syncUndo();
}
// Undo goes to the half of a split view written in last.
const toPane = msg => split?.frame.contentWindow.postMessage(msg, location.origin);
$('undo').onclick = () => (splitFocus && split ? toPane({ papery: 'undo' }) : step(() => history.undo()));
$('redo').onclick = () => (splitFocus && split ? toPane({ papery: 'redo' }) : step(() => history.redo()));

/* ---------- pointer input ---------- */
const live = document.createElement('canvas');
live.className = 'live';
let act = null, lastPen = 0, textTap = null;

// The live layer matches the page canvas, or the detail when zoomed in (so the stroke being drawn is sharp).
function attachLive(node) {
  if (live.parentElement !== node.el) node.el.append(live);
  const v = node.view, W = v ? v.g.W : node.canvas.width, H = v ? v.g.H : node.canvas.height;
  if (live.width !== W || live.height !== H) { live.width = W; live.height = H; }
  if (v) placeLayer(live, v.g); else live.removeAttribute('style');
  const ctx = live.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, live.width, live.height);
  if (v) ctx.setTransform(v.k, 0, 0, v.k, -v.x0 * v.k, -v.y0 * v.k);
  else { const k = live.width / node.p.w; ctx.setTransform(k, 0, 0, k, 0, 0); }
  return ctx;
}
const clearLive = () => { const c = live.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, live.width, live.height); };

// Real Pencil pressure when there is one; otherwise (mouse, finger) faster means lighter.
function point(e, node, prev) {
  const p = toMM(e, node);
  if (e.pointerType === 'pen' && e.pressure > 0 && e.pressure !== 0.5) p.p = e.pressure;
  else if (!prev) p.p = 0.55;
  else {
    const v = Math.hypot(p.x - prev.x, p.y - prev.y) / mmPerPx(node) / Math.max(1, e.timeStamp - (act?.last || e.timeStamp));
    p.p = prev.p * 0.8 + Math.max(0.2, 0.8 - v * 0.3) * 0.2;
  }
  return p;
}

// A pen's eraser end (button 5) or held side button (button 2) erases for this one stroke, whatever the tool.
// The Apple Pencil has neither; Surface, Wacom and most Android styluses do.
const penErases = e => e.pointerType === 'pen' && (e.button === 5 || e.button === 2 || (e.buttons & 34) !== 0);
$('pages').addEventListener('contextmenu', e => { if (e.pointerType === 'pen' || act?.penErase) e.preventDefault(); }); // the side button would open the menu
$('pages').addEventListener('pointerdown', e => {
  const penErase = penErases(e);
  if (e.button > 0 && !penErase) return;
  if (readOnly) { readTap = { id: e.pointerId, x: e.clientX, y: e.clientY, t: now() }; return; }
  const pgEl = e.target.closest('.page'), node = pgEl && byEl.get(pgEl);
  if (!node || e.target.closest('.tbox, .float')) return;
  if (e.pointerType === 'pen') lastPen = now();
  if (e.pointerType === 'touch' && (!fingerDraws() || now() - lastPen < 1000)) return; // fingers scroll; a palm next to the Pencil is ignored
  if (act) {
    if (act.type === 'touch' && e.pointerType === 'pen') cancelAct(); // the Pencil wins over a resting finger
    else return;
  }
  Tools.closePops(); closeMenus();
  const tool = penErase ? 'eraser' : st.tool;
  if (tool === 'text') {
    e.preventDefault();
    if (selT || editing) { endText(); deselectT(); return; } // the first tap outside just ends editing
    textTap = { id: e.pointerId, node, p: toMM(e, node) };
    return;
  }
  deselectT();
  if (sel && tool !== 'lasso') clearSel();
  e.preventDefault();
  pgEl.setPointerCapture(e.pointerId);
  if (!node.canvas.width) fit(node);
  act = { id: e.pointerId, type: e.pointerType, node, tool, penErase, t0: now(), last: e.timeStamp };
  act.pts = [point(e, node)];
  live.classList.toggle('hl', act.tool === 'marker');
  attachLive(node);
  if (act.tool === 'lasso') { clearSel(); act.rect = st.select === 'rect'; }
  if (act.tool === 'eraser') { draft = { page: node.p.id, hide: new Set(), add: new Map(), step: 0 }; erase(act.pts[0], act.pts[0]); }
  paint();
});

$('pages').addEventListener('pointermove', e => {
  if (e.pointerType === 'pen') lastPen = now();
  if (!act) {
    // The eraser shows its ring under a hovering Pencil or mouse.
    const node = e.target.closest('.page') && byEl.get(e.target.closest('.page'));
    if (st.tool === 'eraser' && e.pointerType !== 'touch') { if (node?.canvas.width) ring(attachLive(node), toMM(e, node), node); else clearLive(); }
    return;
  }
  if (e.pointerId !== act.id) return;
  const node = act.node;
  for (const ce of e.getCoalescedEvents?.() || [e]) {
    const last = act.pts.at(-1), raw = point(ce, node, last);
    act.last = ce.timeStamp;
    if (act.tool === 'eraser') { erase(last, raw); act.pts.push(raw); continue; }
    if (act.tool === 'shape' || (act.tool === 'lasso' && act.rect)) { act.pts[1] = raw; continue; }
    if (act.tool === 'lasso') { act.pts.push(raw); continue; }
    act.tip = raw;
    if (act.shape) continue;
    // light smoothing keeps lines calm; points closer than half a screen pixel add nothing
    const p = { x: last.x + (raw.x - last.x) * 0.5, y: last.y + (raw.y - last.y) * 0.5, p: raw.p };
    if (Math.hypot(p.x - last.x, p.y - last.y) > 0.5 * mmPerPx(node)) act.pts.push(p);
  }
  // Predicted points only shorten the gap between tip and ink on screen; they're never stored.
  act.pred = act.tool === 'pen' || act.tool === 'marker' ? (e.getPredictedEvents?.() || []).map(pe => point(pe, node, act.pts.at(-1))) : [];
  if (act.shape) act.pts = Ink.outline(Ink.adjust(act.shape.s, act.shape.tip0, act.tip), act.shape.p, 0.3);
  else if (act.tool === 'pen' || act.tool === 'marker') armHold();
  if (!act.raf) act.raf = requestAnimationFrame(() => paint());
});

// Hold to shape: when the tip rests, a line-like stroke snaps to a straight line and a closed one to a
// circle, ellipse, rectangle or triangle; until lift-off the shape follows the tip. A Pencil reports tiny
// moves while resting, so only movement beyond 1 mm restarts the wait.
function armHold() {
  if (act.rest && Math.hypot(act.tip.x - act.rest.x, act.tip.y - act.rest.y) < 1) return;
  act.rest = act.tip;
  clearTimeout(act.hold);
  act.hold = setTimeout(snapShape, HOLD_MS);
}
function snapShape() {
  if (!act || act.shape) return;
  const s = Ink.recognize(act.pts.concat(act.tip), 6);
  if (!s) return;
  act.shape = { s, tip0: act.tip, p: act.pts.reduce((sum, p) => sum + p.p, 0) / act.pts.length }; // even pressure all round
  act.pts = Ink.outline(s, act.shape.p, 0.3);
  paint();
}

const strokeOpts = a => ({
  tool: a.tool === 'shape' ? 'shape' : a.tool, style: a.tool === 'pen' ? st.penStyle : undefined,
  w: Tools.sizeOf(a.tool), closed: !!a.shape && a.shape.s.kind !== 'line',
});
const strokePts = a => (a.tool === 'shape' ? (a.pts[1] ? Ink.shapePoints(st.shape, a.pts[0], a.pts[1], Tools.sizeOf('shape')) : []) : a.pts);
function paint(final = false) {
  if (!act) return;
  act.raf = 0;
  const node = act.node, ctx = attachLive(node), px = mmPerPx(node); // one screen px in mm
  if (act.tool === 'pen' || act.tool === 'marker' || act.tool === 'shape') {
    const pts = act.tool === 'shape' ? strokePts(act) : act.pts.concat(final ? [] : act.pred || []);
    if (!pts.length) return;
    const o = strokeOpts(act);
    // Live marker ink is drawn solid; the live layer's CSS makes it see-through, so overlaps within one stroke don't darken.
    Ink.paintShape(ctx, Ink.strokeShape(pts, { ...o, final }), { tool: act.tool === 'marker' ? 'shape' : o.tool, color: Tools.colorOf(act.tool), dark: act.tool !== 'marker' && N.darkPaper(node.p) });
  }
  if (act.tool === 'eraser') { renderPage(node.p.id); ring(ctx, act.pts.at(-1), node); }
  if (act.tool === 'lasso') {
    ctx.setLineDash([6 * px, 5 * px]); ctx.lineWidth = 1.5 * px; ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--accent-line');
    ctx.beginPath(); lassoPoly(act).forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    if (act.rect) ctx.closePath();
    ctx.stroke(); ctx.setLineDash([]);
  }
}
const lassoPoly = a => {
  if (!a.rect) return a.pts;
  if (!a.pts[1]) return [a.pts[0]];
  const [p, q] = a.pts;
  return [p, { x: q.x, y: p.y }, q, { x: p.x, y: q.y }];
};
const eraserR = () => (st.erase === 'stroke' ? Tools.STROKE_ERASER_MM : Tools.sizeOf('eraser')) / 2;
function ring(ctx, p, node) {
  const px = mmPerPx(node);
  ctx.lineWidth = 1.2 * px; ctx.strokeStyle = 'rgba(30,33,37,.55)'; ctx.fillStyle = 'rgba(255,255,255,.35)';
  ctx.beginPath(); ctx.arc(p.x, p.y, eraserR(), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
}

// Erasing changes a draft first; lifting the pen turns it into one undoable change.
// Area: cuts strokes where the ring passes, leaving the pieces. Stroke: removes every stroke it touches.
function erase(a, b) {
  const r = eraserR(), reach = { x: Math.min(a.x, b.x) - r, y: Math.min(a.y, b.y) - r, w: Math.abs(b.x - a.x) + 2 * r, h: Math.abs(b.y - a.y) + 2 * r };
  for (const [id, f] of items.get(draft.page) || []) {
    if (f.type !== 'stroke' || draft.hide.has(id) || !Ink.overlaps(ptsOf(f).box, reach)) continue;
    if (st.erase === 'stroke') { if (Ink.touches(ptsOf(f).pts, f.w, a, b, r)) draft.hide.add(id); continue; }
    const pieces = Ink.cut(ptsOf(f).pts, f.w, a, b, r);
    if (!pieces) continue;
    draft.hide.add(id);
    for (const dpts of pieces) draft.add.set(newId(), { ...f, dpts, box: Ink.bbox(dpts, f.w), step: draft.step });
  }
  if (st.erase === 'stroke') return;
  const fresh = new Map(); // pieces cut in this step are already clear of a→b
  for (const [id, f] of draft.add) { // pieces cut earlier in this same gesture
    if (f.step === draft.step || !Ink.overlaps(f.box, reach)) continue;
    const pieces = Ink.cut(f.dpts, f.w, a, b, r);
    if (!pieces) continue;
    draft.add.delete(id);
    for (const dpts of pieces) fresh.set(newId(), { ...f, dpts, box: Ink.bbox(dpts, f.w) });
  }
  for (const [id, f] of fresh) draft.add.set(id, f);
  draft.step++;
}

$('pages').addEventListener('pointerup', e => onUp(e));
$('pages').addEventListener('pointercancel', e => { if (act && e.pointerId === act.id) cancelAct(); });
function cancelAct() {
  clearTimeout(act.hold);
  const node = act.node;
  act = null; draft = null;
  clearLive();
  invalidate(node.p.id);
}

let readTap = null;
async function onUp(e) {
  if (readTap && e.pointerId === readTap.id) {
    const rt = readTap, pgEl = e.target.closest('.page'), node = pgEl && byEl.get(pgEl);
    readTap = null;
    const lk = node && Math.hypot(e.clientX - rt.x, e.clientY - rt.y) < 8 && now() - rt.t < 500 && linkAt(node.p.id, toMM(e, node));
    if (lk) follow(lk[1].to);
    return;
  }
  if (textTap && e.pointerId === textTap.id) {
    const { node, p } = textTap;
    textTap = null;
    const lk = linkAt(node.p.id, p);
    return lk ? follow(lk[1].to) : newText(node, p);
  }
  if (!act || e.pointerId !== act.id) return;
  const a = act, node = a.node, pid = node.p.id;
  if (a.tool !== 'pen') clearLoop();
  clearTimeout(a.hold);
  if (a.raf) cancelAnimationFrame(a.raf);
  if (a.tool === 'pen' || a.tool === 'marker' || a.tool === 'shape') {
    if (a.tip && !a.shape) a.pts.push(a.tip); // the stroke ends where the tip lifted, not where smoothing got to
    if (loop && isTap(a) && loop.page === pid && Ink.inside(loop.poly, a.pts[0])) { act = null; clearLive(); return takeLoop(); }
    clearLoop();
    const lk = isTap(a) && linkAt(pid, a.pts[0]);
    if (lk) { act = null; clearLive(); return follow(lk[1].to); }
    const pts = strokePts(a);
    act = null;
    if (!pts.length) return clearLive();
    const o = strokeOpts(a), f = { type: 'stroke', page: pid, z: z(), tool: o.tool, color: Tools.colorOf(a.tool), w: o.w, pts: Ink.encode(pts) };
    if (o.style) f.style = o.style;
    if (o.closed) f.closed = true;
    // Straight onto the page canvas (and the detail), so there's no blank frame before the redraw.
    const shape = Ink.strokeShape(pts, { ...o }), look = { tool: o.tool, color: f.color, dark: N.darkPaper(node.p) };
    if (node.canvas.width) {
      const ctx = node.canvas.getContext('2d'), k = node.canvas.width / node.p.w;
      ctx.setTransform(k, 0, 0, k, 0, 0);
      Ink.paintShape(ctx, shape, look);
    }
    if (node.view && node.detail) {
      const v = node.view, ctx = node.detail.getContext('2d');
      ctx.setTransform(v.k, 0, 0, v.k, -v.x0 * v.k, -v.y0 * v.k);
      Ink.paintShape(ctx, shape, look);
    }
    clearLive();
    const sid = newId();
    await commit([[sid, f]]);
    if (a.tool === 'pen' && !a.shape && Ink.closed(pts, 10)) armLoop(node, pts, sid);
    return;
  }
  if (a.tool === 'eraser') {
    const d = draft;
    act = null; draft = null;
    clearLive();
    const list = [...d.hide].map(id => [id, { del: true }]);
    for (const [id, { dpts, box, step: _, ...f }] of d.add) list.push([id, { ...f, pts: Ink.encode(dpts) }]); // pieces keep the stroke's place in the stack
    invalidate(pid);
    return commit(list);
  }
  if (a.tool === 'lasso') {
    const poly = lassoPoly(a);
    act = null;
    clearLive();
    return lasso(node, poly);
  }
}

/* ---------- elements: your own reusable snippets ---------- */
// Saved selections (ink, images, text) in the account's "elements" document, so every device has them.
// Their images are copied into that document, so an element outlives the notebook it came from.
// Positions are stored from the element's own top left corner.
const ELEMENTS = 'elements';
let elDoc = null;
const elements = async () => (elDoc ||= await sync.open(ELEMENTS));
async function saveElement(pid, ids) {
  const box = selBox(pid, ids);
  const list = ids.map(id => ({ ...items.get(pid).get(id) })).sort((a, b) => (a.z < b.z ? -1 : 1))
    .map(({ page, z: _z, ...f }) => ({ ...f, ...N.transform(f, { dx: -box.x, dy: -box.y }) }));
  try {
    const done = new Map();
    for (const f of list) {
      if (f.type !== 'image') continue;
      if (!done.has(f.src)) {
        done.set(f.src, await sync.putFile(ELEMENTS, await sync.fileBlob(bookId, f.src)));
      }
      f.src = done.get(f.src);
    }
  } catch { return toast(t('elementOffline')); }
  await (await elements()).change(newId(), { type: 'element', items: list, w: box.w, h: box.h, created: Date.now() });
  clearSel(); deselectT();
  toast(t('elementSaved'));
}
// The image button: a photo from the device, or one of your elements.
async function openInsert() {
  const pop = $('pop-insert');
  if (pop.classList.contains('open')) return Tools.closePops();
  Tools.closePops();
  const d = await elements();
  const list = Object.entries(d.els).filter(([, e]) => e.type === 'element').sort((a, b) => b[1].created - a[1].created);
  pop.innerHTML = `<button class="btn" data-ins="photo">${icon('image')}${esc(t('photoOrImage'))}</button><span class="eyebrow">${esc(t('elements'))}</span>
    <div class="el-grid">${list.length ? list.map(([id]) => `<div class="el-tile" data-el="${esc(id)}" role="button" tabindex="0"><canvas width="160" height="160"></canvas><button class="el-x" data-rm="${esc(id)}" aria-label="${esc(t('remove'))}">${icon('x')}</button></div>`).join('') : `<p class="el-empty">${esc(t('noElements'))}</p>`}</div>`;
  openMenu(pop, $('tools').querySelector('[data-image]'));
  await document.fonts.ready;
  for (const [id, e] of list) { const c = pop.querySelector(`[data-el="${CSS.escape(id)}"] canvas`); if (c) drawElement(c, e); }
}
// An element's thumbnail: fitted into its tile.
async function drawElement(c, e) {
  const ctx = c.getContext('2d'), k = Math.min(c.width / Math.max(e.w, 1), c.height / Math.max(e.h, 1)) * 0.9;
  await Promise.all(e.items.filter(f => f.type === 'image').map(f => (bitmap(f.src, ELEMENTS), Promise.resolve(bitmaps.get(f.src)).catch(() => null))));
  ctx.setTransform(k, 0, 0, k, (c.width - e.w * k) / 2, (c.height - e.h * k) / 2);
  for (const f of e.items) {
    if (f.type === 'text') drawTextBox(ctx, f, false);
    else if (f.type === 'image') { const b = bitmaps.get(f.src); if (b instanceof ImageBitmap) drawImage(ctx, b, f); }
    else drawItem(ctx, f, false);
  }
}
Tools.on('image', openInsert);
$('ed').addEventListener('click', async e => {
  const pop = e.target.closest('#pop-insert');
  if (!pop) return;
  if (e.target.closest('[data-ins="photo"]')) { Tools.closePops(); return $('imgInput').click(); }
  const rm = e.target.closest('[data-rm]');
  if (rm) { e.stopPropagation(); await (await elements()).change(rm.dataset.rm, { del: true }); Tools.closePops(); return openInsert(); }
  const tile = e.target.closest('[data-el]');
  if (!tile) return;
  Tools.closePops();
  const el = (await elements()).fields(tile.dataset.el);
  if (!el || el.del) return;
  const { node, x, y } = visibleCentre();
  paste(node, { x, y }, { items: el.items.map(f => ({ ...f, z: '' })), box: { x: 0, y: 0, w: el.w, h: el.h }, from: ELEMENTS });
});

/* ---------- links ---------- */
// A link is an area of a page ({ type: 'link', page, x, y, w, h, to }) made from a selection or a text
// box. `to` is "page:<id>", "doc:<notebook id>" or "web:<https url>". A tap follows it (in read-only too);
// a tap with the lasso offers to open or remove it.
const linksOn = pid => Object.entries(doc.els).filter(([, f]) => f.type === 'link' && f.page === pid);
const linkAt = (pid, p) => linksOn(pid).reverse().find(([, f]) => p.x >= f.x && p.x <= f.x + f.w && p.y >= f.y && p.y <= f.y + f.h);
const isTap = a => now() - a.t0 < 350 && a.pts.every(p => Math.hypot(p.x - a.pts[0].x, p.y - a.pts[0].y) < 2);
// Only http(s) addresses; "example.org" gets https:// in front.
function webUrl(u) {
  try {
    const x = new URL(/^[a-z][a-z0-9+.-]*:/i.test(u.trim()) ? u.trim() : `https://${u.trim()}`);
    return /^https?:$/.test(x.protocol) && x.hostname.includes('.') ? x.href : '';
  } catch { return ''; }
}
function follow(to) {
  const [kind, ...rest] = String(to).split(':'), v = rest.join(':');
  if (kind === 'page') { const i = pages.findIndex(p => p.id === v); return i < 0 ? toast(t('linkGone')) : goTo(i); }
  if (kind === 'doc') return openable(v) ? (location.href = `editor.html?doc=${encodeURIComponent(v)}${PANE ? '&pane=1' : ''}`) : toast(t('linkGone'));
  if (kind === 'web' && webUrl(v)) window.open(webUrl(v), '_blank', 'noopener');
}
async function linkSheet(pid, box) {
  const ol = outline(), books = Object.entries(lib.els).filter(([id, b]) => b.type === 'notebook' && id !== bookId && !b.trashed);
  const to = await sheet({
    title: t('addLink'), sub: t('linkHint'), ok: t('addLink'), width: 440,
    body: `<div class="pdf-opts">${seg('lkKind', [['page', esc(t('linkPage'))], ['doc', esc(t('linkNotebook'))], ['web', esc(t('linkWeb'))]], 'page')}
      <select class="field" name="page" aria-label="${esc(t('linkPage'))}">${pages.map((p, i) => { const o = ol.find(x => x.page === p.id); return `<option value="${esc(p.id)}">${esc(t('pageLabel', { n: i + 1 }))}${o ? ` · ${esc(o.title)}` : ''}</option>`; }).join('')}</select>
      <select class="field" name="doc" hidden aria-label="${esc(t('linkNotebook'))}">${books.map(([id, b]) => `<option value="${esc(id)}">${esc(b.name)}</option>`).join('')}</select>
      <input class="field" name="web" type="url" placeholder="https://…" hidden aria-label="${esc(t('linkWeb'))}"></div>`,
    onOpen({ form }) {
      const show = () => { const k = picked(form, 'lkKind'); for (const n of ['page', 'doc', 'web']) form[n].hidden = n !== k; };
      form.querySelector('#lkKind').addEventListener('pick', show);
      show();
    },
    value: ({ form }) => {
      const k = picked(form, 'lkKind'), v = k === 'web' ? webUrl(form.web.value) : form[k].value;
      if (!v) throw new Error(t(k === 'web' ? 'badUrl' : 'linkNothing'));
      return `${k}:${v}`;
    },
  });
  if (!to) return;
  clearSel(); deselectT();
  commit([[newId(), { type: 'link', page: pid, x: box.x, y: box.y, w: box.w, h: box.h, to, z: z() }]]);
}
function linkMenu(node, [id, f]) {
  const r = node.el.getBoundingClientRect(), k = r.width / node.p.w;
  const anchor = { getBoundingClientRect: () => ({ left: r.left + f.x * k, right: r.left + (f.x + f.w) * k, top: r.top + f.y * k, bottom: r.top + (f.y + f.h) * k, width: f.w * k, height: f.h * k }) };
  $('menu').innerHTML = `${item('openLink', 'link', t('openLink'))}${item('removeLink', 'x', t('removeLink'), 'danger')}`;
  $('menu').dataset.link = id;
  setTimeout(() => openMenu($('menu'), anchor)); // after this tap's click, which would close it again
}

/* ---------- lasso and selection ---------- */
let sel = null; // { page, ids, box, el }
// What was copied: { items: [fields], box, from: notebook id, text }. Kept in sessionStorage, which both halves
// of split view share (one tab), and read from there each time: copied in one half, it pastes in the other.
let clip = null;
function currentClip() {
  try { const saved = sessionStorage.getItem('papery-clip'); if (saved) clip = JSON.parse(saved); } catch { /* blocked or broken: this page's own */ }
  return clip;
}
function setClip(c) {
  clip = c;
  // Too big for the session: this page only, and the older one stored there mustn't come back.
  try { sessionStorage.setItem('papery-clip', JSON.stringify(c)); } catch { try { sessionStorage.removeItem('papery-clip'); } catch { /* blocked */ } }
}
Tools.setClipCheck(() => !!currentClip());

function lasso(node, poly) {
  const pid = node.p.id, b = Ink.bbox(poly);
  const tap = b.w < 2 && b.h < 2;
  let ids = [];
  if (tap) { for (const [id, f] of pageItems(pid)) if (hit({ ...f, id }, poly[0])) ids = [id]; } // a tap takes the topmost item under it
  else ids = enclosed(pid, poly);
  const lk = tap && linkAt(pid, poly[0]);
  if (lk) return linkMenu(node, lk); // a tap on a link: open or remove it (dragging a loop still selects what's under it)
  if (!ids.length) { if (tap && currentClip()) paste(node, poly[0]); return; }
  select(pid, ids);
}
const centre = b => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
// What a loop takes: strokes mostly inside it, other things whose middle is inside.
const enclosed = (pid, poly, except) => pageItems(pid)
  .filter(([id, f]) => id !== except && (f.type === 'stroke' ? Ink.lassoed(poly, ptsOf(f).pts) : Ink.inside(poly, centre(boxOf({ ...f, id })))))
  .map(([id]) => id);

/* ---------- circle to select ---------- */
// A pen loop around something offers to select it for a moment: a quick tap inside the loop takes the loop
// away again (it was only a gesture, so undo doesn't see it either) and selects what it went round.
const LOOP_MS = 2500;
let loop = null; // { page, poly, id, undo, hint, timer }
function armLoop(node, poly, id) {
  const pid = node.p.id, p = node.p;
  if (!enclosed(pid, poly, id).length) return;
  const b = Ink.bbox(poly), hint = document.createElement('div');
  hint.className = 'loop-hint';
  hint.innerHTML = `<svg viewBox="0 0 ${p.w} ${p.h}" preserveAspectRatio="none"><path d="M${poly.map(q => `${q.x.toFixed(2)} ${q.y.toFixed(2)}`).join('L')}Z"/></svg>
    <span style="left:${((b.x + b.w / 2) / p.w) * 100}%;top:${(Math.max(0, b.y) / p.h) * 100}%">${esc(t('tapToSelect'))}</span>`;
  node.el.append(hint);
  loop = { page: pid, poly, id, undo: history.undos.at(-1), hint, timer: setTimeout(clearLoop, LOOP_MS) };
}
function clearLoop() {
  if (!loop) return;
  clearTimeout(loop.timer); loop.hint.remove();
  loop = null;
}
async function takeLoop() {
  const lp = loop;
  clearLoop();
  if (history.undos.at(-1) === lp.undo) {
    await history.undo();
    if (history.redos.at(-1) === lp.undo) history.redos.pop();
  } else await commit([[lp.id, { del: true }]]);
  syncUndo();
  const ids = enclosed(lp.page, lp.poly, lp.id);
  if (ids.length) select(lp.page, ids);
}
function hit(f, p) {
  if (f.type === 'stroke') return Ink.overlaps(ptsOf(f).box, { x: p.x - 2, y: p.y - 2, w: 4, h: 4 }) && Ink.touches(ptsOf(f).pts, f.w, p, p, 2);
  const b = boxOf(f);
  return p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
}
function selBox(pid, ids) {
  const boxes = ids.map(id => { const f = items.get(pid)?.get(id); return f && boxOf({ ...f, id }); }).filter(Boolean);
  const x0 = Math.min(...boxes.map(b => b.x)), y0 = Math.min(...boxes.map(b => b.y));
  return { x: x0, y: y0, w: Math.max(...boxes.map(b => b.x + b.w)) - x0, h: Math.max(...boxes.map(b => b.y + b.h)) - y0 };
}
const selBar = (crop = false) => `<div class="sel-bar">${[['copy', 'copy'], ['cut', 'cut'], ['dup', 'duplicate'], ['del', 'trash']].map(([a, ic]) => `<button data-a="${a}">${icon(ic)}${esc(t(`sel_${a}`))}</button>`).join('')}<span class="bar-sep"></span>${crop ? `<button data-a="crop" title="${esc(t('crop'))}" aria-label="${esc(t('crop'))}">${icon('crop')}</button>` : ''}<button data-a="link" title="${esc(t('addLink'))}" aria-label="${esc(t('addLink'))}">${icon('link')}</button><button data-a="elem" title="${esc(t('saveElement'))}" aria-label="${esc(t('saveElement'))}">${icon('element')}</button></div>`;

function select(pid, ids) {
  clearSel();
  const node = nodes.get(pid);
  const el = document.createElement('div');
  el.className = 'float';
  const image = ids.length === 1 && items.get(pid)?.get(ids[0])?.type === 'image'; // one image can be cropped
  el.innerHTML = `<canvas></canvas><span class="handle" title="${esc(t('resize'))}"></span>${selBar(image)}${image ? `<div class="sel-bar crop-bar"><button data-a="cropCancel">${esc(t('cancel'))}</button><button data-a="cropDone" class="strong">${icon('check')}${esc(t('done'))}</button></div>` : ''}`;
  node.el.append(el);
  sel = { page: pid, ids, el, box: selBox(pid, ids) };
  drawSel();
  invalidate(pid);
}
function clearSel() {
  if (!sel) return;
  const pid = sel.page;
  sel.el.remove();
  for (const id of sel.ids) { const t = document.querySelector(`.tbox[data-id="${id}"]`); if (t) t.style.transform = ''; }
  sel = null;
  invalidate(pid);
}
// The selection floats above the page in its own canvas, so dragging it is just moving that canvas.
function drawSel() {
  if (sel.crop) { sel.stale = true; return; } // cropping shows the whole picture; redrawn when it ends
  const node = nodes.get(sel.page);
  if (!node) { sel.el.remove(); sel = null; return; } // its page was deleted (maybe on another device)
  const p = node.p;
  sel.stale = false;
  sel.ids = sel.ids.filter(id => items.get(sel.page)?.has(id));
  if (!sel.ids.length) return clearSel();
  sel.box = selBox(sel.page, sel.ids);
  const b = sel.box, pad = 1; // mm around, so outlines aren't clipped
  Object.assign(sel.el.style, { left: `${((b.x - pad) / p.w) * 100}%`, top: `${((b.y - pad) / p.h) * 100}%`, width: `${((b.w + 2 * pad) / p.w) * 100}%`, height: `${((b.h + 2 * pad) / p.h) * 100}%`, transform: '' });
  const c = sel.el.querySelector('canvas'), k = (node.el.clientWidth / p.w) * dpr() * zoom;
  const cap = Math.min(1, Math.sqrt(MAX_PX / Math.max(1, (b.w + 2 * pad) * (b.h + 2 * pad) * k * k)));
  c.width = Math.max(1, Math.round((b.w + 2 * pad) * k * cap)); c.height = Math.max(1, Math.round((b.h + 2 * pad) * k * cap));
  const ctx = c.getContext('2d');
  const kc = k * cap;
  ctx.setTransform(kc, 0, 0, kc, -(b.x - pad) * kc, -(b.y - pad) * kc);
  const ids = new Set(sel.ids);
  for (const [id, f] of pageItems(sel.page)) if (ids.has(id)) drawItem(ctx, f, N.darkPaper(p));
}

// Drag the selection to move it, or its handle to scale it. The change is made once, on release.
$('pages').addEventListener('pointerdown', e => {
  const fl = e.target.closest('.float');
  if (!fl || !sel || e.target.closest('.sel-bar')) return;
  e.preventDefault(); e.stopPropagation();
  if (sel.crop) return cropDrag(e);
  fl.setPointerCapture(e.pointerId);
  const node = nodes.get(sel.page), k = mmPerPx(node), start = { x: e.clientX, y: e.clientY }, b = { ...sel.box };
  const resize = e.target.classList.contains('handle');
  const texts = sel.ids.map(id => document.querySelector(`.tbox[data-id="${id}"]`)).filter(Boolean);
  let tf = null;
  const move = m => {
    const dx = (m.clientX - start.x) * k, dy = (m.clientY - start.y) * k;
    tf = resize ? { s: Math.max(0.1, (b.w + dx) / b.w), ox: b.x, oy: b.y } : { dx, dy };
    const px = 1 / k / zoom; // px per mm inside the page (the camera's zoom scales them on screen)
    sel.el.style.transformOrigin = `${px}px ${px}px`; // past the 1 mm padding: scale around the items' top left corner
    sel.el.style.transform = resize ? `scale(${tf.s})` : `translate(${dx * px}px, ${dy * px}px)`;
    for (const el of texts) {
      if (!resize) { el.style.transform = `translate(${dx * px}px, ${dy * px}px)`; continue; }
      // scaled around the selection's corner: the box moves and grows from its own top left
      const f = items.get(sel.page).get(el.dataset.id);
      el.style.transformOrigin = '0 0';
      el.style.transform = `translate(${(f.x - b.x) * (tf.s - 1) * px}px, ${(f.y - b.y) * (tf.s - 1) * px}px) scale(${tf.s})`;
    }
  };
  const up = async () => {
    fl.removeEventListener('pointermove', move); fl.removeEventListener('pointerup', up); fl.removeEventListener('pointercancel', up);
    if (!tf) return;
    const list = sel.ids.map(id => [id, N.transform(items.get(sel.page).get(id), tf)]);
    await commit(list);
    for (const el of texts) { el.style.transform = ''; el.style.transformOrigin = ''; }
    if (sel) drawSel();
  };
  fl.addEventListener('pointermove', move); fl.addEventListener('pointerup', up); fl.addEventListener('pointercancel', up);
}, true);

$('pages').addEventListener('click', e => {
  const a = e.target.closest('.sel-bar button')?.dataset.a;
  if (!a) return;
  if (e.target.closest('.float') && sel) return selAction(a, sel.page, sel.ids);
  if (selT) {
    const id = selT.dataset.id, pid = selT.closest('.page').dataset.id;
    if (a === 'smaller' || a === 'bigger') return setPt(selT, a === 'bigger' ? 1 : -1);
    if (a === 'edit') return editT(selT);
    endText();
    if (id) selAction(a, pid, [id]);
  }
});
async function selAction(a, pid, ids) {
  const fields = ids.map(id => ({ id, ...items.get(pid).get(id) }));
  if (a === 'crop') return startCrop();
  if (a === 'cropDone' || a === 'cropCancel') return endCrop(a === 'cropDone');
  if (a === 'link') return linkSheet(pid, selBox(pid, ids));
  if (a === 'elem') return saveElement(pid, ids);
  if (a === 'copy' || a === 'cut') {
    // The system clipboard gets the text (useful in other apps too), or nothing when there's none. Either way
    // it now holds what Papery copied, so ⌘V can tell this copy from text copied elsewhere later: see 'paste'.
    const text = fields.filter(f => f.type === 'text').map(f => f.text).join('\n');
    setClip({ items: fields.map(({ id, ...f }) => f), box: selBox(pid, ids), from: bookId, text });
    navigator.clipboard?.writeText(text).catch(() => {}); // not over plain HTTP: then text copied before still wins
    toast(t(a === 'cut' ? 'cutDone' : 'copied'));
    Tools.render();
  }
  if (a === 'cut' || a === 'del') { deselectT(); clearSel(); return commit(ids.map(id => [id, { del: true }])); }
  if (a === 'dup') {
    const list = N.copies(fields, pid, { dx: 5, dy: 5 }, z);
    deselectT(); clearSel();
    await commit(list);
    select(pid, list.map(([id]) => id));
  }
}

/* ---------- crop: an image shows only a part of itself ---------- */
// While cropping, the selection frames the whole picture, dimmed, with the kept part at full strength.
// The handles set the part, dragging inside it moves it. Done stores the part as fractions of the picture
// (`crop`) and the frame that shows it on the page; the picture file itself never changes, so a crop can
// always be widened again.
const pct = v => `${v * 100}%`;
function startCrop() {
  const id = sel.ids[0], f = items.get(sel.page).get(id), bmp = bitmap(f.src), p = nodes.get(sel.page).p;
  if (!bmp) return toast(t('imageLoading'));
  const c = N.cropOf(f), W = f.w / (c[2] - c[0]), H = f.h / (c[3] - c[1]);
  sel.crop = { id, c, full: { x: f.x - c[0] * W, y: f.y - c[1] * H, w: W, h: H } };
  const full = sel.crop.full, canvas = sel.el.querySelector('canvas');
  Object.assign(sel.el.style, { left: pct(full.x / p.w), top: pct(full.y / p.h), width: pct(full.w / p.w), height: pct(full.h / p.h), transform: '' });
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  Object.assign(canvas, { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
  sel.el.classList.add('cropping');
  sel.el.insertAdjacentHTML('beforeend', `<div class="crop"><div class="crop-img"></div>${['t', 'r', 'b', 'l', 'tl', 'tr', 'bl', 'br'].map(h => `<span class="ch" data-h="${h}"></span>`).join('')}</div>`);
  const shown = document.createElement('canvas');
  Object.assign(shown, { width: canvas.width, height: canvas.height });
  shown.getContext('2d').drawImage(canvas, 0, 0);
  sel.el.querySelector('.crop-img').append(shown);
  renderCrop();
}
function renderCrop() {
  const [l, tp, r, b] = sel.crop.c;
  Object.assign(sel.el.querySelector('.crop').style, { left: pct(l), top: pct(tp), width: pct(r - l), height: pct(b - tp) });
  Object.assign(sel.el.querySelector('.crop-img canvas').style, { width: pct(1 / (r - l)), height: pct(1 / (b - tp)), left: pct(-l / (r - l)), top: pct(-tp / (b - tp)) });
}
function cropDrag(e) {
  const h = e.target.closest('.ch')?.dataset.h || (e.target.closest('.crop') ? 'move' : '');
  if (!h) return;
  const el = sel.el, r = el.getBoundingClientRect(), [l0, t0, r0, b0] = sel.crop.c, x0 = e.clientX, y0 = e.clientY, MIN = 0.04;
  el.setPointerCapture(e.pointerId);
  const move = m => {
    const dx = (m.clientX - x0) / r.width, dy = (m.clientY - y0) / r.height, c = sel.crop.c;
    if (h === 'move') {
      const mx = Math.min(1 - r0, Math.max(-l0, dx)), my = Math.min(1 - b0, Math.max(-t0, dy));
      c.splice(0, 4, l0 + mx, t0 + my, r0 + mx, b0 + my);
    } else {
      if (h.includes('l')) c[0] = Math.max(0, Math.min(r0 - MIN, l0 + dx));
      if (h.includes('r')) c[2] = Math.min(1, Math.max(l0 + MIN, r0 + dx));
      if (h.includes('t')) c[1] = Math.max(0, Math.min(b0 - MIN, t0 + dy));
      if (h.includes('b')) c[3] = Math.min(1, Math.max(t0 + MIN, b0 + dy));
    }
    renderCrop();
  };
  const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
  el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
}
async function endCrop(apply) {
  const { id, c, full } = sel.crop, f = items.get(sel.page)?.get(id);
  sel.crop = null;
  sel.el.classList.remove('cropping');
  sel.el.querySelector('.crop').remove();
  if (!f) return clearSel(); // deleted meanwhile (on another device)
  const was = N.cropOf(f);
  const r = c.map(v => Math.round(v * 1e4) / 1e4);
  if (apply && r.some((v, i) => Math.abs(v - was[i]) > 1e-4)) {
    await commit([[id, { crop: r, x: full.x + r[0] * full.w, y: full.y + r[1] * full.h, w: (r[2] - r[0]) * full.w, h: (r[3] - r[1]) * full.h }]]);
  }
  if (sel) drawSel();
}

async function paste(node, at, from = currentClip()) {
  if (!from) return;
  const c = from, pid = node.p.id, b = c.box;
  const list = N.copies(c.items.map(f => ({ ...f, id: '' })), pid, { dx: at.x - (b.x + b.w / 2), dy: at.y - (b.y + b.h / 2) }, z);
  // Images copied from another notebook: their files have to come along.
  if (c.from !== bookId) {
    try {
      const done = new Map();
      for (const [, f] of list) {
        if (f.type !== 'image') continue;
        if (!done.has(f.src)) {
          done.set(f.src, await sync.putFile(bookId, await sync.fileBlob(c.from, f.src)));
        }
        f.src = done.get(f.src);
      }
    } catch { return toast(t('pasteImageOffline')); }
  }
  deselectT(); clearSel();
  await commit(list);
  if (st.tool !== 'lasso' && st.tool !== 'text') Tools.setTool('lasso');
  select(pid, list.map(([id]) => id));
}
// The dock's Paste goes to the half written in last, like undo.
Tools.on('paste', () => {
  if (splitFocus && split) return toPane({ papery: 'paste' });
  const { node, x, y } = visibleCentre();
  paste(node, { x, y });
});
Tools.on('tool', () => { if (st.tool !== 'lasso') clearSel(); if (st.tool !== 'text') { endText(); deselectT(); } });
Tools.on('style', () => {
  if (!selT || st.tool !== 'text') return;
  const node = byEl.get(selT.closest('.page'));
  // Shown at once (and that's what typing saves when it ends); a box not being typed in saves it now.
  styleText(selT, { ...textFields(selT), font: st.font, color: Tools.colorOf('text') }, node.p);
  if (selT.dataset.id && selT !== editing) commit([[selT.dataset.id, { font: st.font, color: Tools.colorOf('text') }]]);
});

/* ---------- text boxes ---------- */
let selT = null, editing = null;
const PT = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64];
function newText(node, p) {
  const el = document.createElement('div');
  el.className = 'tbox';
  el.innerHTML = '<div class="tb-text"></div>';
  node.el.append(el);
  const w = Math.max(node.p.w * 0.25, Math.min(node.p.w * 0.5, node.p.w - p.x - 8));
  styleText(el, { x: p.x, y: p.y - st.pt * 0.3528 * 0.7, w, pt: st.pt, color: Tools.colorOf('text'), font: st.font }, node.p);
  selectT(el); editT(el);
}
const textFields = el => {
  const node = byEl.get(el.closest('.page')), p = node.p;
  return { x: (parseFloat(el.style.left) / 100) * p.w, y: (parseFloat(el.style.top) / 100) * p.h, w: (parseFloat(el.style.width) / 100) * p.w, pt: +el.dataset.pt, color: el.dataset.color, font: el.dataset.font };
};
function selectT(el) {
  if (selT === el) return;
  deselectT();
  selT = el;
  el.classList.add('sel');
  const pt = +el.dataset.pt;
  el.insertAdjacentHTML('beforeend', `<span class="tb-ui tb-w" title="${esc(t('width'))}"></span><span class="tb-ui tb-s" title="${esc(t('resize'))}"></span>${selBar().replace('class="sel-bar">',
    `class="tb-ui sel-bar"><button data-a="smaller" aria-label="${esc(t('smaller'))}"><span class="aa sm">A</span></button><output class="pt">${pt}</output><button data-a="bigger" aria-label="${esc(t('bigger'))}"><span class="aa">A</span></button><span class="bar-sep"></span><button data-a="edit" aria-label="${esc(t('editText'))}">${icon('text')}</button><span class="bar-sep"></span>`)}`);
}
function deselectT() {
  if (!selT) return;
  const el = selT;
  if (editing === el) endText(); // typing in a box that's no longer selected would take keys meant for the new selection
  selT = null;
  el.classList.remove('sel');
  el.querySelectorAll('.tb-ui').forEach(u => u.remove());
}
function editT(el) {
  const tx = el.querySelector('.tb-text');
  editing = el;
  el.classList.add('editing');
  try { tx.contentEditable = 'plaintext-only'; } catch { tx.contentEditable = 'true'; } // older Firefox has no plaintext-only
  tx.focus();
  getSelection().selectAllChildren(tx); getSelection().collapseToEnd();
}
// Ends typing: a new box with text is created, a changed one saved, an emptied one deleted.
function endText() {
  const el = editing;
  if (!el) return;
  editing = null;
  const tx = el.querySelector('.tb-text'), text = tx.innerText.replace(/\n$/, '');
  el.classList.remove('editing');
  tx.contentEditable = 'false';
  const id = el.dataset.id, f = id && doc.fields(id);
  if (!text.trim()) {
    if (selT === el) deselectT();
    el.remove();
    if (f && !f.del) commit([[id, { del: true }]]);
    return;
  }
  if (!id) {
    el.dataset.id = newId();
    return commit([[el.dataset.id, { type: 'text', page: el.closest('.page').dataset.id, z: z(), ...textFields(el), text }]]);
  }
  if (!f) return;
  // A− / A+ and the handles work while typing too; save whatever changed along with the text.
  const cur = { ...textFields(el), text }, set = {};
  for (const k of ['text', 'x', 'y', 'w', 'pt', 'font', 'color']) if (cur[k] !== f[k] && !(typeof cur[k] === 'number' && Math.abs(cur[k] - f[k]) < 0.01)) set[k] = cur[k];
  if (Object.keys(set).length) commit([[id, set]]);
}
function setPt(el, dir) {
  const pt = +el.dataset.pt, next = dir > 0 ? PT.find(x => x > pt) ?? PT.at(-1) : PT.findLast(x => x < pt) ?? PT[0];
  st.pt = next;
  const node = byEl.get(el.closest('.page'));
  el.dataset.pt = next;
  el.style.fontSize = `${ptToCqw(next, node.p)}cqw`;
  el.querySelector('.sel-bar .pt').textContent = next;
  if (el.dataset.id && el !== editing) commit([[el.dataset.id, { pt: next }]]);
}
// Pointer on a box (text or lasso tool): drag to move, the side handle sets the width, the corner one
// scales; a tap selects, a second tap types.
$('pages').addEventListener('pointerdown', e => {
  const el = e.target.closest('.tbox');
  if (!el || e.target.closest('.sel-bar')) return;
  if (el === editing && e.target.closest('.tb-text')) return; // placing the caret
  e.preventDefault(); e.stopPropagation();
  clearSel(); Tools.closePops();
  if (editing && editing !== el) endText();
  const node = byEl.get(el.closest('.page')), W = node.el.clientWidth, H = node.el.clientHeight;
  const kind = e.target.closest('.tb-w') ? 'w' : e.target.closest('.tb-s') ? 's' : 'move';
  const start = { cx: e.clientX, cy: e.clientY, l: el.offsetLeft, t: el.offsetTop, w: el.offsetWidth, fs: parseFloat(el.style.fontSize), pt: +el.dataset.pt };
  let moved = false;
  el.setPointerCapture(e.pointerId);
  const move = m => {
    const dx = (m.clientX - start.cx) / zoom, dy = (m.clientY - start.cy) / zoom; // in the page's own (unzoomed) px
    if (!moved && Math.hypot(dx, dy) < 4) return;
    if (!moved) { moved = true; selectT(el); }
    if (kind === 'w') el.style.width = `${(Math.max(30, start.w + dx) / W) * 100}%`;
    else if (kind === 's') {
      const f = Math.max(0.25, (start.w + dx) / start.w);
      el.style.width = `${((start.w * f) / W) * 100}%`; el.style.fontSize = `${start.fs * f}cqw`; el.dataset.pt = Math.round(start.pt * f * 10) / 10;
      el.querySelector('.sel-bar .pt').textContent = Math.round(start.pt * f);
    } else { el.style.left = `${((start.l + dx) / W) * 100}%`; el.style.top = `${((start.t + dy) / H) * 100}%`; }
  };
  const up = () => {
    el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
    if (moved) {
      if (kind === 's') st.pt = +el.dataset.pt;
      const f = textFields(el);
      if (el.dataset.id && el !== editing) commit([[el.dataset.id, kind === 'move' ? { x: f.x, y: f.y } : kind === 'w' ? { w: f.w } : { w: f.w, pt: f.pt }]]);
      return;
    }
    if (selT === el && st.tool === 'text') editT(el); // second tap: type
    else selectT(el);
  };
  el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
});
// A− / A+ while typing must not take the caret out of the box.
$('pages').addEventListener('mousedown', e => { if (e.target.closest('.tbox.editing .sel-bar')) e.preventDefault(); });
// Picking a font or colour (the dock, its pop-ups) mustn't end typing: those taps don't take the focus,
// and if one still does, that's no reason to end either.
const keepsTyping = el => !!el?.closest?.('#dock, .pop');
$('pages').addEventListener('focusout', e => { if (editing && e.target.closest('.tbox') === editing && !editing.contains(e.relatedTarget) && !keepsTyping(e.relatedTarget)) endText(); });
document.addEventListener('mousedown', e => { if (editing && keepsTyping(e.target) && !e.target.closest('input, textarea, select')) e.preventDefault(); });
$('pages').addEventListener('keydown', e => { if (e.key === 'Escape' && editing) { e.preventDefault(); endText(); } });
// Switching apps ends typing, so the text is saved. (Leaving through a link already ended it on the tap.)
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') endText(); });

// ⌘V pastes what was copied in Papery; text copied in another app since then becomes a text box.
document.addEventListener('paste', e => {
  if (e.target.closest?.('[contenteditable], input, textarea') || readOnly || document.querySelector('.scrim')) return;
  const text = e.clipboardData?.getData('text/plain');
  const c = currentClip();
  if (!text && !c) return;
  e.preventDefault();
  const { node, x, y } = visibleCentre();
  if (c && (!text || text === c.text)) return paste(node, { x, y });
  const w = node.p.w * 0.5;
  setClip({ items: [{ type: 'text', page: node.p.id, z: '', x: 0, y: 0, w, text, pt: st.pt, color: Tools.colorOf('text'), font: st.font }], box: { x: 0, y: 0, w, h: 10 }, from: bookId, text });
  paste(node, { x, y });
});

/* ---------- images ---------- */
$('imgInput').addEventListener('change', e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (file) insertImage(file);
});
// A picture onto a page, centred on `at` ({ node, x, y } in page mm; the middle of the view if not given).
async function insertImage(file, at = visibleCentre()) {
  let blob, w, h;
  try { ({ blob, w, h } = await prepareImage(file)); } catch { return toast(t('imageUnreadable')); }
  let src;
  try { src = await sync.putFile(bookId, blob); } catch (err) { return toast(err.status ? err.message : t('fileNotKept')); }
  const { node, x, y } = at, p = node.p;
  const s = Math.min(1, (p.w * 0.6) / w, (p.h * 0.5) / h);
  const id = newId();
  const inside = (v, room) => Math.max(0, Math.min(room, v)); // on the page, also when dropped near its edge
  await commit([[id, { type: 'image', page: p.id, z: z(), x: inside(x - (w * s) / 2, p.w - w * s), y: inside(y - (h * s) / 2, p.h - h * s), w: w * s, h: h * s, src }]]);
  Tools.setTool('lasso');
  select(p.id, [id]);
}
// Big photos are scaled to 2400 px on the long side; the size in mm assumes 150 dpi.
async function prepareImage(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 2400 / Math.max(bmp.width, bmp.height)), W = Math.round(bmp.width * k), H = Math.round(bmp.height * k);
  let blob = file;
  if (k < 1 || !['image/png', 'image/jpeg'].includes(file.type)) { // other formats become PNG/JPEG, which PDFs can hold
    const c = Object.assign(document.createElement('canvas'), { width: W, height: H });
    c.getContext('2d').drawImage(bmp, 0, 0, W, H);
    const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
    blob = await new Promise(ok => c.toBlob(ok, type, 0.88));
    if (!blob) throw new Error('encode');
  }
  bmp.close();
  return { blob, w: (W / 150) * 25.4, h: (H / 150) * 25.4 };
}

/* ---------- adding and changing pages ---------- */
const blankLike = p => ({ paper: p.paper, color: p.color, w: p.w, h: p.h });
async function addPage(at, fields) {
  const [id, f] = N.newPage(pages, at, fields);
  await commit([[id, f]]);
  showId(id);
  return id;
}
function pageSheet({ title: ttl, ok, page, where }) {
  const paperBtn = (v, color) => `<button type="button" class="paper-opt" aria-pressed="${v === page.paper}" data-v="${v}"><span class="pp" style="aspect-ratio:${page.w}/${page.h}">${pageSVG({ ...page, paper: v, color })}</span>${esc(t(v))}</button>`;
  return sheet({
    title: ttl, ok, width: 500,
    body: `<div class="pdf-opts">${where ? `<div class="seg full" data-group id="pgWhere">${['before', 'after', 'end'].map(w => `<button type="button" data-v="${w}" aria-pressed="${w === 'after'}">${esc(t(`where_${w}`))}</button>`).join('')}</div>` : ''}
      <span class="eyebrow">${esc(t('paper'))}</span><div class="paper-opts" data-group id="pgPaper">${PAPERS.map(v => paperBtn(v, page.color)).join('')}</div>
      <span class="eyebrow">${esc(t('paperColour'))}</span><div class="seg full" data-group id="pgColor">${Object.keys(PAPER_COLORS).map(c => `<button type="button" data-v="${c}" aria-pressed="${c === page.color}">${esc(t(c))}</button>`).join('')}</div>
      ${where ? `<span class="eyebrow">${esc(t('fromSource'))}</span><div class="src-opts" id="pgSrc">${[['image', 'image', 'srcImage', ''], ['scan', 'scan', 'srcScan', 'touch-only'], ['photo', 'camera', 'srcPhoto', 'touch-only'], ['pdf', 'pdf', 'srcPdf', '']]
        .map(([v, ic, label, cls]) => `<button type="button" class="${cls}" data-src="${v}">${icon(ic)}${esc(t(label))}</button>`).join('')}</div>` : ''}</div>`,
    onOpen({ form, close }) {
      // A page from a picture or a PDF: the file picker has to open within this tap, so it opens from here.
      form.querySelector('#pgSrc')?.addEventListener('click', e => {
        const src = e.target.closest('[data-src]')?.dataset.src;
        if (!src) return;
        fromSource(src, form.querySelector('#pgWhere [aria-pressed="true"]').dataset.v);
        close(null);
      });
      // The paper previews follow the colour.
      form.querySelector('#pgColor').addEventListener('pick', e => form.querySelectorAll('.paper-opt .pp').forEach(pp => { pp.innerHTML = pageSVG({ ...page, paper: pp.parentElement.dataset.v, color: e.detail.dataset.v }); }));
    },
    value: ({ form }) => ({
      where: form.querySelector('#pgWhere [aria-pressed="true"]')?.dataset.v,
      paper: form.querySelector('#pgPaper [aria-pressed="true"]').dataset.v,
      color: form.querySelector('#pgColor [aria-pressed="true"]').dataset.v,
    }),
  });
}
async function addPageSheet() {
  const i = current(), page = pages[i];
  const r = await pageSheet({ title: t('addPage'), ok: t('add'), page, where: true });
  if (r) addPage(r.where === 'before' ? i : r.where === 'after' ? i + 1 : pages.length, { ...blankLike(page), paper: r.paper, color: r.color });
}
// The scan sheet: the photo with four corners to drag, Colour or Document, then the flat page as a JPEG.
// Resolves to { blob, w, h } (w, h in px) or null.
// Where the sheet is, found on a small copy of the photo (enough for a first guess you can correct).
function sheetIn(bmp) {
  const k = 256 / Math.max(bmp.width, bmp.height), w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const ctx = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, w, h);
  return findSheet(ctx.getImageData(0, 0, w, h).data, w, h);
}
function scanSheet(bmp) {
  const k = Math.min(1, 3000 / Math.max(bmp.width, bmp.height)), SW = Math.round(bmp.width * k), SH = Math.round(bmp.height * k);
  const quad = sheetIn(bmp) || [[0.06, 0.06], [0.94, 0.06], [0.94, 0.94], [0.06, 0.94]].map(([x, y]) => ({ x, y })); // fractions of the photo
  return sheet({
    title: t('scanTitle'), sub: t('scanSub'), ok: t('scanGo'), width: 560, cls: 'scan',
    body: `<div class="scan-stage" style="aspect-ratio:${SW}/${SH};width:min(100%, calc(58vh * ${(SW / SH).toFixed(4)}))"><canvas></canvas><svg viewBox="0 0 1 1" preserveAspectRatio="none"><path/></svg>${quad.map((_, i) => `<span class="sc" data-i="${i}"></span>`).join('')}</div>
      <div class="seg full" data-group id="scanMode"><button type="button" data-v="doc" aria-pressed="true">${esc(t('scanDoc'))}</button><button type="button" data-v="colour" aria-pressed="false">${esc(t('scanColour'))}</button></div>`,
    onOpen({ form }) {
      const stage = form.querySelector('.scan-stage'), c = stage.querySelector('canvas');
      const pk = Math.min(1, 1200 / SW); // the preview needn't be sharper than the screen
      Object.assign(c, { width: Math.round(SW * pk), height: Math.round(SH * pk) });
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      const draw = () => {
        stage.querySelector('path').setAttribute('d', `M${quad.map(p => `${p.x} ${p.y}`).join('L')}Z`);
        stage.querySelectorAll('.sc').forEach((h, i) => Object.assign(h.style, { left: `${quad[i].x * 100}%`, top: `${quad[i].y * 100}%` }));
      };
      draw();
      stage.addEventListener('pointerdown', e => {
        const h = e.target.closest('.sc');
        if (!h) return;
        e.preventDefault();
        h.setPointerCapture(e.pointerId);
        const i = +h.dataset.i, r = stage.getBoundingClientRect();
        const move = m => {
          quad[i] = { x: Math.min(1, Math.max(0, (m.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (m.clientY - r.top) / r.height)) };
          draw();
        };
        const up = () => { h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up); };
        h.addEventListener('pointermove', move); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
      });
    },
    async value({ form }) {
      const src = Object.assign(document.createElement('canvas'), { width: SW, height: SH }), sx = src.getContext('2d');
      sx.drawImage(bmp, 0, 0, SW, SH);
      const q = quad.map(p => ({ x: p.x * SW, y: p.y * SH }));
      if (!convex(q)) throw new Error(t('scanCorners'));
      const { w, h } = flatSize(q);
      let px = warp(sx.getImageData(0, 0, SW, SH), q, w, h);
      if (form.querySelector('#scanMode [aria-pressed="true"]').dataset.v === 'doc') px = documentLook(px, w, h);
      const out = Object.assign(document.createElement('canvas'), { width: w, height: h });
      out.getContext('2d').putImageData(new ImageData(px, w, h), 0, 0);
      const blob = await new Promise(ok => out.toBlob(ok, 'image/jpeg', 0.85));
      if (!blob) throw new Error(t('scanUnreadable'));
      return { blob, w, h };
    },
  });
}

// Pages from a picture (from the device, the camera, or a scan) and from PDFs, at the place picked.
let srcWhere = 'after';
const picInput = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', hidden: true });
document.body.append(picInput);
function fromSource(src, where) {
  srcWhere = where;
  if (src === 'pdf') return $('pdfInput').click();
  picInput.dataset.src = src;
  picInput.toggleAttribute('capture', src !== 'image'); // the camera straight away (tablets and phones)
  if (src !== 'image') picInput.setAttribute('capture', 'environment');
  picInput.click();
}
const whereAt = w => (w === 'before' ? current() : w === 'after' ? current() + 1 : pages.length);
picInput.addEventListener('change', async () => {
  const file = picInput.files[0], at = whereAt(srcWhere), base = pages[current()]; // (pages may change while the scan sheet is open)
  picInput.value = '';
  if (!file) return;
  let pic;
  try {
    if (picInput.dataset.src === 'scan') {
      const bmp = await createImageBitmap(file);
      pic = await scanSheet(bmp);
      bmp.close();
      if (!pic) return;
    } else pic = await prepareImage(file);
  } catch { return toast(t('imageUnreadable')); }
  let img;
  try { img = await sync.putFile(bookId, pic.blob); } catch (err) { return toast(err.status ? err.message : t('fileNotKept')); }
  // The picture fills the page: as long as the current page, in the picture's shape.
  const long = Math.max(base.w, base.h), r = pic.w / pic.h;
  const [w, h] = r >= 1 ? [long, long / r] : [long * r, long];
  addPage(Math.min(at, pages.length), { paper: 'blank', color: 'white', w: Math.round(w * 10) / 10, h: Math.round(h * 10) / 10, img });
});
async function paperSheet() {
  const page = pages[current()];
  const r = await pageSheet({ title: t('changePaper'), ok: t('save'), page });
  if (r && (r.paper !== page.paper || r.color !== page.color)) commit([[page.id, { paper: r.paper, color: r.color }]]);
}
// Copies of pages (with everything on them), placed after the last of them. One undo step.
async function duplicatePages(ids) {
  const list = pages.filter(p => ids.includes(p.id));
  if (!list.length) return null;
  const at = pages.indexOf(list.at(-1)) + 1;
  const made = N.newPages(pages, at, list.map(p => ({ ...blankLike(p), ...(p.pdf ? { pdf: p.pdf, pdfPage: p.pdfPage } : {}), ...(p.img ? { img: p.img } : {}), ...(p.rot ? { rot: p.rot } : {}) })));
  const copies = list.flatMap((p, k) => N.copies(pageItems(p.id).map(([iid, x]) => ({ id: iid, ...x })), made[k][0], {}, z));
  const links = list.flatMap((p, k) => linksOn(p.id).map(([, f]) => [newId(), { ...f, page: made[k][0], z: z() }]));
  await commit([...made, ...copies, ...links]);
  return made[0][0];
}
async function duplicatePage() { showId(await duplicatePages([pages[current()].id])); }
// Deletes pages and what's on them; a notebook keeps at least one page. Undo brings all of it back.
async function deletePages(ids) {
  if (ids.length >= pages.length) return toast(t('lastPage'));
  clearSel(); endText();
  const onPage = id => Object.entries(doc.els).filter(([, f]) => (f.type === 'link' || f.type === 'outline') && f.page === id).map(([lid]) => lid);
  await commit(ids.flatMap(id => [[id, { del: true }], ...[...pageItems(id).map(([iid]) => iid), ...onPage(id)].map(iid => [iid, { del: true }])]));
  const undoId = history.undos.at(-1);
  toast(t(ids.length > 1 ? 'pagesDeleted' : 'pageDeleted', { n: ids.length }), t('undo'), () => {
    if (history.undos.at(-1) === undoId) step(() => history.undo()); // only if nothing else happened since
  });
}
const deletePage = () => deletePages([pages[current()].id]);
// Turns the page a quarter clockwise (portrait ↔ landscape), with everything on it (see N.turnPage). The
// pictures on it are turned pixel by pixel into new files, so they look the same everywhere. One undo step.
async function rotatePage() {
  const p = pages[current()];
  clearSel(); endText();
  const items = [...pageItems(p.id), ...linksOn(p.id)].map(([id, f]) => ({ id, ...f }));
  const turned = new Map(); // picture -> its turned copy
  try {
    for (const f of items) if (f.type === 'image' && !turned.has(f.src)) turned.set(f.src, await turnPicture(f.src));
  } catch (err) { return toast(err.status ? err.message : t('turnOffline')); }
  const ops = N.turnPage(p, items, f => textBox(f).h);
  for (const [id, set] of ops) { const f = items.find(x => x.id === id); if (f?.type === 'image') set.src = turned.get(f.src); }
  await commit(ops);
  showId(p.id);
}
async function turnPicture(src) {
  await waitBitmap(src);
  const bmp = bitmap(src);
  if (!bmp) throw new Error('not here');
  const c = Object.assign(document.createElement('canvas'), { width: bmp.height, height: bmp.width }), ctx = c.getContext('2d');
  ctx.translate(c.width, 0);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(bmp, 0, 0);
  const type = src.endsWith('.png') ? 'image/png' : 'image/jpeg';
  return sync.putFile(bookId, await new Promise(ok => c.toBlob(ok, type, 0.92)));
}
// Moves a page to sit before index `to` of the current order (pages.length: to the end).
async function movePage(id, to) {
  const rest = pages.filter(p => p.id !== id), from = pages.findIndex(p => p.id === id);
  const at = to > from ? to - 1 : to;
  if (at === from) return;
  await commit([[id, { pos: between(...N.slot(rest, at)) }]]);
}

// Pull to add: once the end is reached, further scrolling (wheel, trackpad or a finger) fills the ring;
// a full ring adds a page like the last one. Letting go early, or pausing, empties it again. Wheels only
// count after a short rest at the end, so a flick's momentum never adds pages.
let pull = 0, pullIdle = 0, armed = false, armT = 0, touchY = null;
const atEnd = () => {
  const s = $('scroll');
  return $('ed').classList.contains('flow-h') ? s.scrollLeft + s.clientWidth >= s.scrollWidth - 2 : s.scrollTop + s.clientHeight >= s.scrollHeight - 2;
};
function setPull(v) {
  pull = Math.max(0, v);
  const f = Math.min(1, pull / PULL);
  pullTile.style.setProperty('--p', f);
  pullTile.classList.toggle('ready', f >= 1);
  pullTile.querySelector('.pull-lbl').textContent = t(f >= 1 ? 'releaseToAdd' : 'pullToAdd');
}
setPull(0);
function pullDone() {
  if (pull >= PULL && !readOnly) { armed = false; addPage(pages.length, blankLike(pages.at(-1))); } // reading never adds pages
  setPull(0);
}
$('scroll').addEventListener('scroll', () => { if (!atEnd()) { armed = false; clearTimeout(armT); } }, { passive: true });
$('scroll').addEventListener('wheel', e => {
  if (e.ctrlKey || paged() || readOnly) return; // pinch on a trackpad: zoom
  const d = $('ed').classList.contains('flow-h') ? e.deltaX || e.deltaY : e.deltaY;
  if (d <= 0 || !atEnd()) return;
  if (!armed) { clearTimeout(armT); armT = setTimeout(() => (armed = true), 300); return; }
  setPull(pull + d);
  clearTimeout(pullIdle);
  pullIdle = setTimeout(pullDone, 260); // a wheel has no "release": a short pause counts as one
}, { passive: true });
$('scroll').addEventListener('touchstart', e => { touchY = !paged() && !readOnly && atEnd() && e.touches.length === 1 && e.touches[0].touchType !== 'stylus' ? e.touches[0] : null; }, { passive: true });
$('scroll').addEventListener('touchmove', e => {
  if (!touchY || e.touches.length !== 1 || !atEnd()) return;
  const tch = e.touches[0];
  setPull($('ed').classList.contains('flow-h') ? touchY.clientX - tch.clientX : touchY.clientY - tch.clientY);
}, { passive: true });
$('scroll').addEventListener('touchend', () => { if (touchY) { touchY = null; pullDone(); } });

/* ---------- zoom: a camera over the pages ---------- */
// The pages are laid out once, at the size that fits (100 %). Zoom scales all of it as one picture
// (pages and the gaps between them alike), inside a spacer as big as the zoomed pages, which the browser
// scrolls natively. So zooming is exact: the point under the fingers stays under them, live, on every
// move, and nothing is laid out again. After a zoom the canvases redraw sharp at the new size.
const MAX_ZOOM = 5; // 100 % (the page fits) is as far out as it goes
function camera() {
  const s = $('scroll'), pg = $('pages');
  pg.style.width = `${s.clientWidth}px`;
  pg.style.height = paged() ? `${s.clientHeight}px` : '';
  pg.style.transform = zoom === 1 ? '' : `scale(${zoom})`;
  $('sizer').style.width = `${pg.offsetWidth * zoom}px`;
  $('sizer').style.height = `${pg.offsetHeight * zoom}px`;
}
new ResizeObserver(() => camera()).observe($('pages')); // pages added or removed: the spacer follows

// `world`: the unzoomed point to keep at (ax, ay) on screen; by default whatever is there now.
function setZoom(next, ax, ay, world) {
  const s = $('scroll'), r = s.getBoundingClientRect();
  if (ax === undefined) { ax = r.left + r.width / 2; ay = r.top + r.height / 2; }
  world ||= { x: (s.scrollLeft + ax - r.left) / zoom, y: (s.scrollTop + ay - r.top) / zoom };
  zoom = Math.max(1, Math.min(MAX_ZOOM, next));
  camera();
  s.scrollLeft = world.x * zoom - (ax - r.left);
  s.scrollTop = world.y * zoom - (ay - r.top);
  $('zoomLbl').textContent = `${Math.round(zoom * 100)}%`;
  clearTimeout(setZoom.t);
  setZoom.t = setTimeout(() => { refit(); if (sel) { sel.stale = true; schedule(); } }, 120); // sharpen once the zoom rests
}
$('zoomIn').onclick = () => setZoom(zoom * 1.25);
$('zoomOut').onclick = () => setZoom(zoom / 1.25);
$('zoomLbl').onclick = () => setZoom(1);
$('scroll').addEventListener('wheel', e => { if (!e.ctrlKey) return; e.preventDefault(); setZoom(zoom * Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY); }, { passive: false });

// Two fingers: zoom around the spot where they started, and pan with them.
let pinch = null;
const mid = (a, b) => ({ x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2, d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1 });
$('scroll').addEventListener('touchstart', e => {
  if (e.touches.length !== 2 || act?.type === 'pen' || turning) return;
  if (act) cancelAct();
  if (swipe?.on) settle(0);
  swipe = null;
  const m = mid(...e.touches), s = $('scroll'), r = s.getBoundingClientRect();
  pinch = { d0: m.d, z0: zoom, world: { x: (s.scrollLeft + m.x - r.left) / zoom, y: (s.scrollTop + m.y - r.top) / zoom } };
}, { passive: true });
$('scroll').addEventListener('touchmove', e => {
  if (!pinch || e.touches.length !== 2) return;
  e.preventDefault();
  const m = mid(...e.touches);
  setZoom(pinch.z0 * (m.d / pinch.d0), m.x, m.y, pinch.world);
}, { passive: false });
$('scroll').addEventListener('touchend', e => { if (e.touches.length < 2) pinch = null; });
$('scroll').addEventListener('touchcancel', () => { pinch = null; });

// Tapping with two fingers undoes, with three redoes. A tap is quick and its fingers stay put, so a pinch or a pan
// never counts. Fingers only: the Pencil resting on the glass is no tap.
let taps = null;
const TAP_MS = 350, TAP_MOVE = 12;
$('scroll').addEventListener('touchstart', e => {
  // While typing in a text box, undo belongs to the text (as with the keyboard).
  if (readOnly || editing || [...e.touches].some(x => x.touchType === 'stylus')) { taps = null; return; }
  if (!taps) taps = { t0: now(), n: 0, at: new Map() };
  for (const x of e.changedTouches) taps.at.set(x.identifier, [x.clientX, x.clientY]);
  taps.n = Math.max(taps.n, e.touches.length);
}, { passive: true });
$('scroll').addEventListener('touchmove', e => {
  if (!taps) return;
  for (const x of e.changedTouches) {
    const [x0, y0] = taps.at.get(x.identifier) || [x.clientX, x.clientY];
    if (Math.hypot(x.clientX - x0, x.clientY - y0) > TAP_MOVE) taps.moved = true;
  }
}, { passive: true });
$('scroll').addEventListener('touchend', e => {
  if (!taps || e.touches.length) return;
  const { n, moved, t0 } = taps;
  taps = null;
  if (!moved && now() - t0 < TAP_MS && (n === 2 || n === 3)) $(n === 2 ? 'undo' : 'redo').click(); // the buttons' target (split view)
});
$('scroll').addEventListener('touchcancel', () => { taps = null; });

// Turning pages (horizontal flow, at 100 %): one finger drags the strip of pages, the neighbour comes in
// from the side, and on release it settles on the next page or back, depending on distance and speed.
// Zoomed in, one finger scrolls around the page instead. Past the last page, a long pull adds one.
let swipe = null;
$('scroll').addEventListener('touchstart', e => {
  swipe = null;
  if (!paged() || zoom !== 1 || turning || e.touches.length !== 1 || e.touches[0].touchType === 'stylus' || act || pinch || (fingerDraws() && e.target.closest('.page'))) return;
  const t = e.touches[0];
  swipe = { x: t.clientX, y: t.clientY, dx: 0, on: false, v: 0, t: e.timeStamp };
}, { passive: true });
$('scroll').addEventListener('touchmove', e => {
  if (!swipe || e.touches.length !== 1) return;
  const t = e.touches[0], dx = t.clientX - swipe.x, dy = t.clientY - swipe.y;
  if (!swipe.on) {
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
    if (Math.abs(dx) < Math.abs(dy)) { swipe = null; return; } // mostly up/down: not a page turn
    swipe.on = true;
  }
  e.preventDefault();
  const dt = Math.max(1, e.timeStamp - swipe.t);
  swipe.v = 0.7 * ((dx - swipe.dx) / dt) + 0.3 * swipe.v; // px/ms, smoothed: the flick speed at release
  swipe.dx = dx; swipe.t = e.timeStamp;
  const edge = (dx > 0 && curIdx === 0) || (dx < 0 && curIdx === pages.length - 1);
  $('pages').style.setProperty('--swipe', `${edge ? dx / 3 : dx}px`); // no page there: it only gives a little
});
$('scroll').addEventListener('touchend', () => {
  const sw = swipe;
  swipe = null;
  if (!sw?.on) return;
  const vw = $('scroll').clientWidth, dir = sw.dx < 0 ? 1 : -1, from = parseFloat($('pages').style.getPropertyValue('--swipe') || 0);
  const go = Math.abs(sw.dx) > vw * 0.33 || (Math.abs(sw.v) > 0.35 && Math.sign(sw.v) === -dir);
  if (go && dir > 0 && curIdx === pages.length - 1) {
    if (Math.abs(sw.dx) > vw * 0.4 && !readOnly) { settle(0); addPage(pages.length, blankLike(pages.at(-1))); return; }
    return settle(0);
  }
  if (go && curIdx + dir >= 0 && curIdx + dir < pages.length) return turnPage(curIdx + dir, from, sw.v);
  settle(0);
});
$('scroll').addEventListener('touchcancel', () => { if (swipe?.on) settle(0); swipe = null; });

// Trackpads and mouse wheels turn pages at 100 %: one page per flick.
let wheelSum = 0, wheelT = 0;
$('scroll').addEventListener('wheel', e => {
  if (!paged() || e.ctrlKey || zoom !== 1 || turning) return;
  wheelSum += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
  clearTimeout(wheelT);
  wheelT = setTimeout(() => (wheelSum = 0), 250);
  if (Math.abs(wheelSum) < 100) return;
  const i = curIdx + Math.sign(wheelSum);
  wheelSum = -1e9 * Math.sign(wheelSum); // the rest of this flick's momentum doesn't count
  turnPage(i);
}, { passive: true });

// Safari's own page zoom stays off in the editor: it would scale the whole app, toolbar included.
for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, e => e.preventDefault(), { passive: false });
document.addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
// Pencil on iPad: Safari would scroll while writing. Fingers keep scrolling (unless they draw).
$('pages').addEventListener('touchstart', e => { if (readOnly) return; if ([...e.touches].some(x => x.touchType === 'stylus') || (fingerDraws() && e.touches.length === 1 && e.target.closest('.page'))) e.preventDefault(); }, { passive: false });
$('pages').addEventListener('touchmove', e => { if (act) e.preventDefault(); }, { passive: false });

/* ---------- importing a PDF ---------- */
const range = (n, from = 1, to = n) => `<div class="range-row"><input class="field" name="from" type="number" min="1" max="${n}" value="${from}" aria-label="${esc(t('fromPage'))}"><span>${esc(t('to'))}</span><input class="field" name="to" type="number" min="1" max="${n}" value="${to}" aria-label="${esc(t('toPage'))}"></div>`;
const seg = (id, opts, cur) => `<div class="seg full" data-group id="${id}">${opts.map(([v, label]) => `<button type="button" data-v="${v}" aria-pressed="${v === cur}">${label}</button>`).join('')}</div>`;
const picked = (form, id) => form.querySelector(`#${id} [aria-pressed="true"]`)?.dataset.v;
// "Choose" enables the page range; "All" keeps it visible but greyed out, so the sheet keeps its height.
function rangeToggle(form, segId, value) {
  const set = () => form.querySelectorAll('.range-row input').forEach(i => (i.disabled = picked(form, segId) !== value));
  form.querySelector(`#${segId}`).addEventListener('pick', set);
  set();
}
const readRange = (form, n) => {
  const from = Math.max(1, Math.min(n, Math.round(+form.from.value) || 1));
  return [from, Math.max(from, Math.min(n, Math.round(+form.to.value) || from))];
};

$('pdfInput').addEventListener('change', e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (file) importPdf(file);
});
// A PDF's pages into the notebook, around page `i` (asks which pages and where).
async function importPdf(file, i = current()) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let pdf;
  try { pdf = await openPdf(bytes.slice()); } catch { return toast(t('pdfUnreadable')); } // pdf.js takes over the buffer it gets: hand it a copy
  const n = pdf.numPages;
  const r = await sheet({
    title: t('importPdf'), sub: file.name, ok: t('insertPages'), width: 440,
    body: `<div class="pdf-opts"><span class="eyebrow">${esc(t('pagesTitle'))}</span>
      ${seg('pdfRange', [['all', `${esc(t('allPages'))} <small>${n}</small>`], ['some', esc(t('choosePages'))]], 'all')}${range(n)}
      <span class="eyebrow">${esc(t('insert'))}</span>${seg('pdfWhere', ['before', 'after', 'end'].map(w => [w, esc(t(`where_${w}`))]), srcWhere)}</div>`,
    onOpen: ({ form }) => rangeToggle(form, 'pdfRange', 'some'),
    value: async ({ form }) => {
      const [from, to] = picked(form, 'pdfRange') === 'some' ? readRange(form, n) : [1, n];
      const where = picked(form, 'pdfWhere');
      let src;
      try { src = await sync.putFile(bookId, new Blob([bytes], { type: 'application/pdf' })); } catch (err) { throw new Error(err.status ? err.message : t('fileNotKept')); }
      pdfs.set(src, Promise.resolve(pdf));
      return { list: await pdfPages(src, pdf, from, to), at: where === 'before' ? i : where === 'after' ? i + 1 : pages.length };
    },
  });
  if (!r) return;
  const ops = N.newPages(pages, r.at, r.list);
  await commit([...ops, ...(await outlineOps(pdf, ops))]);
  toast(t('pagesInserted', { n: ops.length }));
  showId(ops[0][0]);
}

// Files dragged in from another app (Files beside Papery on an iPad, the desktop): a picture lands where
// it's dropped, a PDF's pages go after the page it's dropped on.
// Not while reading or with a sheet open. Files dropped there, or anywhere outside the pages, are refused
// rather than left to the browser, which would open the file in place of the notebook.
const hasFiles = e => e.dataTransfer?.types.includes('Files');
const draggingFiles = e => hasFiles(e) && !readOnly && !document.querySelector('.scrim');
document.addEventListener('dragover', e => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'none'; } });
document.addEventListener('drop', e => { if (hasFiles(e)) e.preventDefault(); });
$('scroll').addEventListener('dragover', e => { if (draggingFiles(e)) { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'; } });
$('scroll').addEventListener('drop', async e => {
  if (!draggingFiles(e)) return;
  e.preventDefault();
  const pageEl = document.elementFromPoint(e.clientX, e.clientY)?.closest('.page'), node = pageEl && byEl.get(pageEl);
  let at = visibleCentre(), index = current();
  if (node) {
    const r = node.el.getBoundingClientRect(), k = mmPerPx(node);
    at = { node, x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k };
    index = pages.findIndex(p => p.id === node.p.id);
  }
  for (const file of e.dataTransfer.files) {
    if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) { srcWhere = 'after'; await importPdf(file, index); }
    else if (file.type.startsWith('image/')) await insertImage(file, at);
    else toast(t('dropWhat'));
  }
});

/* ---------- export ---------- */
// One page as a picture, at 200 dpi: paper, PDF page, ink, images and text, as on screen.
async function pageImage(p, paper, type) {
  const k = Math.min(200 / 25.4, Math.sqrt(MAX_PX / (p.w * p.h))); // px per mm
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(p.w * k), height: Math.round(p.h * k) });
  // Without the paper (or under a PDF page) the page is white, and so is what the ink is drawn for.
  const ctx = c.getContext('2d'), dark = paper && N.darkPaper(p);
  ctx.fillStyle = paper && !p.pdf ? (PAPER_COLORS[p.color] || PAPER_COLORS.white).bg : '#FFFFFF';
  ctx.fillRect(0, 0, c.width, c.height);
  if (p.pdf) {
    const bg = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height });
    await (await drawPage(await pdfOf(p.pdf), p.pdfPage, bg, null, N.turnOf(p))).promise;
    ctx.drawImage(bg, 0, 0);
  } else if (paper) {
    const img = new Image();
    img.src = URL.createObjectURL(new Blob([pageSVG(p).replace('<svg ', `<svg xmlns="http://www.w3.org/2000/svg" width="${c.width}" height="${c.height}" `)], { type: 'image/svg+xml' }));
    await img.decode();
    ctx.drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(img.src);
  }
  ctx.setTransform(k, 0, 0, k, 0, 0);
  await paintItems(ctx, p, dark);
  return new Promise(ok => c.toBlob(ok, type, 0.9));
}
// Ink, images and text of a page onto a canvas already scaled to page mm.
async function paintItems(ctx, p, dark = N.darkPaper(p)) {
  const list = pageItems(p.id).map(([, f]) => f);
  await Promise.all([...list.filter(f => f.type === 'image').map(f => waitBitmap(f.src)), p.img && waitBitmap(p.img)]);
  drawPageImg(ctx, p);
  for (const f of list) {
    if (f.type === 'text') drawTextBox(ctx, f, dark);
    else drawItem(ctx, f, dark);
  }
}
// A thumbnail: the page's PDF slide (if any), ink, images and text; the paper itself is the SVG under it.
async function drawThumb(p, c) {
  const ctx = c.getContext('2d'), k = c.width / p.w;
  if (p.pdf) {
    const bg = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height });
    await (await drawPage(await pdfOf(p.pdf), p.pdfPage, bg, null, N.turnOf(p))).promise.catch(() => {});
    ctx.drawImage(bg, 0, 0);
  }
  ctx.setTransform(k, 0, 0, k, 0, 0);
  await paintItems(ctx, p);
}
const waitBitmap = src => (bitmap(src), Promise.resolve(bitmaps.get(src)).catch(() => null));
// Text boxes on a canvas: the editor's fonts and wrapping (inside the box's padding).
const FAMILY = { sans: '"Schibsted Grotesk", sans-serif', hand: '"Caveat", cursive', mono: '"Spline Sans Mono", monospace' };
function drawTextBox(ctx, f, dark) {
  const size = f.pt * 0.3528 * (f.font === 'hand' ? 1.3 : 1), pad = { x: 0.3 * size, y: 0.2 * size }, lh = size * 1.3;
  ctx.font = `${size}px ${FAMILY[f.font] || FAMILY.sans}`;
  ctx.fillStyle = Ink.inkOn(f.color, dark);
  ctx.textBaseline = 'alphabetic';
  N.wrapText(f.text, f.w - 2 * pad.x, str => ctx.measureText(str).width)
    .forEach((line, i) => ctx.fillText(line, f.x + pad.x, f.y + pad.y + size * 0.95 + i * lh));
}
// Hands a file to the person: the share sheet where there is one (HTTPS only), else a download.
async function deliver(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try { return await navigator.share({ files: [file], title: name }); } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
async function exportSheet(ids = null) {
  await document.fonts.ready;
  const n = pages.length, i = current(), preset = Array.isArray(ids) && ids.length ? pages.filter(p => ids.includes(p.id)) : null;
  const safe = title().replace(/[\\/:*?"<>|]/g, '-');
  await sheet({
    title: t('export'), sub: title(), ok: t('download'), width: 520,
    body: `<div class="pdf-opts"><span class="eyebrow">${esc(t('pagesTitle'))}</span>
      ${seg('exWhat', [['all', `${esc(t('wholeNotebook'))} <small>${n}</small>`], preset ? ['sel', `${esc(t('selectedPages'))} <small>${preset.length}</small>`] : ['cur', `${esc(t('thisPage'))} <small>${i + 1}</small>`], ['some', esc(t('choosePages'))]], preset ? 'sel' : 'all')}${range(n, i + 1, i + 1)}
      <span class="eyebrow">${esc(t('format'))}</span>${seg('exFmt', [['pdf', 'PDF'], ['png', 'PNG'], ['jpg', 'JPG']], 'pdf')}
      <span class="muted" id="exHint" style="font-size:12.5px"></span>
      <div class="toggle-row"><span><b>${esc(t('includePaper'))}</b></span><button type="button" class="switch" role="switch" id="exPaper" aria-checked="true"></button></div></div>`,
    onOpen({ form }) {
      rangeToggle(form, 'exWhat', 'some');
      form.querySelector('#exPaper').addEventListener('click', e => e.currentTarget.setAttribute('aria-checked', e.currentTarget.getAttribute('aria-checked') !== 'true'));
      const hint = () => { form.querySelector('#exHint').textContent = picked(form, 'exFmt') !== 'pdf' ? t('imageOnePage') : ''; };
      form.querySelector('#exFmt').addEventListener('pick', () => {
        // PNG and JPG are one page: from "whole notebook" (more than one page) to "this page"
        if (picked(form, 'exFmt') !== 'pdf' && picked(form, 'exWhat') === 'all' && n > 1) form.querySelector('#exWhat [data-v="cur"], #exWhat [data-v="sel"]')?.click();
        hint();
      });
      hint();
    },
    value: async ({ form }) => {
      const what = picked(form, 'exWhat'), fmt = picked(form, 'exFmt'), paper = form.querySelector('#exPaper').getAttribute('aria-checked') === 'true';
      const [from, to] = what === 'all' ? [1, n] : what === 'cur' ? [i + 1, i + 1] : what === 'sel' ? [0, 0] : readRange(form, n);
      const chosen = what === 'sel' ? preset : pages.slice(from - 1, to);
      const nums = chosen.map(p => pages.indexOf(p) + 1);
      const suffix = chosen.length === n ? '' : chosen.length === 1 ? ` - ${t('pageN', { n: nums[0] })}` : ` - ${nums.length === nums.at(-1) - nums[0] + 1 ? `${nums[0]}-${nums.at(-1)}` : t('pagesN', { n: nums.length })}`;
      if (fmt === 'pdf') {
        // Built by the server, so it's the same PDF the PDF folder gets.
        let r;
        try { r = await fetch(`api/docs/${encodeURIComponent(bookId)}/pdf?pages=${chosen.map(p => p.id).join(',')}&paper=${paper ? 1 : 0}`, { credentials: 'same-origin' }); }
        catch { throw new Error(t('exportOffline')); }
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`);
        await deliver(await r.blob(), `${safe}${suffix}.pdf`);
      } else {
        if (chosen.length !== 1) throw new Error(t('imageOnePage'));
        const type = fmt === 'png' ? 'image/png' : 'image/jpeg';
        await deliver(await pageImage(chosen[0], paper, type), `${safe}${suffix}.${fmt}`);
      }
      return true;
    },
  });
}
$('shareBtn').addEventListener('click', () => exportSheet());

/* ---------- split view ---------- */
// A second notebook (or this one again) on the right. It's a whole editor in a frame, in "pane" mode:
// pages only; this window's bar and dock drive both (tool settings reach it through localStorage events).
// Remembered per device.
let split = null, splitFocus = false; // { id, frame, undo: [canUndo, canRedo] }
const SPLIT = `papery-split-${sync.me.name}`;
function setSplit(id, k) {
  const pane = $('pane2');
  if (!id) {
    split = null; splitFocus = false;
    pane.hidden = true; pane.innerHTML = '';
    $('ed').classList.remove('split');
    try { localStorage.removeItem(SPLIT); } catch { /* blocked */ }
    return syncUndo();
  }
  if (k) $('ed').style.setProperty('--split', k);
  const frame = document.createElement('iframe');
  frame.className = 'pane2-frame';
  frame.title = lib.els[id]?.name || t('untitled');
  frame.src = `editor.html?doc=${encodeURIComponent(id)}&pane=1`;
  pane.replaceChildren(frame);
  pane.hidden = false;
  split = { id, frame, undo: [false, false] };
  $('ed').classList.add('split');
  try { localStorage.setItem(SPLIT, JSON.stringify({ id, k: +getComputedStyle($('ed')).getPropertyValue('--split') || 0.5 })); } catch { /* blocked */ }
}
addEventListener('message', e => {
  if (e.origin !== location.origin || !e.data?.papery) return;
  const m = e.data;
  if (PANE && e.source === parent) { // the main window asks this half to undo, redo or paste
    if (m.papery === 'undo') step(() => history.undo());
    if (m.papery === 'redo') step(() => history.redo());
    if (m.papery === 'paste') { const { node, x, y } = visibleCentre(); paste(node, { x, y }); }
    return;
  }
  if (!split || e.source !== split.frame.contentWindow) return;
  if (m.papery === 'undoState') { split.undo = [m.u, m.r]; syncUndo(); }
  if (m.papery === 'focus') { splitFocus = true; syncUndo(); }
  // A link followed inside the right half opened another notebook there: that's the one split view shows now.
  if (m.papery === 'doc' && m.id !== split.id && openable(m.id)) {
    split.id = m.id;
    split.frame.title = lib.els[m.id]?.name || t('untitled');
    try { localStorage.setItem(SPLIT, JSON.stringify({ id: m.id, k: +getComputedStyle($('ed')).getPropertyValue('--split') || 0.5 })); } catch { /* blocked */ }
    chrome();
  }
});
// The page actions of the ⋯ menu, for the half written in last. The right half has no menu of its own, so the
// main window calls into it directly (same origin), in the tap itself: a file picker opens only during a tap.
const PAGE_ACTS = { addPage: addPageSheet, importPdf: () => fromSource('pdf', 'after'), paper: paperSheet, dupPage: duplicatePage, rotPage: rotatePage, bm: toggleBookmark, delPage: deletePage };
const focusedPane = () => (splitFocus && split ? split.frame.contentWindow.papery : null);
if (PANE) window.papery = { act: a => PAGE_ACTS[a]?.(), bookmarked: () => !!pages[current()]?.bm };
// Which half was written in last: that's where undo goes.
if (PANE) addEventListener('pointerdown', () => parent.postMessage({ papery: 'focus' }, location.origin), true);
if (PANE) parent.postMessage({ papery: 'doc', id: bookId }, location.origin); // which notebook this half shows
else $('scroll').addEventListener('pointerdown', () => { if (splitFocus) { splitFocus = false; syncUndo(); } }, true);
$('splitBtn').addEventListener('click', e => {
  const others = tabs.filter(id => id !== bookId && openable(id));
  const recent = Object.entries(lib.els).filter(([id]) => openable(id) && id !== bookId && !others.includes(id))
    .sort((a, b) => Math.max(b[1].opened || 0, b[1].edited || 0) - Math.max(a[1].opened || 0, a[1].edited || 0)).slice(0, 6).map(([id]) => id);
  const row = id => `<button data-act="split" data-id="${esc(id)}">${icon('notebook')}${esc(id === bookId ? t('thisNotebook') : lib.els[id].name || t('untitled'))}</button>`;
  menu(e.currentTarget, `<div class="menu-label eyebrow">${esc(t('openOnRight'))}</div>${[bookId, ...others, ...recent].map(row).join('')}${split ? `<div class="sep"></div>${item('unsplit', 'x', t('closeSplit'))}` : ''}`, 'end');
});
// The divider: drag it.
$('splitGrip').addEventListener('pointerdown', e => {
  e.preventDefault();
  const ed = $('ed'), r = ed.getBoundingClientRect();
  $('splitGrip').setPointerCapture(e.pointerId);
  ed.classList.add('resizing');
  const move = m => ed.style.setProperty('--split', Math.max(0.25, Math.min(0.75, (m.clientX - r.left) / r.width)).toFixed(3));
  const up = () => {
    ed.classList.remove('resizing');
    for (const [ev, fn] of [['pointermove', move], ['pointerup', up], ['pointercancel', up]]) $('splitGrip').removeEventListener(ev, fn);
    if (split) try { localStorage.setItem(SPLIT, JSON.stringify({ id: split.id, k: +ed.style.getPropertyValue('--split') })); } catch { /* blocked */ }
  };
  for (const [ev, fn] of [['pointermove', move], ['pointerup', up], ['pointercancel', up]]) $('splitGrip').addEventListener(ev, fn);
});
if (!PANE) {
  let sp = null;
  try { sp = JSON.parse(localStorage.getItem(SPLIT)); } catch { /* none */ }
  // The library on the device may not know that notebook yet (it may have just arrived): ask the server first.
  if (sp?.id) (openable(sp.id) ? Promise.resolve() : lib.pull()).then(() => { if (openable(sp.id) && !split) setSplit(sp.id, sp.k); });
}

/* ---------- read-only ---------- */
// For reading and presenting: the pen can't change anything; scrolling, zooming and turning pages stay.
let readOnly = false;
function setRead(on) {
  readOnly = on;
  if (on) { clearSel(); endText(); deselectT(); Tools.closePops(); closeMenus(); clearLive(); }
  $('ed').classList.toggle('read', on);
  $('readBtn').setAttribute('aria-pressed', on);
}
$('readLbl').textContent = t('readOnly');
$('readDone').textContent = t('edit');
$('readBtn').addEventListener('click', () => setRead(!readOnly));
$('readChip').addEventListener('click', () => setRead(false));

/* ---------- outline and bookmarks ---------- */
// Outline entries are elements { type: 'outline', page, title, depth }: chapters a page can carry (an
// imported PDF brings its own). Bookmarks are a field on the page (bm).
let sideView = 'outline';
const outline = () => Object.entries(doc.els).filter(([, f]) => f.type === 'outline')
  .map(([id, f]) => ({ id, ...f, idx: pages.findIndex(p => p.id === f.page) })).filter(o => o.idx >= 0)
  .sort((a, b) => a.idx - b.idx || (a.z < b.z ? -1 : 1));
const goTo = i => { if (paged()) turnPage(i); else nodeAt(i)?.el.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
function renderSide() {
  if ($('side').hidden || $('sideBody').querySelector('[contenteditable="true"], [contenteditable="plaintext-only"]')) return;
  const [ol, bm] = $('sideSeg').children;
  ol.textContent = t('outline'); bm.textContent = t('bookmarks');
  ol.setAttribute('aria-pressed', sideView === 'outline'); bm.setAttribute('aria-pressed', sideView === 'bm');
  const row = (data, lead, title, idx, acts, depth = 0) => `<div class="side-row" ${data} style="padding-left:${12 + depth * 14}px">${lead}<span class="side-title">${esc(title)}</span><span class="side-pg">${idx + 1}</span>${acts}</div>`;
  const x = (attr, label, ic = 'x') => `<button class="side-x" ${attr} aria-label="${esc(label)}" title="${esc(label)}">${icon(ic)}</button>`;
  if (sideView === 'outline') {
    const list = outline();
    $('sideBody').innerHTML = list.length
      ? list.map(o => row(`data-id="${esc(o.id)}" data-idx="${o.idx}"`, '', o.title, o.idx, x('data-rename', t('rename'), 'rename') + x('data-rm', t('remove')), o.depth || 0)).join('')
      : `<p class="side-empty">${esc(t('noOutline'))}</p>`;
  } else {
    const list = pages.map((p, i) => [p, i]).filter(([p]) => p.bm);
    $('sideBody').innerHTML = list.length
      ? list.map(([p, i]) => row(`data-idx="${i}"`, icon('bookmark'), t('pageLabel', { n: i + 1 }), i, x(`data-unbm="${esc(p.id)}"`, t('removeBookmark')))).join('')
      : `<p class="side-empty">${esc(t('noBookmarks'))}</p>`;
  }
  sideFoot();
}
function sideFoot() {
  if ($('side').hidden) return;
  $('sideAdd').innerHTML = sideView === 'outline' ? `${icon('plus')}${esc(t('addThisPage'))}` : `${icon('bookmark')}${esc(t(pages[current()]?.bm ? 'removeBookmark' : 'bookmarkPage'))}`;
}
function toggleBookmark() {
  const p = pages[current()];
  if (p) commit([[p.id, { bm: !p.bm }]]);
}
// Renaming an entry in place: Enter keeps it, Escape goes back.
function renameEntry(rowEl) {
  const o = outline().find(x => x.id === rowEl.dataset.id), tt = rowEl.querySelector('.side-title');
  if (!o) return;
  try { tt.contentEditable = 'plaintext-only'; } catch { tt.contentEditable = 'true'; }
  tt.focus();
  getSelection().selectAllChildren(tt);
  tt.onkeydown = e => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); if (e.key === 'Escape') tt.textContent = o.title; tt.blur(); } };
  tt.onblur = () => {
    tt.contentEditable = 'false';
    const title = tt.textContent.replace(/\s+/g, ' ').trim().slice(0, 200);
    if (title && title !== o.title) commit([[o.id, { title }]]); else renderSide();
  };
}
$('outlineBtn').addEventListener('click', () => {
  $('side').hidden = !$('side').hidden;
  $('outlineBtn').setAttribute('aria-pressed', !$('side').hidden);
  renderSide();
});
$('sideClose').addEventListener('click', () => $('outlineBtn').click());
$('sideClose').setAttribute('aria-label', t('close'));
$('sideSeg').addEventListener('pick', e => { sideView = e.detail.dataset.v; renderSide(); });
$('sideAdd').addEventListener('click', async () => {
  if (sideView === 'bm') return toggleBookmark();
  const i = current(), id = newId();
  await commit([[id, { type: 'outline', page: pages[i].id, title: t('pageLabel', { n: i + 1 }), depth: 0, z: z() }]]);
  renderSide();
  const r = $('sideBody').querySelector(`[data-id="${id}"]`);
  if (r) renameEntry(r);
});
$('sideBody').addEventListener('click', e => {
  const r = e.target.closest('.side-row');
  if (!r || e.target.closest('[contenteditable="true"], [contenteditable="plaintext-only"]')) return;
  if (e.target.closest('[data-rm]')) return commit([[r.dataset.id, { del: true }]]);
  if (e.target.closest('[data-rename]')) return renameEntry(r);
  const unbm = e.target.closest('[data-unbm]');
  if (unbm) return commit([[unbm.dataset.unbm, { bm: false }]]);
  goTo(+r.dataset.idx);
});
$('sideBody').addEventListener('dblclick', e => { const r = e.target.closest('.side-row[data-id]'); if (r) renameEntry(r); });
doc.on(() => renderSide());
$('scroll').addEventListener('scroll', () => sideFoot(), { passive: true });

/* ---------- pages overview ---------- */
$('pagesBtn').addEventListener('click', () => {
  clearSel(); endText(); deselectT(); closeMenus();
  openOverview({
    pages: () => pages, current, title, drawThumb, version: pid => versions.get(pid) || 0,
    goTo: i => { if (paged()) setPage(i); else nodeAt(i)?.el.scrollIntoView({ block: 'start' }); },
    addPage: () => addPage(pages.length, blankLike(pages.at(-1))),
    duplicatePages, deletePages, movePage, exportSheet,
    onChange: fn => doc.on(() => fn()),
  });
});

/* ---------- menus ---------- */
function menu(trigger, html, align) {
  $('menu').innerHTML = html;
  openMenu($('menu'), trigger, align);
}
const item = (act, ic, label, cls = '') => `<button class="${cls}" data-act="${act}">${icon(ic)}${esc(label)}</button>`;
$('moreBtn').addEventListener('click', e => {
  const flow = look().flow === 'h' ? 'h' : 'v';
  menu(e.currentTarget, `<div class="menu-label eyebrow">${esc(t('pageFlow'))}</div>
    <div style="padding:2px 6px 8px"><div class="seg full" data-group id="flowSeg">${[['v', 'flow-v', 'vertical'], ['h', 'flow-h', 'horizontal']].map(([v, ic, l]) => `<button data-v="${v}" aria-pressed="${flow === v}">${icon(ic)}${esc(t(l))}</button>`).join('')}</div></div>
    <button data-act="finger" role="menuitemcheckbox" aria-checked="${fingerDraws()}">${icon('hand')}${esc(t('fingerDraws'))}${fingerDraws() ? icon('check', 'sm') : ''}</button>
    <div class="sep"></div>${split ? `<div class="menu-label eyebrow">${esc(focusedPane() ? lib.els[split.id]?.name || t('untitled') : title())}</div>` : ''}
    ${item('addPage', 'page-add', t('addPage'))}${item('importPdf', 'pdf', t('importPdf'))}${item('paper', 'notebook', t('changePaper'))}${item('bm', 'bookmark', t((focusedPane() ? focusedPane().bookmarked() : pages[current()]?.bm) ? 'removeBookmark' : 'bookmarkPage'))}${item('rotPage', 'rotate', t('rotatePage'))}${item('dupPage', 'duplicate', t('duplicatePage'))}${item('delPage', 'trash', t('deletePage'), 'danger')}
    <div class="sep"></div><a href="settings.html">${icon('settings')}${esc(t('settings'))}</a>`, 'end');
  $('flowSeg').addEventListener('pick', ev => {
    const i = current();
    setLook({ flow: ev.detail.dataset.v });
    applyLook();
    setZoom(1);
    if (paged()) setPage(i); else { unpage(); camera(); requestAnimationFrame(() => { refit(); nodeAt(i)?.el.scrollIntoView({ block: 'start' }); }); }
  });
});
$('tabs').addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.id === 'tab') { e.preventDefault(); e.target.click(); } });
$('tabs').addEventListener('click', e => {
  const x = e.target.closest('[data-close]');
  if (x) { e.preventDefault(); e.stopPropagation(); return closeTab(x.dataset.close); }
  const tab = e.target.closest('#tab');
  if (!tab) return;
  const b = book();
  menu(tab, `${item('rename', 'rename', t('rename'))}${item('fav', 'star', b.fav ? t('removeFav') : t('addFav'))}<div class="sep"></div>${item('closeTab', 'x', t('closeTab'))}${item('trashBook', 'trash', t('moveToTrash'), 'danger')}`);
});
$('menu').addEventListener('click', async e => {
  const a = e.target.closest('[data-act]')?.dataset.act;
  if (!a) return;
  closeMenus();
  if (a === 'finger') { setLook({ finger: !fingerDraws() }); applyLook(); }
  if (PAGE_ACTS[a]) return focusedPane() ? focusedPane().act(a) : PAGE_ACTS[a]();
  if (a === 'closeTab') closeTab(bookId);
  if (a === 'split') setSplit(e.target.closest('[data-id]').dataset.id);
  if (a === 'unsplit') setSplit(null);
  if (a === 'openLink') { const f = doc.fields($('menu').dataset.link); if (f && !f.del) follow(f.to); }
  if (a === 'removeLink') commit([[$('menu').dataset.link, { del: true }]]);
  if (a === 'rename') {
    const name = await ask(t('renameTitle', { name: title() }), { initial: title(), ok: t('rename') });
    if (name && cleanName(name) !== title()) lib.change(bookId, { name: cleanName(name) });
  }
  if (a === 'fav') { const on = !book().fav; lib.change(bookId, { fav: on }); toast(on ? t('favAdded') : t('favRemoved')); }
  if (a === 'trashBook') { endText(); leaving = true; await lib.change(trash(bookId)); tabs = tabs.filter(x => x !== bookId); saveTabs(); location.href = './'; }
});

/* ---------- keyboard ---------- */
addEventListener('keydown', e => {
  if (e.target.closest?.('input, textarea, [contenteditable="true"], [contenteditable="plaintext-only"]') || document.querySelector('.scrim')) return;
  const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
  if (readOnly && !(mod && (k === '=' || k === '+' || k === '-' || k === '0')) && !['PageDown', 'PageUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  if (mod && (k === 'z' || k === 'y')) { e.preventDefault(); return $(k === 'y' || e.shiftKey ? 'redo' : 'undo').click(); } // same target as the buttons (split view)
  const target = sel ? [sel.page, sel.ids] : selT?.dataset.id ? [selT.closest('.page').dataset.id, [selT.dataset.id]] : null;
  if (target && (e.key === 'Backspace' || e.key === 'Delete')) { e.preventDefault(); return selAction('del', ...target); }
  if (target && mod && ['c', 'x', 'd'].includes(k)) { e.preventDefault(); return selAction({ c: 'copy', x: 'cut', d: 'dup' }[k], ...target); }
  if (mod && (k === '=' || k === '+' || k === '-' || k === '0')) { e.preventDefault(); return setZoom(k === '0' ? 1 : k === '-' ? zoom / 1.25 : zoom * 1.25); }
  if (e.key === 'Escape') { deselectT(); return clearSel(); }
  if (paged() && (e.key === 'ArrowRight' || e.key === 'ArrowLeft') && !sel && !selT) { e.preventDefault(); return stepPage(e.key === 'ArrowRight' ? 1 : -1); }
  if (e.key === 'PageDown' || e.key === 'PageUp') { e.preventDefault(); return stepPage(e.key === 'PageDown' ? 1 : -1); }
  if (k === 'e' && !mod && !e.altKey) return Tools.toggleEraser();
  const tool = { p: 'pen', h: 'marker', s: 'shape', l: 'lasso', t: 'text' }[k];
  if (tool && !mod && !e.altKey) Tools.setTool(tool);
});

/* ---------- start ---------- */
Tools.init();
indexAll();
syncPages();
camera();
syncUndo();
