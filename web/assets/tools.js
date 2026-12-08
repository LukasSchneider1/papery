// The editor's tools: the tool bar, the dock with the active tool's options (pen type, size, colour, eraser
// mode…), and their popovers. Tool settings are per device. The editor reacts through on(kind, fn):
//   'tool'  the active tool changed        'style'  colour, size or font changed (apply to a selection)
//   'paste' the dock's paste button          'image'  the bar's image button
import { t } from './i18n.js';
import { $, esc, icon, openMenu } from './ui.js';
import * as Ink from './ink.js';

export const INKS = [['graphite', '#1E2125'], ['ultramarine', '#2448D6'], ['vermilion', '#E0402F'], ['forest', '#18885A'], ['plum', '#7B3FC0'], ['amber', '#E58A00']];
export const HIGHS = [['lime', '#D4F54A'], ['sun', '#FFE14D'], ['pink', '#FF8DC4'], ['sky', '#82D2FF'], ['peach', '#FFB27A'], ['mint', '#8BEFC4']];
const CUSTOM = 6; // colour index of "your colour"

// Size presets per tool in mm on paper; tapping the active size opens a slider that rewrites it.
const RANGE = { pen: [0.1, 2, 0.05], shape: [0.1, 2, 0.05], marker: [1, 12, 0.5], eraser: [1, 20, 0.5] };
export const DRAW = ['pen', 'marker', 'shape'];
const TOOLS = [...DRAW, 'eraser', 'lasso', 'text'];
const DEFAULTS = {
  tool: 'pen', draw: 'pen', penStyle: 'fountain', shape: 'arrow', erase: 'area', select: 'free', font: 'sans', pt: 14, dock: 'top', open: true,
  color: { pen: 0, marker: 0, shape: 1, text: 0 },
  custom: { pen: '#0E7C86', marker: '#C9A7FF', shape: '#0E7C86', text: '#0E7C86' },
  size: { pen: 1, marker: 1, eraser: 1, shape: 1 },
  mm: { pen: [0.35, 0.55, 0.9], shape: [0.35, 0.55, 0.9], marker: [3, 5, 7.5], eraser: [2, 5, 10] },
};
function loadSettings() {
  try {
    const s = JSON.parse(localStorage.getItem('papery-tools')) || {};
    const out = structuredClone(DEFAULTS);
    for (const k of Object.keys(DEFAULTS)) if (k in s) out[k] = typeof DEFAULTS[k] === 'object' ? { ...DEFAULTS[k], ...s[k] } : s[k];
    // Settings from an older version (or edited by hand) must not break the editor: unknown values fall back.
    if (!TOOLS.includes(out.tool)) out.tool = DEFAULTS.tool;
    if (!DRAW.includes(out.draw)) out.draw = DEFAULTS.draw;
    for (const k of Object.keys(DEFAULTS.mm)) {
      if (!(Array.isArray(out.mm[k]) && out.mm[k].length === 3 && out.mm[k].every(Number.isFinite))) out.mm[k] = DEFAULTS.mm[k];
      if (![0, 1, 2].includes(out.size[k])) out.size[k] = 1;
    }
    return out;
  } catch { return structuredClone(DEFAULTS); }
}
export const st = loadSettings();
const save = () => { try { localStorage.setItem('papery-tools', JSON.stringify(st)); } catch { /* storage blocked */ } };

const groupOf = k => (DRAW.includes(k) ? 'draw' : k);
const palette = k => (k === 'marker' ? HIGHS : INKS);
export const colorOf = k => (st.color[k] === CUSTOM ? st.custom[k] : palette(k)[st.color[k]]?.[1] || palette(k)[0][1]);
export const sizeOf = k => st.mm[k][st.size[k]];
export const STROKE_ERASER_MM = 3; // the stroke eraser only needs to touch a stroke: one size

const ICON = { pen: 'pen', marker: 'highlighter', shape: 'shapes', eraser: 'eraser', lasso: 'lasso', text: 'text', draw: 'pen' };
const KEYS = { lasso: 'L', draw: 'P', pen: 'P', marker: 'H', shape: 'S', eraser: 'E', text: 'T' };
const label = k => t(`tool_${k}`);

