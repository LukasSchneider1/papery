// Editor mockup: tool dock, page flow, and a pixel-based ink layer so pen, marker, eraser,
// lasso and images can really be tried (mouse, finger or Apple Pencil).
// Throwaway prototype code: the real engine stores strokes as vectors.
(() => {
  const ic = P.icon, $ = id => document.getElementById(id);
  const DPR = Math.min(2, devicePixelRatio || 1);

  P.content.slide2 = () => {
    const k = '#1B2430', teal = '#0F7B8A';
    let s = `<text x="20" y="16" font-family="Spline Sans Mono, monospace" font-size="5" fill="#7A8794">OPERATING SYSTEMS · WS 26/27</text>
      <text x="20" y="34" font-family="Schibsted Grotesk, sans-serif" font-weight="750" font-size="15" fill="${k}" letter-spacing="-.3">Comparing schedulers</text><rect x="20" y="40" width="34" height="2.2" fill="${teal}"/>`;
    const rows = [['', 'preemptive', 'starvation', 'overhead'], ['FCFS', 'no', 'no', 'low'], ['SJF', 'no', 'yes', 'low'], ['Round Robin', 'yes', 'no', 'depends on q'], ['MLFQ', 'yes', 'possible', 'medium']];
    rows.forEach((r, i) => {
      const y = 62 + i * 15;
      if (i) s += `<path d="M20 ${y - 10}H300" stroke="#D5DCE3" stroke-width=".4"/>`;
      r.forEach((c, j) => { s += `<text x="${[24, 100, 170, 235][j]}" y="${y}" font-family="Schibsted Grotesk, sans-serif" font-size="7" font-weight="${i === 0 || j === 0 ? 650 : 400}" fill="${i === 0 ? '#5C6A78' : k}">${c}</text>`; });
    });
    s += P.S(P.wcircle(268, 104, 26, 7, 12), '#2448D6', 0.6) + P.T(232, 128, 'that’s why q matters!', '#2448D6', 7.5, 'font-weight="600"');
    return s;
  };

  const DOCS = {
    ads: { title: 'Algorithms & Data Structures', sub: 'Semester 3', pages: P.notebook.map(p => ({ ...p, color: 'white' })), total: 12, start: 1 },
    pdf: { title: 'OS — 05 CPU Scheduling', sub: 'Semester 3', total: 38, start: 14, pdf: true,
      pages: [{ w: 320, h: 180, paper: 'blank', content: P.content.slide }, { w: 320, h: 180, paper: 'blank', content: P.content.slide2 }] },
    note: { title: 'Exam dates', sub: 'Semester 3', total: 1, start: 1, note: true, pages: [{ paper: 'dotted', color: 'cream', content: P.content.note }] },
  };
  // Library documents without hand-made demo content open with their own paper and no ink yet.
  const docById = id => DOCS[id] || (DOCS[id] = synth(P.docs.find(d => d.id === id)));
  function synth(d) {
    const base = { title: d.name, sub: d.path, total: d.pages, start: 1 };
    if (d.kind === 'pdf') return { ...base, pdf: true, pages: [{ w: 320, h: 180, paper: 'blank', content: P.content.slide }, { w: 320, h: 180, paper: 'blank', content: P.content.slide2 }] };
    if (d.kind === 'note') return { ...base, note: true, pages: [{ paper: d.paper, color: d.color || 'white', content: '' }] };
    return { ...base, pages: Array.from({ length: Math.min(3, d.pages) }, () => ({ paper: d.paper, color: 'white', content: '' })) };
  }
  const doc = () => docById(tab().doc);
  const esc = t => t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

  /* ---------- tools ---------- */
  const st = {
    tool: 'pen', draw: 'pen', penStyle: 'fountain', shape: 'arrow',
    erase: 'area', select: 'free', // eraser: whole strokes or what the ring touches; lasso: freehand or rectangle
    read: false, // read-only: nothing on the pages can change
    color: { pen: 0, highlighter: 1, shapes: 1, text: 0 },
    custom: { pen: '#0E7C86', highlighter: '#C9A7FF', shapes: '#0E7C86', text: '#0E7C86' },
    size: { pen: 1, highlighter: 1, eraser: 1, shapes: 1 },
    font: 'sans', textPt: 14, // text size lives on the box (A− / A+ in its bar); new boxes take the last one used
  };
  // Sizes per tool in mm on paper.
  const MM = { pen: [0.35, 0.55, 0.9], shapes: [0.35, 0.55, 0.9], highlighter: [3, 5, 7.5], eraser: [2, 5, 10] };
  // Slider range per tool (mm on paper); tapping the active size opens it and overwrites that preset.
  const RANGE = { pen: [0.1, 2, 0.05], shapes: [0.1, 2, 0.05], highlighter: [1, 12, 0.5], eraser: [1, 20, 0.5] };
  // Size dots in the dock grow with the value, capped so they still fit their button.
  const DOTK = { pen: [3, 6.5, 16], shapes: [3, 6.5, 16], highlighter: [4, 1.6, 22], eraser: [4, 1.1, 22] };
  const dotPx = (t, mm) => Math.round(Math.min(DOTK[t][2], DOTK[t][0] + DOTK[t][1] * mm));
  const fmtMM = (t, mm) => mm.toFixed(RANGE[t][2] < 0.1 ? 2 : 1) + ' mm';
  // Text sizes in points (as on a printed A4 page), stepped through with A− / A+.
  const PT = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64];
  const stepPt = (pt, dir) => (dir > 0 ? PT.find(x => x > pt) ?? PT.at(-1) : PT.findLast(x => x < pt) ?? PT[0]);
  const palette = t => (t === 'highlighter' ? P.highs : P.inks);
  const colorOf = t => (st.color[t] === 6 ? st.custom[t] : palette(t)[st.color[t]][1]);
  // The bar holds tool groups as plain icons (like GoodNotes); pen, marker and shapes share the drawing group.
  const DRAW = ['pen', 'highlighter', 'shapes'];
  const groupOf = t => (DRAW.includes(t) ? 'draw' : t);
  const GROUPS = [['lasso', 'Lasso', 'L', 'lasso'], ['draw', 'Draw', 'P', 'pen'], ['eraser', 'Eraser', 'E', 'eraser'], ['text', 'Text', 'T', 'text']];
  const SUBS = [['pen', 'Pen', 'P'], ['highlighter', 'Marker', 'H'], ['shapes', 'Shapes', 'S']];
  let clip = null; // copied selection: { kind: 'ink', c, w, h } or { kind: 'text', ...textStyle }
  let fl = null; // floating selection { pg, c, x, y, w, h, el }
  // Split view state (see "split view" below); declared up here because the dock and undo report to it.
  const paneMode = new URLSearchParams(location.search).has('pane'); // this editor is the right half of a split
  let split = null; // { tabId, frame, dump }
  let sideFocus = false; // the last pen-down was in the right half, so undo goes there
  const post = (w, msg) => w?.postMessage(msg, location.origin);
  const sendSt = () => split && post(split.frame.contentWindow, { type: 'st', st, MM, edge: $('dock').dataset.edge }); // the edge sets the pages' top padding, so both halves line up

  // The tools sit in the bar; the dock below holds the active tool's options and can be dragged to any edge.
  let dockOpen = true;
  const sep = h => (h ? '<span class="vsep"></span>' : '');
  const modes = (key, list) => `<div class="modes">${list.map(([v, name, icon]) => `<button class="mode" data-${key}="${v}" aria-pressed="${st[key] === v}" title="${name}">${ic(icon)}<span>${name}</span></button>`).join('')}</div>`;
  function sizesHTML(t, off) {
    return `<div class="sizes"${off ? ' aria-disabled="true" title="Stroke eraser: one size"' : ''}>${[0, 1, 2].map(i => {
      const mm = MM[t][i], d = dotPx(t, mm);
      // pen and shapes: a line as thick as the stroke will look; marker: its flat tip; eraser: its ring
      const look = t === 'highlighter' ? `width:${d}px;height:${Math.round(d * 0.55)}px;border-radius:3px;background:${colorOf(t)}`
        : t === 'eraser' ? `width:${d}px;height:${d}px;background:none;border:1.5px solid var(--text-2)`
        : `width:18px;height:${Math.min(7, Math.max(1.6, mm * 5)).toFixed(1)}px;border-radius:9px;background:var(--text)`;
      return `<button class="size" data-size="${i}" aria-pressed="${st.size[t] === i}" title="${['Small', 'Medium', 'Large'][i]} · ${fmtMM(t, mm)}"><span style="${look}"></span></button>`;
    }).join('')}</div>`;
  }
  const swatchesHTML = t => `<div class="swatches">${palette(t).map(([n, c], i) => `<button class="swatch" style="--c:${c}" data-color="${i}" title="${n}" aria-pressed="${st.color[t] === i}"></button>`).join('')}<button class="swatch custom" style="--c:${st.custom[t]}" data-color="6" title="Your colour" aria-pressed="${st.color[t] === 6}"></button></div>`;
  function renderDock() {
    const t = st.tool, g = groupOf(t), swap = dockOpen && shownGroup && g !== shownGroup && !dock.classList.contains('shut');
    shownGroup = g;
    $('tools').innerHTML = GROUPS.map(([k, name, key, icon], i) => `${i === 1 ? '<span class="vsep"></span>' : ''}<button class="tool" data-tool="${k}" aria-pressed="${g === k}" title="${name} (${key})" aria-label="${name}">${ic(icon)}</button>`).join('')
      + `<button class="tool" data-image title="Insert image" aria-label="Insert image">${ic('image')}</button>`;
    $('ed').dataset.tool = t;
    $('tools').querySelector('[aria-pressed="true"]')?.setAttribute('aria-expanded', dockOpen);
    sendSt();
    // Another tool group: the old options lift away and the new ones drop in, like opening the dock.
    // Rapid switching just repaints whatever is current when the fade-out ends.
    if (swap && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const out = dock.animate([{ opacity: 1, translate: '0 0' }, { opacity: 0, translate: shutOffset() }], { duration: 110, easing: 'ease-in', fill: 'forwards' });
      swapAnim?.cancel(); swapAnim = out;
      return out.finished.then(() => {
        if (swapAnim !== out) return;
        paintDock(); out.cancel(); swapAnim = null;
        dock.animate([{ opacity: 0, translate: shutOffset() }, { opacity: 1, translate: '0 0' }], { duration: 220, easing: 'cubic-bezier(.3,.7,.4,1)' });
      }, () => {});
    }
    if (swapAnim) { swapAnim.cancel(); swapAnim = null; }
    paintDock();
  }
  let shownGroup = null, swapAnim = null;
  const shutOffset = () => ({ top: '0 -12px', bottom: '0 12px', left: '-12px 0', right: '12px 0' })[dock.dataset.edge];
  function paintDock() {
    const t = st.tool, g = groupOf(t);
    let h = '';
    if (g === 'draw') {
      // tap the selected pen or shape tool again for pen type or shape
      h += `<div class="subs">${SUBS.map(([k, name, key]) => `<button class="tool sub" data-sub="${k}" aria-pressed="${t === k}" title="${name} (${key})" aria-label="${name}">${ic(k)}</button>`).join('')}</div>`;
      h += sep(h) + sizesHTML(t) + sep(h) + swatchesHTML(t);
    }
    if (g === 'eraser') {
      h += modes('erase', [['stroke', 'Stroke', 'erase-stroke'], ['area', 'Area', 'erase-area']]);
      h += sep(h) + sizesHTML(t, st.erase === 'stroke');
    }
    if (g === 'lasso') h += modes('select', [['free', 'Freehand', 'lasso'], ['rect', 'Rectangle', 'sel-rect']]);
    if (g === 'text') h += `<button class="opt" data-opt title="Font" aria-label="Font"><span class="opt-aa" data-font="${st.font}">Aa</span><span class="opt-lbl">${{ sans: 'Sans', hand: 'Hand', mono: 'Mono' }[st.font]}</span></button>` + sep(h || 1) + swatchesHTML(t);
    // Paste always has its place (greyed out until something is copied), so the strip keeps its size.
    if (g === 'lasso' || g === 'text') h += sep(h) + `<button class="paste" data-paste title="Paste" ${clip ? '' : 'aria-disabled="true"'}>${ic('paste')}<span>Paste</span></button>`;
    $('dock').innerHTML = h;
    $('dock').classList.toggle('shut', !dockOpen);
    fitDock();
  }
  // On the left/right edge the dock is a column; on short screens drop preset colours from the end
  // (never the selected one, never the custom swatch) until it fits below the top bar and clear of the
  // page/zoom pills in the bottom corners. The dock is centred below the bar, so the pill space counts twice.
  function fitDock() {
    const sw = [...dock.querySelectorAll('.swatch:not(.custom)')];
    sw.forEach(b => (b.hidden = false));
    if (dock.dataset.edge !== 'left' && dock.dataset.edge !== 'right') return;
    const pill = $('ed').querySelector('.pg-pill'), clear = pill.offsetHeight + 16 + 8;
    const room = $('ed').offsetHeight - $('ed').querySelector('.ed-top').offsetHeight - 2 * clear;
    for (let i = sw.length - 1; i >= 0 && dock.offsetHeight > room; i--) if (sw[i].getAttribute('aria-pressed') !== 'true') sw[i].hidden = true;
  }

  const POPS = { pen: 'pop-pen', shapes: 'pop-shapes', text: 'pop-text' };
  const closePops = () => document.querySelectorAll('.pop.open, .menu.open').forEach(p => p.classList.remove('open'));
  function setTool(k) {
    commitFloat(); if (k !== 'text' && k !== 'lasso') deselectT(); closePops();
    if (DRAW.includes(k)) st.draw = k;
    st.tool = k; renderDock();
  }
  // A different tool opens its options (they slide in from the bar); the same tool again hides or shows them.
  function showDock(on) {
    if (on === dockOpen) return;
    dockOpen = on; closePops(); renderDock();
  }
  // Opens a popover from a button, or closes it when it's already open.
  function togglePop(pop, place) {
    const open = pop.classList.contains('open');
    closePops();
    if (open) return;
    if (pop.id === 'pop-insert') renderElements();
    place(pop);
    if (pop.id === 'pop-pen') drawPenPreviews();
  }
  $('tools').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    e.stopPropagation();
    if ('image' in b.dataset) return togglePop($('pop-insert'), p => P.placeUnder(p, b, 'center'));
    const k = b.dataset.tool;
    if (k === groupOf(st.tool)) return showDock(!dockOpen);
    dockOpen = true;
    setTool(k === 'draw' ? st.draw : k);
  });
  $('dock').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || b.closest('[aria-disabled="true"]')) return;
    e.stopPropagation();
    if (b.dataset.sub) return b.dataset.sub === st.tool && POPS[st.tool] ? togglePop($(POPS[st.tool]), p => placeFromDock(p, b)) : setTool(b.dataset.sub);
    if (b.dataset.erase || b.dataset.select) { Object.assign(st, b.dataset); closePops(); return renderDock(); }
    if ('opt' in b.dataset) return togglePop($(POPS[st.tool]), p => placeFromDock(p, b));
    if ('paste' in b.dataset) { const { pg, x, y } = visibleCentre(); return pasteAt(pg, { x, y }); }
    if (b.dataset.color) {
      const i = +b.dataset.color;
      if (i === 6 && st.color[st.tool] === 6) { closePops(); placeFromDock($('pop-color'), b); return; }
      st.color[st.tool] = i; closePops(); renderDock(); styleSelected(); return;
    }
    if (b.dataset.size) {
      const i = +b.dataset.size;
      if (i === st.size[st.tool] && !$('pop-size').classList.contains('open')) { closePops(); placeFromDock($('pop-size'), b); return sizePop(); }
      st.size[st.tool] = i; closePops(); renderDock(); styleSelected();
    }
  });
  // Tool options open away from the screen edge the dock sits on.
  function placeFromDock(pop, b) {
    const edge = dock.dataset.edge;
    if (edge === 'top' || edge === 'bottom') return P.placeUnder(pop, b, 'center'); // flips above when there's no room below
    pop.classList.add('open');
    const par = pop.offsetParent, pr = par.getBoundingClientRect(), s = pr.width / par.offsetWidth;
    const tr = b.getBoundingClientRect(), dr = dock.getBoundingClientRect();
    pop.style.top = Math.max(10, Math.min(par.offsetHeight - pop.offsetHeight - 10, (tr.top + tr.height / 2 - pr.top) / s - pop.offsetHeight / 2)) + 'px';
    pop.style.left = (edge === 'left' ? (dr.right - pr.left) / s + 10 : (dr.left - pr.left) / s - pop.offsetWidth - 10) + 'px';
  }

  /* ---------- dock: drag by the grip, snaps to the nearest screen edge ---------- */
  const dock = $('dock');
  function setEdge(edge) {
    dock.dataset.edge = edge;
    ['top', 'bottom', 'left', 'right'].forEach(x => $('ed').classList.toggle('dock-' + x, x === edge));
    fitDock();
    Mock.st.dock = edge;
    if (!paneMode) { Mock.save(); sendSt(); }
  }
  // No grip: press anywhere on the dock and move a little to drag it; a press without moving stays a tap.
  let dragged = false;
  dock.addEventListener('pointerdown', e => {
    if (e.button > 0 || dock.classList.contains('shut')) return;
    const scr = $('ed'), sr = scr.getBoundingClientRect(), s = sr.width / scr.offsetWidth, dr = dock.getBoundingClientRect();
    const start = { x: e.clientX, y: e.clientY }, off = { x: e.clientX - dr.left, y: e.clientY - dr.top };
    let on = false;
    const move = m => {
      if (!on) {
        if (Math.hypot(m.clientX - start.x, m.clientY - start.y) < 6) return;
        on = true; closePops(); dock.classList.add('dragging');
      }
      Object.assign(dock.style, { left: (m.clientX - sr.left - off.x) / s + 'px', top: (m.clientY - sr.top - off.y) / s + 'px', right: 'auto', bottom: 'auto' });
    };
    const up = u => {
      document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', up);
      if (!on) return;
      dragged = true; setTimeout(() => (dragged = false)); // swallow the click that ends the drag
      const x = (u.clientX - sr.left) / sr.width, y = (u.clientY - sr.top) / sr.height;
      const edge = Object.entries({ top: y, bottom: 1 - y, left: x, right: 1 - x }).sort((a, b) => a[1] - b[1])[0][0];
      const before = dock.getBoundingClientRect();
      dock.classList.remove('dragging'); dock.removeAttribute('style');
      setEdge(edge);
      const after = dock.getBoundingClientRect();
      dock.animate([{ translate: `${(before.left - after.left) / s}px ${(before.top - after.top) / s}px` }, { translate: '0 0' }], { duration: 220, easing: 'cubic-bezier(.3,.7,.4,1)' });
      updatePill();
    };
    document.addEventListener('pointermove', move); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up);
  });
  dock.addEventListener('click', e => { if (dragged) { e.stopImmediatePropagation(); dragged = false; } }, true);

  $('hues').innerHTML = Array.from({ length: 24 }, (_, i) => `hsl(${(i % 12) * 30} ${i < 12 ? 75 : 55}% ${i < 12 ? 45 : 70}%)`)
    .map(c => `<button class="swatch" style="--c:${c}" data-c="${c}"></button>`).join('');
  $('hues').addEventListener('click', e => {
    const b = e.target.closest('[data-c]');
    if (!b) return;
    st.custom[st.tool] = b.dataset.c; st.color[st.tool] = 6; closePops(); renderDock(); styleSelected();
  });
  // Custom size: the slider rewrites the active preset; the preview shows the real width at the current zoom.
  function sizePop() {
    const t = st.tool, [lo, hi, stp] = RANGE[t], r = $('sizeRange');
    Object.assign(r, { min: lo, max: hi, step: stp, value: MM[t][st.size[t]] });
    $('sizeName').textContent = { pen: 'Pen', highlighter: 'Marker', eraser: 'Eraser', shapes: 'Shapes' }[t] + ' size';
    sizePreview();
  }
  function sizePreview() {
    const t = st.tool, mm = MM[t][st.size[t]], c = $('sizePrev'), x = c.getContext('2d');
    const pg = pageEls()[current()], k = c.width / c.offsetWidth, w = (mm * pg.offsetWidth / +pg.dataset.w) * k;
    $('sizeVal').textContent = fmtMM(t, mm);
    x.clearRect(0, 0, c.width, c.height);
    if (t === 'eraser') {
      x.lineWidth = 1.5 * k; x.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--text-2');
      x.beginPath(); x.arc(c.width / 2, c.height / 2, Math.min(w, c.height - 8 * k) / 2, 0, Math.PI * 2); x.stroke();
      return;
    }
    const pts = Ink.sample(c.width, c.height);
    if (t === 'pen') Ink.pen(x, pts, { style: st.penStyle, color: colorOf(t), w });
    else { x.globalAlpha = t === 'highlighter' ? 0.5 : 1; Ink.marker(x, pts, { color: colorOf(t), w }); x.globalAlpha = 1; }
  }
  $('sizeRange').addEventListener('input', e => {
    MM[st.tool][st.size[st.tool]] = +e.target.value;
    sizePreview();
    const b = dock.querySelector(`.size[data-size="${st.size[st.tool]}"] span`), d = dotPx(st.tool, +e.target.value);
    b.style.setProperty('--s', d + 'px');
    if (st.tool === 'highlighter') Object.assign(b.style, { width: d + 'px', height: Math.round(d * 0.55) + 'px' });
  });
  $('sizeRange').addEventListener('change', () => { renderDock(); styleSelected(); });
  $('textFonts').addEventListener('pick', e => { st.font = e.detail.dataset.f; styleSelected(); renderDock(); });
  $('penStyles').addEventListener('pick', e => { st.penStyle = e.detail.dataset.s; renderDock(); });
  $('shapeKind').addEventListener('pick', e => { st.shape = e.detail.dataset.s; renderDock(); });
  function drawPenPreviews() {
    const color = getComputedStyle(document.documentElement).getPropertyValue('--text').trim();
    document.querySelectorAll('#penStyles canvas').forEach(c => {
      const x = c.getContext('2d');
      x.clearRect(0, 0, c.width, c.height);
      Ink.pen(x, Ink.sample(c.width, c.height), { style: c.parentElement.dataset.s, color, w: 5 });
    });
  }

  /* ---------- pages ---------- */
  const pageEls = () => [...document.querySelectorAll('.page')];
  // Ink canvases have a fixed resolution per mm of paper (about what a Retina iPad shows at 100 %), not per
  // screen pixel, so a page looks the same and moves losslessly between a full-width view and a split half.
  const PX_PER_MM = 8;
  const pxW = pg => pg._ink?.width || Math.round(+pg.dataset.w * PX_PER_MM);
  const pxH = pg => pg._ink?.height || Math.round(+pg.dataset.h * PX_PER_MM);
  const mm2px = (mm, pg) => (mm / +pg.dataset.w) * pxW(pg);
  // After the last page: keep scrolling (pull) to add one. Other paper and PDFs are in the ⋯ menu.
  const pullTile = `<div class="pull-add" id="pullAdd"><span class="pull-ring">${ic('plus')}</span><span class="pull-lbl">Pull to add a page</span></div>`;

  // Fonts must be embedded for page content to keep its handwriting when turned into pixels.
  let fontCSS;
  async function fonts() {
    if (fontCSS) return fontCSS;
    const list = [['Caveat', 'caveat'], ['Schibsted Grotesk', 'schibsted-grotesk'], ['Spline Sans Mono', 'spline-sans-mono']];
    const css = await Promise.all(list.map(async ([name, file]) => {
      const blob = await (await fetch(`assets/fonts/${file}.woff2`)).blob();
      const url = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
      return `@font-face{font-family:"${name}";src:url(${url}) format("woff2");font-weight:100 900}`;
    }));
    return (fontCSS = css.join(''));
  }
  async function rasterize(pg) {
    const svg = pg.querySelector('svg.content').cloneNode(true);
    svg.setAttribute('width', pxW(pg)); svg.setAttribute('height', pxH(pg));
    svg.insertAdjacentHTML('afterbegin', `<style>${await fonts()}</style>`);
    const img = new Image();
    img.src = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
    await img.decode();
    return (pg._img = img);
  }
  // The ink canvas is created the first time a page is touched; until then the page shows plain SVG.
  function ink(pg) {
    if (pg._ink) return pg._ink;
    const c = document.createElement('canvas');
    c.className = 'ink'; c.width = pxW(pg); c.height = pxH(pg);
    pg.querySelector('svg.content').after(c);
    pg._ink = c;
    const put = img => {
      const x = c.getContext('2d');
      x.save(); x.globalCompositeOperation = 'destination-over'; x.drawImage(img, 0, 0, c.width, c.height); x.restore();
      pg.querySelector('svg.content').style.visibility = 'hidden';
    };
    pg._img ? put(pg._img) : (pg._src ||= rasterize(pg)).then(put); // may run before the page was first rasterized
    return c;
  }
  const live = document.createElement('canvas');
  live.className = 'live';
  function attachLive(pg) {
    if (live.parentElement !== pg) pg.append(live);
    if (live.width !== pxW(pg) || live.height !== pxH(pg)) { live.width = pxW(pg); live.height = pxH(pg); }
    return live.getContext('2d');
  }

  // Every page gets a stable id, so links and outline entries survive pages being added before them.
  let uidN = 0;
  const uid = p => p.uid || (p.uid = ++uidN);
  const pageIdx = id => doc().pages.findIndex(p => p.uid == id);
  const pageHTML = (p, n) => `<div class="page ${p.w > p.h ? 'landscape' : ''}" data-uid="${uid(p)}" style="--ar:${p.w || 210}/${p.h || 297}" data-w="${p.w || 210}" data-h="${p.h || 297}" ${p.color === 'dark' ? 'data-paper-dark' : ''}>${P.pageSVG({ ...p, content: '' })}${P.contentSVG(p)}<span class="bm-ribbon" ${p.bm ? '' : 'hidden'}></span><span class="pg-no">${n}</span></div>`;
  function wire(pg) {
    pg.addEventListener('pointerdown', onDown);
    pg.addEventListener('pointermove', onMove);
    pg.addEventListener('pointerup', onUp);
    pg.addEventListener('pointercancel', onUp);
    pg.addEventListener('pointerleave', () => { if (!act && live.parentElement === pg) live.getContext('2d').clearRect(0, 0, live.width, live.height); });
    // Pencil on iPad: stop Safari from scrolling while writing. Fingers keep scrolling/zooming (palm rejection).
    const block = e => { if ([...e.touches].some(t => t.touchType === 'stylus') || Mock.st.finger) e.preventDefault(); };
    pg.addEventListener('touchstart', block, { passive: false });
    pg.addEventListener('touchmove', block, { passive: false });
  }
  function docChrome() {
    $('docSub').textContent = doc().sub;
    $('pagesBtn').hidden = !!doc().note;
    renderDock(); updatePill();
  }
  function renderPages() {
    const d = doc();
    dropFloat();
    $('pages').innerHTML = d.pages.map((p, i) => pageHTML(p, d.start + i)).join('') + pullTile;
    undo = []; redo = []; syncUndo();
    P.applyHighlights($('pages')).then(() => pageEls().forEach(pg => (pg._src = rasterize(pg))));
    pageEls().forEach(wire);
    docChrome();
  }

  /* ---------- adding pages: paper or a PDF, anywhere in any document ---------- */
  // Inserts before page index `at` without re-rendering, so ink on the other pages stays.
  function insertPages(list, at) {
    const d = doc();
    commitFloat();
    d.pages.splice(at, 0, ...list);
    d.total += list.length;
    const ref = pageEls()[at] || $('pullAdd'), tmp = document.createElement('div');
    tmp.innerHTML = list.map(p => pageHTML(p, 0)).join('');
    const fresh = [...tmp.children];
    fresh.forEach(pg => { ref.before(pg); wire(pg); pg._src = rasterize(pg); });
    pageEls().forEach((pg, i) => (pg.querySelector('.pg-no').textContent = d.start + i));
    updatePill();
    fresh[0].scrollIntoView({ behavior: 'smooth', block: 'start', inline: 'center' });
    return fresh;
  }
  const blankLike = p => ({ paper: p.paper || 'lined', color: p.color || 'white', w: p.w, h: p.h, content: '' });
  // Pull to add: once the end is reached, further scrolling (wheel, trackpad or a finger) fills the ring;
  // full ring = new page like the last one. Letting go early, or pausing, empties it again.
  // Wheel/trackpad only count after a short rest at the end, so a flick's momentum never adds pages.
  const PULL = 180; // px of extra scrolling that adds a page
  let pull = 0, pullIdle = 0, armed = false, armT = 0, touchY = null;
  const atEnd = () => {
    const s = $('scroll');
    return $('ed').classList.contains('flow-h') ? s.scrollLeft + s.clientWidth >= s.scrollWidth - 2 : s.scrollTop + s.clientHeight >= s.scrollHeight - 2;
  };
  function setPull(v) {
    pull = Math.max(0, v);
    const f = Math.min(1, pull / PULL), el = $('pullAdd');
    el.style.setProperty('--p', f);
    el.classList.toggle('ready', f >= 1);
    el.querySelector('.pull-lbl').textContent = f >= 1 ? 'Release to add' : 'Pull to add a page';
  }
  function pullDone() {
    if (pull >= PULL) { armed = false; insertPages([blankLike(doc().pages.at(-1))], doc().pages.length); }
    setPull(0);
  }
  $('scroll').addEventListener('scroll', () => { if (!atEnd()) { armed = false; clearTimeout(armT); } }, { passive: true });
  $('scroll').addEventListener('wheel', e => {
    const d = $('ed').classList.contains('flow-h') ? e.deltaX || e.deltaY : e.deltaY;
    if (d <= 0 || st.read || !atEnd() || !$('pullAdd')) return;
    if (!armed) { clearTimeout(armT); armT = setTimeout(() => (armed = true), 300); return; }
    setPull(pull + d);
    clearTimeout(pullIdle);
    pullIdle = setTimeout(pullDone, 260); // the wheel has no "release": a short pause counts as one
  }, { passive: true });
  $('scroll').addEventListener('touchstart', e => { touchY = !st.read && atEnd() && e.touches.length === 1 ? e.touches[0] : null; }, { passive: true });
  $('scroll').addEventListener('touchmove', e => {
    if (!touchY) return;
    const t = e.touches[0], h = $('ed').classList.contains('flow-h');
    if (!atEnd()) return;
    setPull(h ? touchY.clientX - t.clientX : touchY.clientY - t.clientY);
  }, { passive: true });
  $('scroll').addEventListener('touchend', () => { if (touchY) { touchY = null; pullDone(); } });

  // Add page sheet (⋯ → Add page…): where, then tap a paper to add it, or pick a source.
  const PAPERS = ['blank', 'lined', 'squared', 'dotted'];
  const addAt = w => (w === 'before' ? current() : w === 'after' ? current() + 1 : doc().pages.length);
  $('addBtn').addEventListener('click', () => {
    const p = doc().pages[current()], k = p.w && p.h ? p.w / p.h : 210 / 297;
    $('addSub').textContent = `Page ${doc().start + current()} · ${doc().title}`;
    // the current page's paper comes first-marked: most of the time you want more of the same
    $('addPaper').innerHTML = PAPERS.map(v => `<button class="paper-opt" aria-pressed="${v === (p.paper || 'lined')}" data-v="${v}"><span class="pp" style="aspect-ratio:${k}">${P.pageSVG({ ...blankLike(p), paper: v, w: k > 1 ? 160 : 90, h: k > 1 ? 90 : 120 })}</span>${v[0].toUpperCase() + v.slice(1)}</button>`).join('');
    pick('addWhere', 'after');
  });
  $('addPaper').addEventListener('click', e => {
    const b = e.target.closest('.paper-opt');
    if (!b) return;
    $('dlg-add').hidden = true;
    insertPages([{ ...blankLike(doc().pages[current()]), paper: b.dataset.v }], addAt(picked('addWhere')));
  });
  let imgAt = 0;
  $('addSrc').addEventListener('click', e => {
    const b = e.target.closest('[data-src]');
    if (!b) return;
    const where = picked('addWhere');
    $('dlg-add').hidden = true;
    if (b.dataset.src === 'pdf') return pickPdf(where);
    if (b.dataset.src === 'image') { imgAt = addAt(where); return $('pageImgInput').click(); }
    // Mockup: the real app opens the iPad camera (document scanner or plain photo) here.
    P.toast(b.dataset.src === 'scan' ? 'Opening document scanner…' : 'Opening camera…');
  });
  // An image page: a blank page of the same paper with the picture placed large in the middle.
  $('pageImgInput').addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const bmp = await createImageBitmap(file);
    const [pg] = insertPages([{ ...blankLike(doc().pages[current()]), paper: 'blank' }], imgAt);
    placeBitmap(bmp, null, pg);
  });

  let pdf = null; // { name, count, where }
  function pickPdf(where) { pdf = { where }; $('pdfInput').click(); }
  $('pdfInput').addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    // Mockup only: page objects are counted in the raw file; the real app reads the PDF with pdf.js.
    const n = ((await file.text()).match(/\/Type\s*\/Page(?![s\w])/g) || []).length;
    Object.assign(pdf, { name: file.name, count: n || 4 });
    $('pdfName').textContent = `${file.name} · into “${doc().title}”`;
    $('pdfCount').textContent = `· ${pdf.count}`;
    Object.assign($('pdfFrom'), { value: 1, max: pdf.count });
    Object.assign($('pdfTo'), { value: pdf.count, max: pdf.count });
    pick('pdfRange', 'all'); pick('pdfWhere', pdf.where); setRange();
    $('dlg-pdf').hidden = false;
  });
  const pick = (group, v) => $(group).querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', Object.values(b.dataset)[0] === v));
  const picked = group => Object.values($(group).querySelector('[aria-pressed="true"]').dataset)[0];
  // the range fields always keep their place (greyed out for "All"), so the sheet never changes height
  const setRange = () => ['pdfFrom', 'pdfTo'].forEach(id => ($(id).disabled = picked('pdfRange') !== 'some'));
  $('pdfRange').addEventListener('pick', setRange);
  $('pdfGo').addEventListener('click', () => {
    let from = 1, to = pdf.count;
    if (picked('pdfRange') === 'some') {
      from = Math.max(1, Math.min(pdf.count, +$('pdfFrom').value || 1));
      to = Math.max(from, Math.min(pdf.count, +$('pdfTo').value || from));
    }
    const n = to - from + 1;
    // Mockup: demo slides stand in for the PDF's own pages.
    const list = Array.from({ length: n }, (_, i) => ({ w: 320, h: 180, paper: 'blank', content: (from + i) % 2 ? P.content.slide : P.content.slide2 }));
    insertPages(list, addAt(picked('pdfWhere')));
    P.toast(`${n} page${n > 1 ? 's' : ''} from ${pdf.name} inserted`, '');
  });

  /* ---------- drawing ---------- */
  let act = null, raf = 0;
  function toPx(e, pg, prev) {
    const r = pg.getBoundingClientRect(), now = performance.now();
    const p = { x: (e.clientX - r.left) / r.width * pxW(pg), y: (e.clientY - r.top) / r.height * pxH(pg) };
    // Real Pencil pressure when available; otherwise (mouse, Pencils without pressure) simulate it from speed.
    if (e.pointerType === 'pen' && e.pressure > 0 && e.pressure !== 0.5) p.p = e.pressure;
    else if (!prev) p.p = 0.55;
    else { const v = Math.hypot(p.x - prev.x, p.y - prev.y) / (pxW(pg) / r.width) / Math.max(1, now - act.t); p.p = prev.p * 0.8 + Math.max(0.2, 0.8 - v * 0.3) * 0.2; }
    if (act) act.t = now;
    return p;
  }
  let textTap = null; // text tool: a box is created on lift-off (iPad only shows the keyboard for focus in a tap)
  function onDown(e) {
    const pg = e.currentTarget;
    if (e.target.closest('.float, .tbox') || e.button > 0) return;
    if (st.read) { const lk = linkAt(pg, toPx(e, pg)); if (lk) follow(lk.dataset.link); return; } // links still work
    if (e.pointerType === 'touch' && !Mock.st.finger) return;
    closePops(); commitFloat();
    if (st.tool === 'text') {
      e.preventDefault();
      if (selT) return deselectT(); // first tap outside just ends editing
      textTap = { id: e.pointerId, pg, p: toPx(e, pg) };
      return;
    }
    deselectT();
    ink(pg);
    const lc = attachLive(pg);
    pg.setPointerCapture(e.pointerId);
    act = { id: e.pointerId, pg, tool: st.tool, t: performance.now() };
    act.pts = [toPx(e, pg)];
    act.t0 = act.t;
    act.tapLoop = loop?.pg === pg && st.tool === 'pen' && Ink.inside(loop.poly, act.pts[0]) ? loop : null;
    clearLoop();
    live.classList.toggle('hl', st.tool === 'highlighter');
    lc.clearRect(0, 0, live.width, live.height);
    if (st.tool !== 'lasso') pushUndo(pg);
    if (st.tool === 'eraser') erase(act.pts[0], act.pts[0]);
    if (st.tool === 'lasso' && st.select === 'rect') act.rect = true;
    paint();
    e.preventDefault();
  }
  function onMove(e) {
    const pg = e.currentTarget;
    if (!act) {
      if (st.tool === 'eraser' && e.pointerType !== 'touch' && !st.read) { const lc = attachLive(pg); lc.clearRect(0, 0, live.width, live.height); eraserRing(lc, toPx(e, pg), pg); }
      return;
    }
    if (e.pointerId !== act.id) return;
    for (const ce of e.getCoalescedEvents?.() || [e]) {
      const last = act.pts.at(-1), raw = toPx(ce, pg, last);
      if (act.tool === 'eraser') { erase(last, raw); act.pts.push(raw); continue; }
      if (act.tool === 'shapes') { act.pts[1] = raw; continue; }
      if (act.tool === 'lasso') { act.rect ? (act.pts[1] = raw) : act.pts.push(raw); continue; }
      act.tip = raw;
      if (act.shape) continue;
      // light smoothing so pen and marker feel the same and lines stay calm
      const p = { x: last.x + (raw.x - last.x) * 0.5, y: last.y + (raw.y - last.y) * 0.5, p: raw.p };
      if (Math.hypot(p.x - last.x, p.y - last.y) > 0.6 * DPR) act.pts.push(p);
    }
    if (act.shape) act.pts = Ink.outline(Ink.adjust(act.shape.s, act.shape.tip0, act.tip), act.shape.p, DPR);
    else if (act.tool === 'pen' || act.tool === 'highlighter') armHold();
    if (!raf) raf = requestAnimationFrame(() => paint());
  }
  // Hold to shape: when the tip rests for HOLD_MS, a line-like stroke snaps to a straight line and a closed
  // one to a circle, ellipse, rectangle or triangle. Until lift-off the shape keeps following the tip (Ink.adjust).
  // Pencil reports tiny moves while resting, so only movement beyond ~1 mm on paper restarts the wait.
  const HOLD_MS = 500;
  function armHold() {
    if (act.rest && Math.hypot(act.tip.x - act.rest.x, act.tip.y - act.rest.y) < mm2px(1, act.pg)) return;
    act.rest = act.tip;
    clearTimeout(act.hold);
    act.hold = setTimeout(snapShape, HOLD_MS);
  }
  function snapShape() {
    if (!act) return;
    const s = Ink.recognize(act.pts.concat(act.tip), mm2px(6, act.pg));
    if (!s) return;
    act.shape = { s, tip0: act.tip, p: act.pts.reduce((sum, p) => sum + p.p, 0) / act.pts.length }; // even pressure all round
    act.pts = Ink.outline(s, act.shape.p, DPR);
    paint();
  }
  function paint(final = false) {
    raf = 0;
    if (!act) return;
    const lc = live.getContext('2d'), pg = act.pg, t = act.tool;
    lc.clearRect(0, 0, live.width, live.height);
    if (t === 'pen') Ink.pen(lc, act.pts, { style: st.penStyle, color: colorOf('pen'), w: mm2px(MM.pen[st.size.pen], pg), final, closed: !!act.shape && act.shape.s.kind !== 'line' });
    if (t === 'highlighter') Ink.marker(lc, act.pts, { color: colorOf('highlighter'), w: mm2px(MM.highlighter[st.size.highlighter], pg) });
    if (t === 'shapes' && act.pts[1]) Ink.shape(lc, act.pts[0], act.pts[1], { shape: st.shape, color: colorOf('shapes'), w: mm2px(MM.shapes[st.size.shapes], pg) });
    if (t === 'eraser') eraserRing(lc, act.pts.at(-1), pg);
    if (t === 'lasso') {
      lc.setLineDash([6 * DPR, 5 * DPR]); lc.lineWidth = 1.5 * DPR; lc.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--accent-line');
      lc.beginPath(); lassoPoly(act).forEach((p, i) => (i ? lc.lineTo(p.x, p.y) : lc.moveTo(p.x, p.y)));
      if (act.rect) lc.closePath();
      lc.stroke(); lc.setLineDash([]);
    }
  }
  // Rectangle lasso: the drag's two corners become the selection outline.
  const lassoPoly = a => {
    if (!a.rect || !a.pts[1]) return a.pts;
    const [p, q] = a.pts;
    return [p, { x: q.x, y: p.y }, q, { x: p.x, y: q.y }];
  };
  const STROKE_MM = 3; // the stroke eraser's ring: it only needs to touch a stroke
  function eraserRing(lc, p, pg) {
    const r = mm2px(st.erase === 'stroke' ? STROKE_MM : MM.eraser[st.size.eraser], pg) / 2;
    lc.lineWidth = 1.2 * DPR; lc.strokeStyle = 'rgba(30,33,37,.55)'; lc.fillStyle = 'rgba(255,255,255,.35)';
    lc.beginPath(); lc.arc(p.x, p.y, r, 0, Math.PI * 2); lc.fill(); lc.stroke();
  }
  // Area: removes only the pixels under the ring. Stroke: removes every stroke it touches as a whole.
  // Mockup: ink is pixels here, so "a stroke" is a connected run of ink (letters that touch go together).
  function erase(a, b) {
    if (st.erase === 'stroke') return eraseStrokes(a, b);
    const x = act.pg._ink.getContext('2d');
    x.save(); x.globalCompositeOperation = 'destination-out';
    x.lineWidth = mm2px(MM.eraser[st.size.eraser], act.pg); x.lineCap = 'round';
    x.beginPath(); x.moveTo(a.x, a.y); x.lineTo(b.x + 0.01, b.y); x.stroke(); x.restore();
  }
  function eraseStrokes(a, b) {
    const c = act.pg._ink, W = c.width, H = c.height;
    act.img ||= c.getContext('2d').getImageData(0, 0, W, H);
    const d = act.img.data, r = mm2px(STROKE_MM, act.pg) / 2, n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 2));
    let hit = false;
    for (let i = 0; i <= n; i++) {
      const cx = a.x + (b.x - a.x) * i / n, cy = a.y + (b.y - a.y) * i / n;
      for (let dy = -r; dy <= r; dy += 2) for (let dx = -r; dx <= r; dx += 2) {
        const x = Math.round(cx + dx), y = Math.round(cy + dy);
        if (dx * dx + dy * dy <= r * r && x >= 0 && y >= 0 && x < W && y < H && d[(y * W + x) * 4 + 3]) { fill(d, W, H, x, y); hit = true; }
      }
    }
    if (hit) c.getContext('2d').putImageData(act.img, 0, 0);
  }
  // Clears the connected ink around (x, y), 8 neighbours, any alpha (so anti-aliased edges go too).
  function fill(d, W, H, x0, y0) {
    const stack = [y0 * W + x0];
    while (stack.length) {
      const i = stack.pop();
      if (!d[i * 4 + 3]) continue;
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = d[i * 4 + 3] = 0;
      const x = i % W, y = (i - x) / W;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if ((dx || dy) && nx >= 0 && ny >= 0 && nx < W && ny < H && d[(ny * W + nx) * 4 + 3]) stack.push(ny * W + nx);
      }
    }
  }
  function onUp(e) {
    if (textTap && e.pointerId === textTap.id) {
      const { pg, p } = textTap, lk = linkAt(pg, p);
      textTap = null;
      return lk ? follow(lk.dataset.link) : newText(pg, p);
    }
    if (!act || e.pointerId !== act.id) return;
    const { pg, tool } = act, x = pg._ink.getContext('2d');
    clearTimeout(act.hold);
    // A quick tap on a link follows it (lasso: offers open/remove). The tap's dot only lives on the
    // live layer so far, so dropping its undo snapshot is all that's needed.
    const tap = performance.now() - act.t0 < 350 && act.pts.every(p => Math.hypot(p.x - act.pts[0].x, p.y - act.pts[0].y) < mm2px(2, pg));
    const lk = tap && tool !== 'eraser' && linkAt(pg, act.pts[0]);
    if (lk && !act.tapLoop) {
      act = null;
      live.getContext('2d').clearRect(0, 0, live.width, live.height);
      if (tool === 'lasso') return linkMenu(lk);
      undo.pop(); syncUndo();
      return follow(lk.dataset.link);
    }
    // Circle to select, step 2: a quick tap inside the loop removes the loop and lasso-selects what it encloses.
    const lp = act.tapLoop;
    if (lp && performance.now() - act.t0 < 400 && act.pts.every(p => Math.hypot(p.x - act.pts[0].x, p.y - act.pts[0].y) < mm2px(2, pg))) {
      act = null;
      live.getContext('2d').clearRect(0, 0, live.width, live.height);
      undo.pop(); // the tap's own snapshot
      if (undo.at(-1) === lp.before) undo.pop();
      restore(pg, lp.before.blob).then(() => { lasso(pg, lp.poly); syncUndo(); });
      return;
    }
    paint(true);
    if (tool === 'pen' || tool === 'shapes') x.drawImage(live, 0, 0);
    if (tool === 'highlighter') {
      const dark = pg.hasAttribute('data-paper-dark');
      x.save(); x.globalAlpha = dark ? 0.4 : 0.5; x.globalCompositeOperation = dark ? 'screen' : 'multiply'; x.drawImage(live, 0, 0); x.restore();
    }
    const pts = lassoPoly(act), shaped = !!act.shape;
    act = null;
    live.getContext('2d').clearRect(0, 0, live.width, live.height);
    if (tool === 'lasso') lasso(pg, pts);
    // Circle to select, step 1: a freehand pen loop around existing ink offers selection for a moment.
    if (tool === 'pen' && !shaped && Ink.closed(pts, mm2px(10, pg))) armLoop(pg, pts, undo.at(-1));
    syncUndo();
  }

  /* ---------- circle to select ---------- */
  const LOOP_MS = 2500;
  let loop = null;
  async function armLoop(pg, poly, before) {
    // Only offer it when the loop encloses something; checked on the page as it was before the loop.
    const bmp = await createImageBitmap(await before.blob);
    const xs = poly.map(p => p.x), ys = poly.map(p => p.y), bx = Math.floor(Math.min(...xs)), by = Math.floor(Math.min(...ys));
    const c = document.createElement('canvas'); c.width = Math.ceil(Math.max(...xs)) - bx || 1; c.height = Math.ceil(Math.max(...ys)) - by || 1;
    const x = c.getContext('2d');
    x.translate(-bx, -by); x.beginPath(); poly.forEach((p, i) => (i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y))); x.closePath(); x.clip(); x.drawImage(bmp, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data;
    let any = false; for (let i = 3; i < d.length; i += 16) if (d[i]) { any = true; break; }
    if (!any || act || undo.at(-1) !== before) return; // something else happened meanwhile
    clearLoop();
    const hint = document.createElement('div');
    hint.className = 'loop-hint';
    hint.innerHTML = `<svg viewBox="0 0 ${pxW(pg)} ${pxH(pg)}" preserveAspectRatio="none"><path d="M${poly.map(p => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('L')}Z"/></svg>
      <span style="left:${((bx + c.width / 2) / pxW(pg)) * 100}%;top:${(by / pxH(pg)) * 100}%">Tap inside to select</span>`;
    pg.append(hint);
    loop = { pg, poly, before, hint, timer: setTimeout(clearLoop, LOOP_MS) };
  }
  function clearLoop() { if (!loop) return; clearTimeout(loop.timer); loop.hint.remove(); loop = null; }

  /* ---------- lasso, floating selection, images ---------- */
  function lasso(pg, poly) {
    const xs = poly.map(p => p.x), ys = poly.map(p => p.y);
    const bx = Math.max(0, Math.floor(Math.min(...xs))), by = Math.max(0, Math.floor(Math.min(...ys)));
    const w = Math.min(pxW(pg), Math.ceil(Math.max(...xs))) - bx, h = Math.min(pxH(pg), Math.ceil(Math.max(...ys))) - by;
    if (w < 8 * DPR || h < 8 * DPR) { if (clip) pasteAt(pg, poly[0]); return; } // a tap: paste if something is copied
    const path = c => { c.beginPath(); poly.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y))); c.closePath(); };
    const fc = document.createElement('canvas'); fc.width = w; fc.height = h;
    const f = fc.getContext('2d');
    f.translate(-bx, -by); path(f); f.clip(); f.drawImage(pg._ink, 0, 0);
    const data = f.getImageData(0, 0, w, h).data;
    let any = false; for (let i = 3; i < data.length; i += 16) if (data[i]) { any = true; break; }
    if (!any) return;
    pushUndo(pg);
    const x = pg._ink.getContext('2d'); x.save(); path(x); x.clip(); x.clearRect(bx, by, w, h); x.restore();
    makeFloat(pg, fc, bx, by, w, h);
  }
  function makeFloat(pg, c, x, y, w, h) {
    const el = document.createElement('div');
    el.className = 'float';
    el.append(c);
    el.insertAdjacentHTML('beforeend', `<span class="handle" title="Resize"></span>${selBar()}<div class="sel-bar crop-bar">
      <button data-a="crop-cancel">Cancel</button><button data-a="crop-done" class="strong">${ic('check')}Done</button></div>`);
    pg.append(el);
    fl = { pg, c, x, y, w, h, el };
    place();
    el.addEventListener('pointerdown', e => {
      if (e.target.closest('.sel-bar')) return;
      e.stopPropagation(); e.preventDefault();
      if (fl.crop) return cropDrag(e);
      el.setPointerCapture(e.pointerId);
      const r = pg.getBoundingClientRect(), k = pxW(pg) / r.width, start = { cx: e.clientX, cy: e.clientY, x: fl.x, y: fl.y, w: fl.w, h: fl.h };
      const resize = e.target.classList.contains('handle');
      const move = m => {
        const dx = (m.clientX - start.cx) * k, dy = (m.clientY - start.cy) * k;
        if (resize) { const s = Math.max(0.1, (start.w + dx) / start.w); fl.w = start.w * s; fl.h = start.h * s; } // keeps aspect ratio
        else { fl.x = start.x + dx; fl.y = start.y + dy; }
        place();
      };
      const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); };
      el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
    });
    el.addEventListener('click', e => {
      const a = e.target.closest('.sel-bar button')?.dataset.a;
      if (a === 'copy') { clip = { kind: 'ink', c: clone(fl.c), w: fl.w, h: fl.h }; P.toast('Copied · tap the page with the lasso to paste', ''); renderDock(); }
      if (a === 'cut') { clip = { kind: 'ink', c: clone(fl.c), w: fl.w, h: fl.h }; dropFloat(); renderDock(); P.toast('Cut', ''); }
      if (a === 'del') { dropFloat(); syncUndo(); }
      if (a === 'dup') { const { pg: p, c: cc, x: xx, y: yy, w: ww, h: hh } = fl; commitFloat(); pushUndo(p); makeFloat(p, clone(cc), xx + 24 * DPR, yy + 24 * DPR, ww, hh); }
      if (a === 'crop') startCrop();
      if (a === 'crop-done') endCrop(true);
      if (a === 'crop-cancel') endCrop(false);
      if (a === 'elem') saveElement({ kind: 'ink', src: fl.c.toDataURL(), wmm: fl.w / mm2px(1, fl.pg), hmm: fl.h / mm2px(1, fl.pg) });
      if (a === 'link') openLinkDialog({ pg: fl.pg, rect: { x: fl.x, y: fl.y, w: fl.w, h: fl.h } });
    });
  }
  // Shared by ink selections and text boxes; crop only makes sense for pixels.
  const selBar = (crop = true) => `<div class="sel-bar">
      <button data-a="copy">${ic('copy')}Copy</button><button data-a="cut">${ic('cut')}Cut</button>
      <button data-a="dup">${ic('duplicate')}Duplicate</button><button data-a="del">${ic('trash')}Delete</button>
      <span class="bar-sep"></span>${crop ? `<button data-a="crop" title="Crop" aria-label="Crop">${ic('crop')}</button>` : `<button data-a="edit" title="Edit text" aria-label="Edit text">${ic('text')}</button>`}
      <button data-a="link" title="Link" aria-label="Link">${ic('link')}</button><button data-a="elem" title="Save as element" aria-label="Save as element">${ic('element')}</button></div>`;

  /* ---------- crop (images and lasso selections) ---------- */
  function startCrop() {
    fl.crop = { l: 0, t: 0, r: 1, b: 1 };
    fl.el.classList.add('cropping');
    fl.el.insertAdjacentHTML('beforeend', `<div class="crop" style="background-image:url(${fl.c.toDataURL()})">${['t', 'r', 'b', 'l', 'tl', 'tr', 'bl', 'br'].map(h => `<span class="ch" data-h="${h}"></span>`).join('')}</div>`);
    renderCrop();
  }
  function renderCrop() {
    const { l, t, r, b } = fl.crop, fw = fl.el.offsetWidth, fh = fl.el.offsetHeight;
    Object.assign(fl.el.querySelector('.crop').style, {
      left: l * 100 + '%', top: t * 100 + '%', width: (r - l) * 100 + '%', height: (b - t) * 100 + '%',
      backgroundSize: `${fw}px ${fh}px`, backgroundPosition: `${-l * fw}px ${-t * fh}px`,
    });
  }
  function cropDrag(e) {
    const h = e.target.closest('.ch')?.dataset.h;
    if (!h) return;
    fl.el.setPointerCapture(e.pointerId);
    const r = fl.el.getBoundingClientRect(), start = { ...fl.crop, cx: e.clientX, cy: e.clientY }, MIN = 0.06;
    const move = m => {
      const dx = (m.clientX - start.cx) / r.width, dy = (m.clientY - start.cy) / r.height, c = fl.crop;
      if (h.includes('l')) c.l = Math.max(0, Math.min(start.r - MIN, start.l + dx));
      if (h.includes('r')) c.r = Math.min(1, Math.max(start.l + MIN, start.r + dx));
      if (h.includes('t')) c.t = Math.max(0, Math.min(start.b - MIN, start.t + dy));
      if (h.includes('b')) c.b = Math.min(1, Math.max(start.t + MIN, start.b + dy));
      renderCrop();
    };
    const up = () => { fl.el.removeEventListener('pointermove', move); fl.el.removeEventListener('pointerup', up); };
    fl.el.addEventListener('pointermove', move); fl.el.addEventListener('pointerup', up);
  }
  function endCrop(apply) {
    const { l, t, r, b } = fl.crop;
    fl.crop = null;
    fl.el.classList.remove('cropping');
    fl.el.querySelector('.crop').remove();
    if (!apply) return;
    const sw = fl.c.width, sh = fl.c.height, c = document.createElement('canvas');
    c.width = Math.max(1, Math.round((r - l) * sw)); c.height = Math.max(1, Math.round((b - t) * sh));
    c.getContext('2d').drawImage(fl.c, l * sw, t * sh, c.width, c.height, 0, 0, c.width, c.height);
    fl.c.replaceWith(c); fl.c = c;
    Object.assign(fl, { x: fl.x + l * fl.w, y: fl.y + t * fl.h, w: fl.w * (r - l), h: fl.h * (b - t) });
    place();
  }
  const clone = c => { const n = document.createElement('canvas'); n.width = c.width; n.height = c.height; n.getContext('2d').drawImage(c, 0, 0); return n; };
  function place() {
    const W = pxW(fl.pg), H = pxH(fl.pg);
    Object.assign(fl.el.style, { left: (fl.x / W) * 100 + '%', top: (fl.y / H) * 100 + '%', width: (fl.w / W) * 100 + '%', height: (fl.h / H) * 100 + '%' });
  }
  function commitFloat() {
    if (!fl) return;
    if (fl.crop) endCrop(false);
    fl.pg._ink.getContext('2d').drawImage(fl.c, fl.x, fl.y, fl.w, fl.h);
    dropFloat();
  }
  function dropFloat() { fl?.el.remove(); fl = null; }
  function pasteAt(pg, pt) {
    ink(pg); commitFloat(); deselectT(); pushUndo(pg);
    if (clip.kind === 'text') selectT(makeText(pg, pt.x - (clip.wf * pxW(pg)) / 2, pt.y, clip));
    else makeFloat(pg, clone(clip.c), pt.x - clip.w / 2, pt.y - clip.h / 2, clip.w, clip.h);
    syncUndo();
  }
  // Where new things land: the middle of what's visible of the current page.
  function visibleCentre() {
    const pg = pageEls()[current()], r = pg.getBoundingClientRect(), v = $('scroll').getBoundingClientRect(), k = pxW(pg) / r.width;
    return { pg, x: pxW(pg) / 2, y: Math.min(pxH(pg) * 0.85, Math.max(pxH(pg) * 0.15, ((v.top + v.height / 2) - r.top) * k)) };
  }
  $('imgInput').addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    placeBitmap(await createImageBitmap(file));
  });
  // `onPage`: an image page, so the picture fills most of that page instead of landing where you look.
  function placeBitmap(bmp, size, onPage) {
    const { pg, x, y } = onPage ? { pg: onPage, x: pxW(onPage) / 2, y: pxH(onPage) / 2 } : visibleCentre();
    ink(pg); commitFloat(); deselectT(); pushUndo(pg);
    const fit = onPage ? 0.86 : 0.6, s = size ? size.w / bmp.width : Math.min(onPage ? Infinity : 1, (pxW(pg) * fit) / bmp.width, (pxH(pg) * (onPage ? fit : 0.5)) / bmp.height);
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    makeFloat(pg, c, x - c.width / 2, Math.max(0, y - c.height / 2), c.width, c.height);
    syncUndo();
  }

  /* ---------- text boxes ---------- */
  // Live objects on the page (not pixels), so they stay editable. Positions in % of the page and the font
  // size in cqw (page width), so they scale with zoom. Shown to pointers only with the text or lasso tool.
  let selT = null;
  const ptToCqw = (pt, pg) => ((pt * 0.3528) / +pg.dataset.w) * 100;
  const textStyle = () => ({ pt: st.textPt, color: colorOf('text'), font: st.font });
  function makeText(pg, x, y, { text = '', pt, color, font, wf }) {
    const el = document.createElement('div');
    el.className = 'tbox';
    el.dataset.font = font; el.dataset.pt = pt;
    const w = wf ? wf * pxW(pg) : Math.max(pxW(pg) * 0.25, Math.min(pxW(pg) * 0.5, pxW(pg) - x - mm2px(8, pg)));
    el.style.cssText = `left:${(x / pxW(pg)) * 100}%;top:${(y / pxH(pg)) * 100}%;width:${(w / pxW(pg)) * 100}%;color:${color};font-size:${ptToCqw(pt, pg)}cqw`;
    el.innerHTML = '<div class="tb-text"></div>';
    el.firstChild.textContent = text;
    pg.append(el);
    return el;
  }
  function newText(pg, p) {
    ink(pg); pushUndo(pg);
    const el = makeText(pg, p.x, p.y - mm2px(st.textPt * 0.3528 * 0.7, pg), textStyle());
    el._new = true;
    selectT(el); editT(el);
  }
  function selectT(el) {
    if (selT === el) return;
    deselectT();
    selT = el;
    el.classList.add('sel');
    el.insertAdjacentHTML('beforeend', `<span class="tb-ui tb-w" title="Width"></span><span class="tb-ui tb-s" title="Scale"></span>${selBar(false).replace('class="sel-bar">', `class="tb-ui sel-bar">${sizeCtl(+el.dataset.pt)}<span class="bar-sep"></span>`)}`);
  }
  // Text size right on the selected box: A− 14 pt A+
  const sizeCtl = pt => `<button data-a="smaller" title="Smaller" aria-label="Smaller text"><span class="aa sm">A</span></button><output class="pt">${pt}</output><button data-a="bigger" title="Bigger" aria-label="Bigger text"><span class="aa">A</span></button>`;
  function setPt(el, pt) {
    const pg = el.closest('.page');
    el.dataset.pt = pt; el.style.fontSize = ptToCqw(pt, pg) + 'cqw';
    el.querySelector('.sel-bar .pt').textContent = pt;
    st.textPt = pt;
  }
  function deselectT() {
    if (!selT) return;
    const el = selT, wasNew = el._new;
    selT = null;
    endEdit(el);
    el.classList.remove('sel');
    el.querySelectorAll('.tb-ui').forEach(u => u.remove());
    if (!el.querySelector('.tb-text').textContent.trim()) { // an empty box disappears, and so does its "created" undo step
      el.remove();
      if (wasNew && undo.at(-1) === el._undo) undo.pop();
      syncUndo();
    }
  }
  function editT(el) {
    const t = el.querySelector('.tb-text'), pg = el.closest('.page');
    if (el._new) el._undo = undo.at(-1);
    else { pushUndo(pg); el._undo = undo.at(-1); el._before = t.textContent; }
    el.classList.add('editing');
    t.contentEditable = 'plaintext-only';
    t.focus();
    getSelection().selectAllChildren(t); getSelection().collapseToEnd();
  }
  function endEdit(el) {
    if (!el.classList.contains('editing')) return;
    const t = el.querySelector('.tb-text');
    el.classList.remove('editing');
    t.contentEditable = 'false';
    if (!el._new && t.textContent === el._before && undo.at(-1) === el._undo) undo.pop(); // nothing changed
    el._new = false;
    syncUndo();
  }
  // Dock colour/font changes apply to the selected box too; its size stays its own.
  function styleSelected() {
    if (!selT || st.tool !== 'text') return;
    const pg = selT.closest('.page'), s = textStyle();
    if (!selT.classList.contains('editing')) pushUndo(pg);
    selT.dataset.font = s.font;
    selT.style.color = s.color;
  }
  const textClip = el => ({ kind: 'text', text: el.querySelector('.tb-text').textContent, pt: +el.dataset.pt, color: el.style.color, font: el.dataset.font, wf: el.offsetWidth / el.closest('.page').offsetWidth });
  $('pages').addEventListener('pointerdown', e => {
    const el = e.target.closest('.tbox');
    if (!el || e.target.closest('.sel-bar')) return;
    if (el.classList.contains('editing') && e.target.closest('.tb-text')) return; // placing the caret
    e.preventDefault();
    commitFloat(); closePops();
    const pg = el.closest('.page'), k = pg.offsetWidth / pg.getBoundingClientRect().width, kind = e.target.closest('.tb-w') ? 'w' : e.target.closest('.tb-s') ? 's' : 'move';
    const start = { cx: e.clientX, cy: e.clientY, l: el.offsetLeft, t: el.offsetTop, w: el.offsetWidth, fs: parseFloat(el.style.fontSize), pt: +el.dataset.pt };
    let moved = false;
    el.setPointerCapture(e.pointerId);
    const move = m => {
      const dx = (m.clientX - start.cx) * k, dy = (m.clientY - start.cy) * k;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      if (!moved) { moved = true; ink(pg); pushUndo(pg); selectT(el); }
      const W = pg.offsetWidth, H = pg.offsetHeight;
      if (kind === 'w') el.style.width = (Math.max(30, start.w + dx) / W) * 100 + '%';
      else if (kind === 's') { // scale: width and font size together
        const f = Math.max(0.25, (start.w + dx) / start.w);
        el.style.width = ((start.w * f) / W) * 100 + '%'; el.style.fontSize = start.fs * f + 'cqw'; el.dataset.pt = Math.round(start.pt * f);
        el.querySelector('.sel-bar .pt').textContent = st.textPt = +el.dataset.pt;
      } else { el.style.left = ((start.l + dx) / W) * 100 + '%'; el.style.top = ((start.t + dy) / H) * 100 + '%'; }
    };
    const up = () => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up);
      if (moved) return;
      if (selT === el) editT(el); // second tap: type
      else selectT(el);
    };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
  });
  $('pages').addEventListener('click', e => {
    const a = e.target.closest('.tbox .sel-bar button')?.dataset.a, el = selT;
    if (!a || !el) return;
    const pg = el.closest('.page');
    if (a === 'edit') return editT(el);
    if (a === 'smaller' || a === 'bigger') { pushUndo(pg); setPt(el, stepPt(+el.dataset.pt, a === 'bigger' ? 1 : -1)); return syncUndo(); }
    if (a === 'copy' || a === 'cut') {
      clip = textClip(el);
      navigator.clipboard?.writeText(clip.text).catch(() => {}); // also usable in other apps
      P.toast(a === 'cut' ? 'Cut' : 'Copied · paste with the text or lasso tool', ''); renderDock();
    }
    if (a === 'cut' || a === 'del') { endEdit(el); pushUndo(pg); selT = null; el.remove(); }
    if (a === 'dup') {
      const c = textClip(el); endEdit(el); pushUndo(pg);
      selectT(makeText(pg, (el.offsetLeft / pg.offsetWidth) * pxW(pg) + mm2px(5, pg), (el.offsetTop / pg.offsetHeight) * pxH(pg) + mm2px(5, pg), c));
    }
    if (a === 'elem') saveElement(textClip(el));
    if (a === 'link') openLinkDialog({ pg, tbox: el });
    syncUndo();
  });
  // A− / A+ while typing must not take the caret out of the box.
  $('pages').addEventListener('mousedown', e => { if (e.target.closest('.tbox.editing .sel-bar')) e.preventDefault(); });
  $('pages').addEventListener('keydown', e => {
    if (e.key === 'Escape' && e.target.closest('.tbox')) { e.preventDefault(); endEdit(e.target.closest('.tbox')); }
  });
  // Text from another app (⌘V with nothing copied inside Papery) becomes a text box.
  document.addEventListener('paste', e => {
    if (st.read) return;
    if (e.target.closest?.('[contenteditable="plaintext-only"], input, textarea')) return;
    const text = e.clipboardData?.getData('text/plain');
    if (!text) return;
    e.preventDefault();
    const { pg, x, y } = visibleCentre();
    clip = { kind: 'text', ...textStyle(), text, wf: 0.5 };
    pasteAt(pg, { x, y });
  });

  /* ---------- elements: saved selections and text, reusable anywhere ---------- */
  let elements = [];
  try { elements = JSON.parse(localStorage.getItem('papery-elements')) || []; } catch { /* private mode: none saved */ }
  function saveElement(item) {
    elements.unshift(item);
    try { localStorage.setItem('papery-elements', JSON.stringify(elements)); } catch { P.toast('Element kept for this session only (storage full)', ''); return; }
    P.toast('Saved to Elements · find them under the image button', '');
  }
  function renderElements() {
    $('elGrid').innerHTML = elements.length
      ? elements.map((el, i) => `<div class="el-tile" data-i="${i}">${el.kind === 'ink' ? `<img src="${el.src}" alt="">` : `<span class="el-text" data-font="${esc(el.font)}" style="color:${esc(el.color)}">${esc(el.text.slice(0, 40))}</span>`}<button class="el-x" data-x="${i}" aria-label="Remove element">${ic('x')}</button></div>`).join('')
      : '<p class="el-empty">Select something (lasso or a text box) and tap <b>Element</b> to keep it here.</p>';
  }
  $('elGrid').addEventListener('click', async e => {
    const x = e.target.closest('[data-x]'), tile = e.target.closest('.el-tile');
    if (x) { elements.splice(+x.dataset.x, 1); try { localStorage.setItem('papery-elements', JSON.stringify(elements)); } catch { /* ignore */ } return renderElements(); }
    if (!tile) return;
    closePops();
    const item = elements[+tile.dataset.i], { pg, x: cx, y } = visibleCentre();
    if (item.kind === 'text') { clip = item; return pasteAt(pg, { x: cx, y }); }
    const img = new Image(); img.src = item.src; await img.decode();
    placeBitmap(await createImageBitmap(img), { w: item.wmm * mm2px(1, pg) });
  });
  $('insPhoto').addEventListener('click', () => { closePops(); $('imgInput').click(); });

  /* ---------- undo / redo (page snapshots) ---------- */
  let undo = [], redo = [];
  // toBlob copies the bitmap synchronously, so the snapshot is the state right now.
  const snap = pg => new Promise(r => pg._ink.toBlob(r));
  // The object layer (text boxes, links) is saved as HTML next to the pixels.
  function layerOf(pg) {
    return [...pg.querySelectorAll('.tbox, .plink')].map(e => {
      const c = e.cloneNode(true);
      c.querySelectorAll('.tb-ui').forEach(u => u.remove());
      c.classList.remove('sel', 'editing');
      c.querySelector('.tb-text')?.removeAttribute('contenteditable');
      return c.outerHTML;
    }).join('');
  }
  function setLayer(pg, html) {
    if (selT && pg.contains(selT)) selT = null;
    pg.querySelectorAll('.tbox, .plink').forEach(e => e.remove());
    pg.insertAdjacentHTML('beforeend', html);
  }
  function pushUndo(pg) { undo.push({ pg, blob: snap(pg), layer: layerOf(pg) }); if (undo.length > 40) undo.shift(); redo = []; syncUndo(); }
  function syncUndo() {
    if (paneMode) post(parent, { type: 'undo', u: undo.length, r: redo.length });
    const [u, r] = sideFocus && split ? split.frame._undo || [0, 0] : [undo.length, redo.length];
    $('undo').disabled = !u; $('redo').disabled = !r;
  }
  async function step(from, to) {
    dropFloat(); clearLoop(); deselectT();
    const op = from.pop();
    if (!op) return;
    to.push({ pg: op.pg, blob: snap(op.pg), layer: layerOf(op.pg) });
    setLayer(op.pg, op.layer);
    await restore(op.pg, op.blob);
    syncUndo();
  }
  async function restore(pg, blob) {
    const bmp = await createImageBitmap(await blob), x = pg._ink.getContext('2d');
    x.clearRect(0, 0, x.canvas.width, x.canvas.height); x.drawImage(bmp, 0, 0);
  }
  $('undo').onclick = () => (sideFocus && split ? post(split.frame.contentWindow, { type: 'undo' }) : step(undo, redo));
  $('redo').onclick = () => (sideFocus && split ? post(split.frame.contentWindow, { type: 'redo' }) : step(redo, undo));

  /* ---------- page flow & navigation ---------- */
  function setFlow(f) {
    $('ed').classList.toggle('flow-h', f === 'h');
    document.querySelectorAll('#flowSeg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.f === f));
    requestAnimationFrame(updatePill);
  }
  $('m-more').addEventListener('click', e => { if (e.target.closest('#flowSeg')) e.stopPropagation(); });
  $('flowSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; Mock.st.flow = b.dataset.f; Mock.save(); setFlow(b.dataset.f); });
  function current() {
    const r = $('scroll').getBoundingClientRect(), h = $('ed').classList.contains('flow-h');
    let best = 0, bestD = Infinity;
    pageEls().forEach((p, i) => {
      const pr = p.getBoundingClientRect();
      const dd = h ? Math.abs(pr.left + pr.width / 2 - (r.left + r.width / 2)) : Math.abs(pr.top + pr.height / 3 - (r.top + r.height / 3));
      if (dd < bestD) { bestD = dd; best = i; }
    });
    return best;
  }
  function updatePill() { const d = doc(); $('pgLbl').textContent = `${d.start + current()} / ${d.total}`; sideFoot(); }
  $('scroll').addEventListener('scroll', updatePill, { passive: true });
  const go = delta => pageEls()[Math.max(0, Math.min(doc().pages.length - 1, current() + delta))]?.scrollIntoView({ behavior: 'smooth', block: 'start', inline: 'center' });
  $('prev').onclick = () => go(-1);
  $('next').onclick = () => go(1);

  addEventListener('keydown', e => {
    if (e.target.closest('input, [contenteditable]') || st.read) return;
    const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    if (mod && k === 'z') { e.preventDefault(); return $(e.shiftKey ? 'redo' : 'undo').click(); } // same target as the buttons (split side)
    if (fl && (e.key === 'Backspace' || e.key === 'Delete')) { e.preventDefault(); return fl.el.querySelector('[data-a=del]').click(); }
    if (fl && mod && ['c', 'x', 'd'].includes(k)) { e.preventDefault(); return fl.el.querySelector(`[data-a=${{ c: 'copy', x: 'cut', d: 'dup' }[k]}]`).click(); }
    if (mod && k === 'v' && clip) { e.preventDefault(); const pg = pageEls()[current()]; return pasteAt(pg, { x: pxW(pg) / 2, y: pxH(pg) * 0.3 }); }
    if (selT && (e.key === 'Backspace' || e.key === 'Delete')) { e.preventDefault(); return selT.querySelector('[data-a=del]').click(); }
    if (selT && mod && ['c', 'x', 'd'].includes(k)) { e.preventDefault(); return selT.querySelector(`[data-a=${{ c: 'copy', x: 'cut', d: 'dup' }[k]}]`).click(); }
    if (e.key === 'Escape') { deselectT(); return commitFloat(); }
    const t = { p: 'pen', h: 'highlighter', e: 'eraser', l: 'lasso', s: 'shapes', t: 'text' }[k];
    if (t && !mod) setTool(t);
  });
  addEventListener('hashchange', () => openDoc(hashId()));
  addEventListener('mockchange', drawPenPreviews);

  /* ---------- outline & bookmarks ---------- */
  let sideView = 'outline';
  function goPage(i) {
    const el = pageEls()[i];
    el.scrollIntoView({ behavior: 'smooth', block: 'start', inline: 'center' });
    el.animate([{ boxShadow: '0 0 0 4px var(--accent-line)' }, { boxShadow: '0 0 0 0 transparent' }], { duration: 1200, delay: 300 });
  }
  function outlineOf(d) {
    // PDFs bring their own outline (mock: the demo lecture has two entries)
    if (!d.outline) d.outline = d.pdf ? d.pages.slice(0, 2).map((p, i) => ({ title: ['Overview', 'Scheduling algorithms'][i], uid: uid(p) })) : [];
    return d.outline.filter(o => pageIdx(o.uid) >= 0);
  }
  function renderSide() {
    if ($('side').hidden) return;
    const d = doc();
    pick('sideSeg', sideView);
    if (sideView === 'outline') {
      const ol = outlineOf(d);
      $('sideBody').innerHTML = ol.length
        ? ol.map(o => `<div class="side-row" data-uid="${o.uid}"><span class="side-title" title="Double-tap to rename">${esc(o.title)}</span><span class="side-pg">${d.start + pageIdx(o.uid)}</span><button class="side-x" data-rm="${o.uid}" aria-label="Remove from outline">${ic('x')}</button></div>`).join('')
        : '<p class="side-empty">No outline yet. Add the page you\'re on and give it a name, like a chapter.</p>';
    } else {
      const bm = d.pages.map((p, i) => [p, i]).filter(([p]) => p.bm);
      $('sideBody').innerHTML = bm.length
        ? bm.map(([p, i]) => `<div class="side-row" data-uid="${p.uid}">${ic('bookmark')}<span class="side-title">Page ${d.start + i}</span><button class="side-x" data-unbm="${p.uid}" aria-label="Remove bookmark">${ic('x')}</button></div>`).join('')
        : '<p class="side-empty">No bookmarks. Bookmark the page you\'re on below or from the ⋯ menu.</p>';
    }
    sideFoot();
  }
  function sideFoot() {
    if ($('side').hidden) return;
    $('sideAdd').innerHTML = sideView === 'outline' ? `${ic('plus')}Add this page` : `${ic('bookmark')}${doc().pages[current()]?.bm ? 'Remove bookmark' : 'Bookmark this page'}`;
  }
  function toggleBm(i) {
    const p = doc().pages[i];
    p.bm = !p.bm;
    pageEls()[i].querySelector('.bm-ribbon').hidden = !p.bm;
    P.toast(p.bm ? `Page ${doc().start + i} bookmarked` : 'Bookmark removed', '');
    renderSide();
  }
  function renameRow(row) {
    const t = row.querySelector('.side-title'), o = doc().outline.find(x => x.uid == row.dataset.uid);
    t.contentEditable = 'plaintext-only'; t.focus(); getSelection().selectAllChildren(t);
    t.onkeydown = e => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); if (e.key === 'Escape') t.textContent = o.title; t.blur(); } };
    t.onblur = () => { o.title = t.textContent.trim() || o.title; renderSide(); };
  }
  $('outlineBtn').addEventListener('click', () => { $('side').hidden = !$('side').hidden; $('outlineBtn').setAttribute('aria-pressed', !$('side').hidden); renderSide(); });
  $('sideClose').addEventListener('click', () => $('outlineBtn').click());
  $('sideSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { sideView = b.dataset.v; renderSide(); } });
  $('sideAdd').addEventListener('click', () => {
    if (sideView === 'bm') return toggleBm(current());
    const d = doc(), p = d.pages[current()];
    outlineOf(d);
    d.outline.push({ title: `Page ${d.start + current()}`, uid: uid(p) });
    d.outline.sort((a, b) => pageIdx(a.uid) - pageIdx(b.uid));
    renderSide();
    renameRow($('sideBody').querySelector(`[data-uid="${p.uid}"]`));
  });
  $('sideBody').addEventListener('click', e => {
    const row = e.target.closest('.side-row');
    if (!row || e.target.closest('[contenteditable="plaintext-only"]')) return;
    const rm = e.target.closest('[data-rm]'), unbm = e.target.closest('[data-unbm]');
    if (rm) { doc().outline = doc().outline.filter(o => o.uid != rm.dataset.rm); return renderSide(); }
    if (unbm) return toggleBm(pageIdx(unbm.dataset.unbm));
    goPage(pageIdx(row.dataset.uid));
  });
  $('sideBody').addEventListener('dblclick', e => { const row = e.target.closest('.side-row'); if (row && sideView === 'outline') renameRow(row); });
  $('bmBtn').addEventListener('click', () => toggleBm(current()));
  document.querySelector('[data-menu="m-more"]').addEventListener('click', () => {
    $('bmBtn').lastChild.textContent = doc().pages[current()]?.bm ? 'Remove bookmark' : 'Bookmark';
  });

  /* ---------- links: page, document or web, on ink selections and text boxes ---------- */
  let linkFor = null;
  function openLinkDialog(target) {
    linkFor = target;
    const d = doc(), ol = outlineOf(d);
    $('linkPageSel').innerHTML = d.pages.map((p, i) => { const o = ol.find(x => x.uid == uid(p)); return `<option value="${p.uid}">Page ${d.start + i}${o ? ' · ' + esc(o.title) : ''}</option>`; }).join('');
    $('linkDocSel').innerHTML = P.docs.filter(x => x.id !== tab().doc).map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('');
    $('linkUrl').value = '';
    pick('linkKind', 'page'); showLinkKind();
    $('dlg-link').hidden = false;
  }
  const showLinkKind = () => { const k = picked('linkKind'); $('linkPage').hidden = k !== 'page'; $('linkDoc').hidden = k !== 'doc'; $('linkWeb').hidden = k !== 'web'; };
  $('linkKind').addEventListener('click', () => requestAnimationFrame(showLinkKind));
  // Only http(s); "example.org" gets https:// added.
  const safeUrl = u => { try { const x = new URL(/^[a-z][a-z0-9+.-]*:/i.test(u.trim()) ? u.trim() : 'https://' + u.trim()); return /^https?:$/.test(x.protocol) && x.hostname.includes('.') ? x.href : ''; } catch { return ''; } };
  $('linkGo').addEventListener('click', () => {
    const k = picked('linkKind'), v = k === 'page' ? $('linkPageSel').value : k === 'doc' ? $('linkDocSel').value : safeUrl($('linkUrl').value);
    if (!v) return P.toast('That web address doesn\'t look right', '');
    const link = `${k}:${v}`, t = linkFor;
    if (t.tbox) { pushUndo(t.pg); t.tbox.dataset.link = link; }
    else {
      commitFloat(); pushUndo(t.pg);
      const W = pxW(t.pg), H = pxH(t.pg), r = t.rect, el = document.createElement('span');
      el.className = 'plink'; el.dataset.link = link;
      el.style.cssText = `left:${(r.x / W) * 100}%;top:${(r.y / H) * 100}%;width:${(r.w / W) * 100}%;height:${(r.h / H) * 100}%`;
      el.innerHTML = ic('link');
      t.pg.append(el);
    }
    syncUndo();
    P.toast('Link added · tap it to follow', '');
  });
  function linkAt(pg, p) { // p in ink pixels
    const k = pxW(pg) / pg.offsetWidth;
    return [...pg.querySelectorAll('.plink, .tbox[data-link]')].find(el => {
      const x = el.offsetLeft * k, y = el.offsetTop * k;
      return p.x >= x && p.x <= x + el.offsetWidth * k && p.y >= y && p.y <= y + el.offsetHeight * k;
    });
  }
  function follow(link) {
    const i = link.indexOf(':'), kind = link.slice(0, i), v = link.slice(i + 1);
    if (kind === 'page') { const n = pageIdx(v); return n < 0 ? P.toast('The linked page was deleted', '') : goPage(n); }
    if (kind === 'doc') return openDoc(v);
    if (kind === 'web') window.open(v, '_blank', 'noopener');
  }
  let linkEl = null;
  function linkMenu(el) {
    linkEl = el;
    setTimeout(() => P.placeUnder($('m-link'), el)); // after the tap's click, which would close it again
  }
  $('linkOpen').addEventListener('click', () => follow(linkEl.dataset.link));
  $('linkRemove').addEventListener('click', () => {
    pushUndo(linkEl.closest('.page'));
    if (linkEl.classList.contains('plink')) linkEl.remove(); else delete linkEl.dataset.link;
    syncUndo();
  });
  // Fingers don't draw (palm rejection), so a finger tap on a link just follows it.
  let touchDown = null;
  $('pages').addEventListener('pointerdown', e => { touchDown = e.pointerType === 'touch' ? { x: e.clientX, y: e.clientY, t: performance.now() } : null; }, true);
  $('pages').addEventListener('pointerup', e => {
    if (!touchDown || Mock.st.finger || performance.now() - touchDown.t > 350 || Math.hypot(e.clientX - touchDown.x, e.clientY - touchDown.y) > 8) return;
    const pg = e.target.closest('.page');
    const lk = pg && linkAt(pg, toPx(e, pg));
    if (lk) follow(lk.dataset.link);
  });

  /* ---------- split view: a second document beside this one ---------- */
  // Mockup shortcut: the right half is a second editor in a frame (?embed&pane). It shares this dock (tool
  // state is sent over), reports where the pen went last so undo goes to that side, and the ink travels
  // with the tab when a split opens or closes. The real app renders both halves itself.
  const pending = new Map(); // tab id → ink/objects waiting until that tab's pages are on screen
  const dumpPages = list => list.map(pg => ({ ink: pg._ink?.toDataURL() || null, layer: layerOf(pg) }));
  function applyDump(list, dump) {
    dump.forEach((d, i) => {
      const pg = list[i];
      if (!pg) return;
      setLayer(pg, d.layer);
      if (!d.ink) return;
      const c = ink(pg), img = new Image();
      img.onload = () => { const x = c.getContext('2d'); x.clearRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height); };
      img.src = d.ink;
    });
  }
  function setSplitW(f) { Mock.st.splitW = Math.max(0.3, Math.min(0.7, f)); $('ed').style.setProperty('--split', Mock.st.splitW); }
  function openSplit(id) {
    closeSplit();
    const t = tabs.find(x => x.id === id);
    if (!t || id === activeId) return;
    commitFloat(); deselectT();
    const view = views.get(id);
    const dump = pending.get(id) || (view ? dumpPages(view.nodes.filter(n => n.classList?.contains('page'))) : null);
    pending.delete(id);
    const frame = document.createElement('iframe');
    frame.className = 'pane2-frame'; frame.title = docById(t.doc).title; frame.dataset.tab = id;
    frame.src = `editor.html?embed&pane#${t.doc}`;
    $('pane2').prepend(frame);
    split = { tabId: id, frame, dump };
    $('pane2').hidden = false; $('ed').classList.add('split');
    saveTabs(); renderTabs();
    requestAnimationFrame(() => { fitDock(); updatePill(); });
  }
  // The frame stays (hidden) until it has handed back its pages.
  function closeSplit() {
    if (!split) return;
    const { frame } = split;
    split = null; sideFocus = false;
    post(frame.contentWindow, { type: 'dump' });
    setTimeout(() => frame.remove(), 4000); // in case it never answers
    $('pane2').hidden = true; $('ed').classList.remove('split');
    saveTabs(); renderTabs(); syncUndo();
  }
  addEventListener('message', e => {
    if (e.origin !== location.origin || !e.data?.type) return;
    const m = e.data;
    if (paneMode) {
      if (e.source !== parent) return;
      if (m.type === 'st') { setEdge(m.edge); Object.assign(st, m.st); Object.assign(MM, m.MM); $('ed').dataset.tool = st.tool; $('ed').classList.toggle('read', st.read); if (!['text', 'lasso'].includes(st.tool)) deselectT(); }
      if (m.type === 'undo') step(undo, redo);
      if (m.type === 'redo') step(redo, undo);
      if (m.type === 'load') applyDump(pageEls(), m.dump);
      if (m.type === 'dump') { commitFloat(); deselectT(); post(parent, { type: 'dumped', dump: dumpPages(pageEls()) }); }
      return;
    }
    const frame = [...document.querySelectorAll('.pane2-frame')].find(f => f.contentWindow === e.source);
    if (!frame) return;
    if (m.type === 'ready') { sendSt(); if (split?.frame === frame && split.dump) post(frame.contentWindow, { type: 'load', dump: split.dump }); }
    if (m.type === 'focus') { sideFocus = true; closePops(); commitFloat(); deselectT(); syncUndo(); }
    if (m.type === 'undo') { frame._undo = [m.u, m.r]; syncUndo(); }
    if (m.type === 'dumped') {
      frame.remove();
      if (!tabs.some(t => t.id === frame.dataset.tab)) return; // that tab was closed meanwhile
      if (frame.dataset.tab === activeId) applyDump(pageEls(), m.dump); else pending.set(frame.dataset.tab, m.dump);
    }
  });
  if (paneMode) $('pages').addEventListener('pointerdown', () => post(parent, { type: 'focus' }), true);
  else $('pages').addEventListener('pointerdown', () => { if (split && sideFocus) { sideFocus = false; syncUndo(); } }, true);
  $('splitBtn').addEventListener('click', () => {
    const row = (attr, d, extra = '') => `<button ${attr}>${kindIcon(d)}${esc(d.title)}${extra}</button>`;
    const others = tabs.filter(t => t.id !== activeId), rest = P.docs.filter(d => !tabs.some(t => t.doc === d.id));
    $('m-split').innerHTML = (split ? `<button data-swap>${ic('flow-h')}Swap sides</button><button data-unsplit>${ic('x')}Close split view</button><div class="sep"></div>` : '')
      + (others.length ? '<div class="menu-label eyebrow">Open tabs</div>' + others.map(t => row(`data-split="${t.id}"`, docById(t.doc), t.id === split?.tabId ? '<small>shown</small>' : '')).join('') : '')
      + (rest.length ? '<div class="menu-label eyebrow">Other documents</div>' + rest.map(d => row(`data-split-doc="${d.id}"`, docById(d.id))).join('') : '');
  });
  $('m-split').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('unsplit' in b.dataset) return closeSplit();
    if ('swap' in b.dataset) { const left = activeId, right = split.tabId; activate(right); return openSplit(left); }
    let id = b.dataset.split;
    if (b.dataset.splitDoc) { // a new tab next to the current one, shown on the right
      id = 't' + Date.now().toString(36);
      tabs.splice(tabs.indexOf(tab()) + 1, 0, { id, doc: b.dataset.splitDoc });
    }
    openSplit(id);
  });
  $('splitGrip').addEventListener('pointerdown', e => {
    e.preventDefault();
    const grip = $('splitGrip'), r = $('ed').getBoundingClientRect();
    grip.setPointerCapture(e.pointerId); $('ed').classList.add('resizing');
    const move = m => setSplitW((m.clientX - r.left) / r.width);
    const up = () => { grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); $('ed').classList.remove('resizing'); Mock.save(); fitDock(); };
    grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up);
  });

  /* ---------- tabs: open documents (or single pages) side by side ---------- */
  const embed = new URLSearchParams(location.search).has('embed');
  const hashId = () => location.hash.slice(1) || 'ads';
  // First visit: two documents open, so the tab bar shows what it's for. The right half of a split only knows its own document.
  let tabs = paneMode ? [{ id: 'p', doc: hashId() }] : Mock.st.tabs?.length ? Mock.st.tabs : [{ id: 't1', doc: 'ads' }, { id: 't2', doc: 'pdf' }];
  let activeId = null;
  const tab = () => tabs.find(t => t.id === activeId);
  const views = new Map(); // background tabs keep their pages (with ink), undo history and scroll position
  function saveTabs() { if (embed) return; Mock.st.tabs = tabs; Mock.st.tab = activeId; Mock.st.split = split?.tabId; Mock.save(); }

  // Opening a document (or a single page) that already has a tab switches to it.
  function openDoc(id, page) {
    if (!P.docs.some(d => d.id === id)) id = 'ads';
    let t = tabs.find(x => x.doc === id && (x.page ?? null) === (page ?? null));
    if (!t) {
      t = { id: 't' + Date.now().toString(36), doc: id, ...(page != null && { page }) };
      tabs.splice(tab() ? tabs.indexOf(tab()) + 1 : tabs.length, 0, t);
    }
    activate(t.id);
  }
  function activate(id) {
    if (id === split?.tabId) closeSplit(); // a tab can't be on both sides
    if (id === activeId) return renderTabs();
    if (tab()) {
      commitFloat(); clearLoop(); closePops(); deselectT();
      views.set(activeId, { nodes: [...$('pages').childNodes], undo, redo, top: $('scroll').scrollTop, left: $('scroll').scrollLeft });
    }
    activeId = id;
    saveTabs();
    history.replaceState(null, '', location.search + '#' + tab().doc);
    const v = views.get(id);
    if (v) {
      views.delete(id);
      $('pages').replaceChildren(...v.nodes);
      ({ undo, redo } = v); syncUndo();
      $('scroll').scrollTo(v.left, v.top);
      docChrome();
      renderSide();
    } else {
      renderPages();
      renderSide();
      if (tab().page != null) pageEls()[tab().page]?.scrollIntoView({ block: 'start', inline: 'center' });
    }
    if (pending.has(id)) { applyDump(pageEls(), pending.get(id)); pending.delete(id); }
    renderTabs();
  }
  function closeTab(id) {
    if (id === split?.tabId) closeSplit();
    const i = tabs.findIndex(t => t.id === id);
    tabs.splice(i, 1);
    views.delete(id);
    if (!tabs.length) { activeId = null; saveTabs(); location.href = 'library.html'; return; }
    if (id !== activeId) { saveTabs(); return renderTabs(); }
    activeId = null; // nothing to keep from the closed tab
    activate(tabs[Math.min(i, tabs.length - 1)].id);
  }
  const kindIcon = d => ic(d.note ? 'note' : d.pdf ? 'pdf' : 'notebook');
  function renderTabs() {
    $('tabs').innerHTML = tabs.map(t => {
      const d = docById(t.doc), on = t.id === activeId, right = t.id === split?.tabId;
      return `<div class="tab ${right ? 'in-split' : ''}" role="tab" aria-selected="${on}" data-id="${t.id}" title="${esc(d.title)}${right ? ' (right side)' : ''}" ${on ? 'data-menu="m-title"' : ''}>${right ? ic('split') : kindIcon(d)}<span class="tab-name">${esc(d.title)}</span>${t.page != null ? `<span class="tab-page">p.${d.start + t.page}</span>` : ''}${on ? ic('chev-d', 'tab-chev') : ''}<button class="tab-x" aria-label="Close ${esc(d.title)}">${ic('x')}</button></div>`;
    }).join('');
    revealTab();
  }
  // Keep the active tab fully visible in the strip, also when the iPad rotates.
  function revealTab() {
    const strip = $('tabs'), a = strip.querySelector('[aria-selected="true"]');
    if (!a) return;
    if (a.offsetLeft < strip.scrollLeft) strip.scrollLeft = a.offsetLeft;
    else if (a.offsetLeft + a.offsetWidth > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = a.offsetLeft + a.offsetWidth - strip.clientWidth;
  }
  new ResizeObserver(revealTab).observe($('tabs'));
  $('tabs').addEventListener('click', e => {
    const el = e.target.closest('.tab');
    if (!el || el.querySelector('[contenteditable="plaintext-only"]')) return;
    if (e.target.closest('.tab-x')) { e.stopPropagation(); closePops(); return closeTab(el.dataset.id); }
    if (el.dataset.id !== activeId) { e.stopPropagation(); closePops(); activate(el.dataset.id); }
  });
  $('tabs').addEventListener('auxclick', e => { const el = e.target.closest('.tab'); if (e.button === 1 && el) closeTab(el.dataset.id); });
  // "+": a few recent documents, or browse the library folder by folder. A notebook opens as a tab;
  // its chevron goes one level deeper to open a single page in its own tab.
  let browse = null; // null = recents; otherwise the trail of folder ids, ending in 'doc:<id>' when inside a document
  const isOpen = id => tabs.some(t => t.doc === id && t.page == null);
  const docRow = d => `<div class="o-row"><button class="o-main" data-doc="${d.id}">${ic(d.kind === 'note' ? 'note' : d.kind)}<span>${esc(d.name)}</span>${isOpen(d.id) ? '<small>open</small>' : ''}</button>`
    + (d.kind === 'note' ? '' : `<button class="o-in" data-into="doc:${d.id}" aria-label="Pages of ${esc(d.name)}">${ic('chev-r')}</button>`) + '</div>';
  const findNode = (id, n = TREE) => (n.id === id ? n : (n.c || []).reduce((r, k) => r || findNode(id, k), null));
  function renderOpen() {
    const m = $('m-open');
    if (!browse) {
      m.innerHTML = `<div class="menu-label eyebrow">Recent</div>` + P.docs.slice(0, 5).map(docRow).join('')
        + `<div class="sep"></div><div class="o-row"><button class="o-main" data-into="root">${ic('folder')}<span>Browse…</span></button></div>`;
      return;
    }
    const at = browse.at(-1), crumbs = browse.filter(x => !x.startsWith('doc:')).map(id => findNode(id).n);
    let head, body;
    if (at.startsWith('doc:')) {
      const d = docById(at.slice(4));
      head = esc(d.title);
      body = d.pages.map((_, i) => `<div class="o-row"><button class="o-main" data-page="${i}" data-pdoc="${at.slice(4)}">${ic('pages')}<span>Page ${d.start + i}</span></button></div>`).join('');
    } else {
      const node = findNode(at);
      head = esc(node.n);
      body = (node.c || []).map(f => `<div class="o-row"><button class="o-main" data-into="${f.id}">${ic('folder')}<span>${esc(f.n)}</span></button><span class="o-in">${ic('chev-r')}</span></div>`).join('')
        + P.docs.filter(d => d.path === node.n).map(docRow).join('');
      if (!body) body = '<p class="o-empty">Nothing in here yet</p>';
    }
    m.innerHTML = `<div class="o-head"><button class="icon-btn sm" data-back aria-label="Back">${ic('chev-l')}</button><div><b>${head}</b>${crumbs.length > 1 || at.startsWith('doc:') ? `<small>${crumbs.map(esc).join(' › ')}</small>` : ''}</div></div><div class="o-list">${body}</div>`;
  }
  $('tabAdd').addEventListener('click', () => { browse = null; renderOpen(); });
  $('m-open').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    e.stopPropagation(); // the menu re-renders under the tap; don't let the global handler see a "click outside"
    if (b.dataset.into) { browse = [...(browse || []), b.dataset.into]; return renderOpen(); }
    if ('back' in b.dataset) { browse.pop(); if (!browse.length) browse = null; return renderOpen(); }
    closePops();
    if (b.dataset.doc) openDoc(b.dataset.doc);
    if (b.dataset.page) openDoc(b.dataset.pdoc, +b.dataset.page);
  });
  $('pageTab').addEventListener('click', () => openDoc(tab().doc, current()));
  $('closeTab').addEventListener('click', () => closeTab(activeId));
  // The shared move dialog comes from lib.js; label it with the current name when it opens.
  $('moveBtn').addEventListener('click', () => { document.querySelector('#dlg-move h2').textContent = `Move “${doc().title}”`; });

  /* ---------- rename in the tab ---------- */
  $('renameBtn').addEventListener('click', () => {
    const el = $('tabs').querySelector('[aria-selected="true"]'), name = el.querySelector('.tab-name'), before = name.textContent;
    el.removeAttribute('data-menu'); // taps while typing must not reopen the menu
    name.contentEditable = 'plaintext-only';
    name.focus(); getSelection().selectAllChildren(name);
    name.onkeydown = e => {
      if (e.key === 'Enter') { e.preventDefault(); name.blur(); }
      if (e.key === 'Escape') { name.textContent = before; name.blur(); }
    };
    name.onblur = () => {
      const v = name.textContent.trim();
      if (v && v !== before) { doc().title = v; P.toast(`Renamed to “${v}”`, 'Undo'); } // a document always keeps a name
      renderTabs();
    };
  });

  /* ---------- read-only ---------- */
  // Reading view: tools, options and undo go away, nothing on the pages reacts except links.
  function setRead(on) {
    commitFloat(); deselectT(); clearLoop(); closePops(); setPull(0);
    st.read = on;
    $('ed').classList.toggle('read', on);
    $('readBtn').setAttribute('aria-pressed', on);
    $('readBtn').title = on ? 'Back to editing' : 'Read-only';
    sendSt();
  }
  $('readBtn').addEventListener('click', () => setRead(!st.read));
  $('readChip').addEventListener('click', () => setRead(false));

  if (paneMode) $('ed').classList.add('pane');
  setEdge(Mock.st.dock || 'top');
  setSplitW(Mock.st.splitW || 0.5);
  // Reload keeps the tab you were on; a link from the library (editor.html#id) opens that document.
  const saved = tabs.find(t => t.id === Mock.st.tab);
  const splitWas = Mock.st.split;
  if (saved && (!location.hash || saved.doc === hashId())) activate(saved.id);
  else openDoc(hashId());
  setFlow(Mock.st.flow || 'v');
  if (paneMode) post(parent, { type: 'ready' });
  else if (splitWas && splitWas !== activeId && tabs.some(t => t.id === splitWas)) openSplit(splitWas);
})();