const listeners = { tool: [], style: [], paste: [], image: [] };
export const on = (kind, fn) => listeners[kind].push(fn);
const fire = kind => listeners[kind].forEach(fn => fn());

export let hasClip = () => false; // set by the editor: whether paste has something
export const setClipCheck = fn => { hasClip = fn; };

/* ---------- bar and dock ---------- */
const dock = () => $('dock');
const sep = h => (h ? '<span class="vsep"></span>' : '');
const modes = (key, list) => `<div class="modes">${list.map(([v, ic]) => `<button class="mode" data-${key}="${v}" aria-pressed="${st[key] === v}" title="${esc(t(`${key}_${v}`))}">${icon(ic)}<span>${esc(t(`${key}_${v}`))}</span></button>`).join('')}</div>`;
const DOTK = { pen: [3, 6.5, 16], shape: [3, 6.5, 16], marker: [4, 1.6, 22], eraser: [4, 1.1, 22] };
const dotPx = (k, mm) => Math.round(Math.min(DOTK[k][2], DOTK[k][0] + DOTK[k][1] * mm));
const fmtMM = (k, mm) => `${mm.toFixed(RANGE[k][2] < 0.1 ? 2 : 1)} mm`;
function sizesHTML(k, off) {
  return `<div class="sizes"${off ? ` aria-disabled="true" title="${esc(t('strokeEraserSize'))}"` : ''}>${[0, 1, 2].map(i => {
    const mm = st.mm[k][i], d = dotPx(k, mm);
    // pen and shapes: a line as thick as the stroke; marker: its flat tip; eraser: its ring
    const look = k === 'marker' ? `width:${d}px;height:${Math.round(d * 0.55)}px;border-radius:3px;background:${colorOf(k)}`
      : k === 'eraser' ? `width:${d}px;height:${d}px;background:none;border:1.5px solid var(--text-2)`
      : `width:18px;height:${Math.min(7, Math.max(1.6, mm * 5)).toFixed(1)}px;border-radius:9px;background:var(--text)`;
    return `<button class="size" data-size="${i}" aria-pressed="${st.size[k] === i}" title="${esc(t(['small', 'medium', 'large'][i]))} · ${fmtMM(k, mm)}"><span style="${look}"></span></button>`;
  }).join('')}</div>`;
}
const swatchesHTML = k => `<div class="swatches">${palette(k).map(([n, c], i) => `<button class="swatch" style="--c:${c}" data-color="${i}" title="${esc(t(`c_${n}`))}" aria-pressed="${st.color[k] === i}"></button>`).join('')}<button class="swatch custom" style="--c:${st.custom[k]}" data-color="${CUSTOM}" title="${esc(t('yourColour'))}" aria-pressed="${st.color[k] === CUSTOM}"></button></div>`;

export function render() {
  const k = st.tool, g = groupOf(k);
  $('tools').innerHTML = ['lasso', 'draw', 'eraser', 'text'].map((x, i) => `${i === 1 ? '<span class="vsep"></span>' : ''}<button class="tool" data-tool="${x}" aria-pressed="${g === x}" aria-expanded="${g === x && st.open}" title="${esc(label(x))} (${KEYS[x]})" aria-label="${esc(label(x))}">${icon(x === 'draw' ? ICON[st.draw] : ICON[x])}</button>`).join('')
    + `<button class="tool" data-image title="${esc(t('insertImage'))}" aria-label="${esc(t('insertImage'))}">${icon('image')}</button>`;
  $('ed').dataset.tool = k;
  let h = '';
  if (g === 'draw') {
    // tap the selected pen or shape tool again for pen type or shape
    h += `<div class="subs">${DRAW.map(x => `<button class="tool sub" data-sub="${x}" aria-pressed="${k === x}" title="${esc(label(x))} (${KEYS[x]})" aria-label="${esc(label(x))}">${icon(ICON[x])}</button>`).join('')}</div>`;
    h += sep(h) + sizesHTML(k) + sep(h) + swatchesHTML(k);
  }
  if (g === 'eraser') h += modes('erase', [['stroke', 'erase-stroke'], ['area', 'erase-area']]) + sep(1) + sizesHTML(k, st.erase === 'stroke');
  if (g === 'lasso') h += modes('select', [['free', 'lasso'], ['rect', 'sel-rect']]);
  if (g === 'text') h += `<button class="opt" data-opt title="${esc(t('font'))}" aria-label="${esc(t('font'))}"><span class="opt-aa" data-font="${st.font}">Aa</span><span class="opt-lbl">${esc(t(`font_${st.font}`))}</span></button>` + sep(1) + swatchesHTML(k);
  // Paste always has its place (greyed out until something is copied), so the strip keeps its size.
  if (g === 'lasso' || g === 'text') h += sep(h) + `<button class="paste" data-paste ${hasClip() ? '' : 'aria-disabled="true"'}>${icon('paste')}<span>${esc(t('paste'))}</span></button>`;
  dock().innerHTML = h;
  dock().classList.toggle('shut', !st.open);
  setEdge(st.dock, false);
}

export function setTool(k) {
  closePops();
  if (DRAW.includes(k)) st.draw = k;
  st.tool = k;
  st.open = true;
  save();
  render();
  fire('tool');
}

// E or the eraser button: to the eraser, and again back to the tool before it. The closest a web page gets to
// the Pencil's double-tap, which Safari never passes on.
let back = null;
export function toggleEraser() {
  if (st.tool !== 'eraser') { back = st.tool; return setTool('eraser'); }
  setTool(back || st.draw);
}

const POPS = { pen: 'pop-pen', shape: 'pop-shapes', text: 'pop-text' };
export const closePops = () => document.querySelectorAll('.pop.open').forEach(p => p.classList.remove('open'));
function togglePop(pop, b) {
  const open = pop.classList.contains('open');
  closePops();
  if (open) return;
  placeFromDock(pop, b);
  if (pop.id === 'pop-pen') drawPenPreviews();
}
// Options open away from the screen edge the dock sits on.
function placeFromDock(pop, b) {
  const edge = dock().dataset.edge;
  if (edge === 'top' || edge === 'bottom' || !dock().contains(b)) return openMenu(pop, b);
  pop.classList.add('open');
  const par = pop.offsetParent, pr = par.getBoundingClientRect(), tr = b.getBoundingClientRect(), dr = dock().getBoundingClientRect();
  pop.style.top = Math.max(10, Math.min(par.offsetHeight - pop.offsetHeight - 10, tr.top + tr.height / 2 - pr.top - pop.offsetHeight / 2)) + 'px';
  pop.style.left = (edge === 'left' ? dr.right - pr.left + 10 : dr.left - pr.left - pop.offsetWidth - 10) + 'px';
}

/* ---------- dock position: drag it to any screen edge ---------- */
function setEdge(edge, persist = true) {
  dock().dataset.edge = edge;
  for (const x of ['top', 'bottom', 'left', 'right']) $('ed').classList.toggle(`dock-${x}`, x === edge);
  fitDock();
  if (persist) { st.dock = edge; save(); }
}
// On the left/right edge the dock is a column; on short screens drop preset colours from the end
// (never the selected one, never the custom swatch) until it fits.
function fitDock() {
  const sw = [...dock().querySelectorAll('.swatch:not(.custom)')];
  sw.forEach(b => (b.hidden = false));
  if (dock().dataset.edge !== 'left' && dock().dataset.edge !== 'right') return;
  const room = $('ed').offsetHeight - $('ed').querySelector('.ed-top').offsetHeight - 2 * ($('ed').querySelector('.pg-pill').offsetHeight + 24);
  for (let i = sw.length - 1; i >= 0 && dock().offsetHeight > room; i--) if (sw[i].getAttribute('aria-pressed') !== 'true') sw[i].hidden = true;
}

/* ---------- popovers ---------- */
function buildPops() {
  const pop = (id, html) => `<div class="pop" id="${id}">${html}</div>`;
  $('ed').insertAdjacentHTML('beforeend', [
    pop('pop-pen', `<div class="pen-styles" data-group id="penStyles">${['ballpoint', 'fountain', 'calligraphy'].map(s => `<button aria-pressed="${st.penStyle === s}" data-s="${s}"><canvas width="240" height="68"></canvas>${esc(t(`pen_${s}`))}</button>`).join('')}</div>`),
    pop('pop-shapes', `<div class="shape-grid" data-group id="shapeKind">${['line', 'arrow', 'rect', 'ellipse'].map(s => `<button aria-pressed="${st.shape === s}" data-s="${s}" title="${esc(t(`shape_${s}`))}" aria-label="${esc(t(`shape_${s}`))}">${icon(s, 'lg')}</button>`).join('')}</div>`),
    pop('pop-size', `<div class="size-head"><span class="eyebrow" id="sizeName"></span><output id="sizeVal"></output></div><canvas id="sizePrev" width="560" height="110"></canvas><input type="range" class="slider" id="sizeRange" aria-label="${esc(t('sizeMM'))}">`),
    pop('pop-text', `<div class="font-pick" data-group id="textFonts">${['sans', 'hand', 'mono'].map(f => `<button aria-pressed="${st.font === f}" data-f="${f}"><span data-font="${f}">Aa</span>${esc(t(`font_${f}`))}</button>`).join('')}</div>`),
    pop('pop-color', `<div class="hue-grid" id="hues">${Array.from({ length: 24 }, (_, i) => `hsl(${(i % 12) * 30} ${i < 12 ? 75 : 55}% ${i < 12 ? 45 : 70}%)`).map(c => `<button class="swatch" style="--c:${c}" data-c="${c}" aria-label="${c}"></button>`).join('')}</div>`),
  ].join(''));
}

function drawPenPreviews() {
  const color = getComputedStyle(document.documentElement).getPropertyValue('--text').trim();
  document.querySelectorAll('#penStyles canvas').forEach(c => {
    const x = c.getContext('2d');
    x.clearRect(0, 0, c.width, c.height);
    Ink.paintShape(x, Ink.strokeShape(Ink.sample(c.width, c.height), { tool: 'pen', style: c.parentElement.dataset.s, w: 5 }), { tool: 'pen', color });
  });
}

let pxPerMM = () => 4; // set by the editor: screen pixels per page mm at the current zoom
export const setScale = fn => { pxPerMM = fn; };
function sizePop() {
  const k = st.tool, [lo, hi, step] = RANGE[k];
  Object.assign($('sizeRange'), { min: lo, max: hi, step, value: sizeOf(k) });
  $('sizeName').textContent = t('sizeOf', { tool: label(k) });
  sizePreview();
}
function sizePreview() {
  const k = st.tool, mm = sizeOf(k), c = $('sizePrev'), x = c.getContext('2d'), s = c.width / c.offsetWidth, w = mm * pxPerMM() * s;
  $('sizeVal').textContent = fmtMM(k, mm);
  x.clearRect(0, 0, c.width, c.height);
  if (k === 'eraser') {
    x.lineWidth = 1.5 * s; x.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--text-2');
    x.beginPath(); x.arc(c.width / 2, c.height / 2, Math.min(w, c.height - 8 * s) / 2, 0, Math.PI * 2); x.stroke();
    return;
  }
  const tool = k === 'pen' ? 'pen' : k === 'marker' ? 'marker' : 'shape';
  Ink.paintShape(x, Ink.strokeShape(Ink.sample(c.width, c.height), { tool, style: st.penStyle, w }), { tool, color: colorOf(k) });
}

export function init() {
  buildPops();
  render();
  $('tools').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    e.stopPropagation();
    if ('image' in b.dataset) return fire('image');
    const k = b.dataset.tool;
    if (k === 'eraser') return toggleEraser();
    if (k === groupOf(st.tool)) { st.open = !st.open; save(); closePops(); return render(); } // same tool: hide or show its options
    setTool(k === 'draw' ? st.draw : k);
  });
  dock().addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || b.closest('[aria-disabled="true"]') || dragged) return;
    e.stopPropagation();
    if (b.dataset.sub) return b.dataset.sub === st.tool && POPS[st.tool] ? togglePop($(POPS[st.tool]), b) : setTool(b.dataset.sub);
    if (b.dataset.erase || b.dataset.select) { Object.assign(st, b.dataset); save(); closePops(); return render(); }
    if ('opt' in b.dataset) return togglePop($(POPS[st.tool]), b);
    if ('paste' in b.dataset) return fire('paste');
    if (b.dataset.color) {
      const i = +b.dataset.color;
      if (i === CUSTOM && st.color[st.tool] === CUSTOM) return togglePop($('pop-color'), b);
      st.color[st.tool] = i;
    } else if (b.dataset.size) {
      const i = +b.dataset.size;
      if (i === st.size[st.tool] && !$('pop-size').classList.contains('open')) { togglePop($('pop-size'), b); return sizePop(); }
      st.size[st.tool] = i;
    }
    save(); closePops(); render(); fire('style');
  });
  $('hues').addEventListener('click', e => {
    const b = e.target.closest('[data-c]');
    if (!b) return;
    st.custom[st.tool] = b.dataset.c; st.color[st.tool] = CUSTOM;
    save(); closePops(); render(); fire('style');
  });
  $('sizeRange').addEventListener('input', e => { st.mm[st.tool][st.size[st.tool]] = +e.target.value; sizePreview(); });
  $('sizeRange').addEventListener('change', () => { save(); render(); fire('style'); });
  $('textFonts').addEventListener('pick', e => { st.font = e.detail.dataset.f; save(); render(); fire('style'); });
  $('penStyles').addEventListener('pick', e => { st.penStyle = e.detail.dataset.s; save(); render(); });
  $('shapeKind').addEventListener('pick', e => { st.shape = e.detail.dataset.s; save(); render(); });
  document.addEventListener('pointerdown', e => { if (!e.target.closest('.pop, #dock, #tools')) closePops(); });
  // Another page of this app changed the tools (the other half of a split view, another tab): follow it.
  addEventListener('storage', e => {
    if (e.key !== 'papery-tools') return;
    const was = st.tool;
    Object.assign(st, loadSettings());
    render();
    fire(st.tool !== was ? 'tool' : 'style');
  });
  addEventListener('resize', fitDock);

  // Press anywhere on the dock and move a little to drag it; a press without moving stays a tap.
  let dragged = false;
  dock().addEventListener('pointerdown', e => {
    if (e.button > 0 || dock().classList.contains('shut')) return;
    const scr = $('ed'), sr = scr.getBoundingClientRect(), dr = dock().getBoundingClientRect();
    const start = { x: e.clientX, y: e.clientY }, off = { x: e.clientX - dr.left, y: e.clientY - dr.top };
    let moving = false;
    const move = m => {
      if (!moving) {
        if (Math.hypot(m.clientX - start.x, m.clientY - start.y) < 6) return;
        moving = true; closePops(); dock().classList.add('dragging');
      }
      Object.assign(dock().style, { left: m.clientX - sr.left - off.x + 'px', top: m.clientY - sr.top - off.y + 'px', right: 'auto', bottom: 'auto' });
    };
    const up = u => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      if (!moving) return;
      dragged = true; setTimeout(() => (dragged = false)); // swallow the click that ends the drag
      const x = (u.clientX - sr.left) / sr.width, y = (u.clientY - sr.top) / sr.height;
      const edge = Object.entries({ top: y, bottom: 1 - y, left: x, right: 1 - x }).sort((a, b) => a[1] - b[1])[0][0];
      dock().classList.remove('dragging'); dock().removeAttribute('style');
      setEdge(edge);
      fire('tool'); // the pages' padding follows the dock
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  });
}
