// The pages overview: every page of the notebook as a thumbnail. Tap one to go there; "Select" to pick
// pages to duplicate, export or delete; drag a page to move it (Pencil or mouse: press and move; a finger:
// press a moment first, so a plain swipe still scrolls). The editor hands in what it needs (`ed`).
import { t } from './i18n.js';
import { esc, icon } from './ui.js';
import { pageSVG } from './symbols.js';

export function openOverview(ed) {
  const sel = new Set();
  let selecting = false;
  const scrim = document.createElement('div');
  scrim.className = 'scrim overview';
  scrim.dataset.dialog = '';
  scrim.innerHTML = `<div class="sheet full" role="dialog" aria-modal="true" aria-labelledby="ovTitle">
    <div class="sheet-head">
      <button class="icon-btn" data-a="close" aria-label="${esc(t('backToNotebook'))}" style="margin-left:-10px">${icon('back')}</button>
      <div><h2 id="ovTitle">${esc(t('pagesTitle'))}</h2><p>${esc(ed.title())}</p></div><span style="flex:1"></span>
      <button class="btn" data-a="select" aria-pressed="false">${icon('check')}<span>${esc(t('select'))}</span></button>
      <button class="btn" data-a="add">${icon('plus')}${esc(t('addPage'))}</button>
      <button class="btn primary" data-a="close">${esc(t('done'))}</button>
    </div>
    <div class="sheet-body ov-body"><div class="thumbs"></div></div>
    <div class="island action-bar" hidden>
      <span class="count"></span><span class="vsep"></span>
      <button class="btn quiet sm" data-a="dup">${icon('duplicate')}${esc(t('sel_dup'))}</button>
      <button class="btn quiet sm" data-a="export">${icon('share')}${esc(t('export'))}</button>
      <button class="btn quiet sm danger" data-a="del">${icon('trash')}${esc(t('sel_del'))}</button>
      <span class="vsep"></span><button class="icon-btn sm" data-a="clear" aria-label="${esc(t('clearSelection'))}">${icon('x')}</button>
    </div>
  </div>`;
  document.querySelector('.screen').append(scrim);
  const $q = s => scrim.querySelector(s), grid = $q('.thumbs'), body = $q('.ov-body');
  const back = document.activeElement;

  // Thumbnails are drawn when they come into view, again when their page changes.
  const drawn = new WeakMap(); // canvas -> page version it shows
  const io = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) paint(e.target); }, { root: body, rootMargin: '300px' });
  async function paint(card) {
    const p = ed.pages().find(x => x.id === card.dataset.id), c = card.querySelector('canvas');
    if (!p || !c) return;
    const v = ed.version(p.id);
    if (drawn.get(c) === v) return;
    drawn.set(c, v);
    const r = card.querySelector('.pg').getBoundingClientRect();
    Object.assign(c, { width: Math.round(r.width * devicePixelRatio), height: Math.round(r.height * devicePixelRatio) });
    await ed.drawThumb(p, c).catch(() => {});
  }

  function render(insertAt = -1, dragging = '') {
    const list = ed.pages(), cur = ed.current();
    io.disconnect();
    grid.classList.toggle('selecting', selecting);
    grid.innerHTML = list.map((p, i) => `<div class="thumb${sel.has(p.id) ? ' selected' : ''}${i === cur ? ' current' : ''}${p.id === dragging ? ' ghost' : ''}" data-id="${esc(p.id)}" role="button" tabindex="0" aria-label="${esc(t('pageN', { n: i + 1 }))}">
        ${i === insertAt ? '<span class="insert"></span>' : ''}
        <div class="pg" style="--ar:${p.w}/${p.h}">${pageSVG(p)}<canvas></canvas><span class="tick">${icon('check')}</span></div>
        <span class="no">${i + 1}</span></div>`).join('')
      + `<div class="thumb add" data-a="add" role="button" tabindex="0"><div class="pg" style="--ar:${list.at(-1)?.w || 210}/${list.at(-1)?.h || 297}">${insertAt === list.length ? '<span class="insert"></span>' : ''}${icon('plus', 'lg')}</div><span class="no">${esc(t('addPage'))}</span></div>`;
    for (const card of grid.querySelectorAll('.thumb[data-id]')) io.observe(card);
    $q('.action-bar').hidden = !sel.size;
    $q('.action-bar .count').textContent = t('nSelected', { n: sel.size });
    $q('[data-a="select"]').setAttribute('aria-pressed', selecting);
  }
  render();
  requestAnimationFrame(() => grid.querySelector('.thumb.current')?.scrollIntoView({ block: 'center' }));
  // Changes made elsewhere (another device, undo) show up here too.
  let pressing = false; // a finger resting on a page, about to drag it: a redraw now would pull it away
  const off = ed.onChange(() => {
    for (const id of sel) if (!ed.pages().some(p => p.id === id)) sel.delete(id);
    if (!dragging && !pressing) render(); else stale = true;
  });
  let stale = false;

  function close() {
    off(); io.disconnect();
    scrim.remove();
    back?.focus?.();
  }
  // Escape (ui.js hides the topmost dialog): close for real.
  new MutationObserver(() => { if (scrim.hidden) close(); }).observe(scrim, { attributes: true, attributeFilter: ['hidden'] });

  async function act(a) {
    const ids = ed.pages().filter(p => sel.has(p.id)).map(p => p.id);
    if (a === 'close') return close();
    if (a === 'select') { selecting = !selecting; if (!selecting) sel.clear(); return render(); }
    if (a === 'clear') { sel.clear(); selecting = false; return render(); }
    if (a === 'add') { await ed.addPage(); return requestAnimationFrame(() => body.scrollTo({ top: body.scrollHeight, behavior: 'smooth' })); }
    if (a === 'dup') { await ed.duplicatePages(ids); sel.clear(); return render(); }
    if (a === 'del') { await ed.deletePages(ids); sel.clear(); selecting = false; return render(); }
    if (a === 'export') { close(); return ed.exportSheet(ids); }
  }
  scrim.addEventListener('click', e => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a && !e.target.closest('.thumb[data-id]')) act(a);
  });
  grid.addEventListener('keydown', e => {
    const card = e.target.closest('.thumb');
    if (!card || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    if (card.dataset.a) return act(card.dataset.a);
    tap(card.dataset.id);
  });
  function tap(id) {
    if (!selecting) { close(); return ed.goTo(ed.pages().findIndex(p => p.id === id)); }
    sel.has(id) ? sel.delete(id) : sel.add(id);
    render();
  }

  // Dragging a page to another place.
  let dragging = false;
  const noScroll = e => { if (dragging) e.preventDefault(); };
  document.addEventListener('touchmove', noScroll, { passive: false });
  grid.addEventListener('pointerdown', e => {
    const card = e.target.closest('.thumb[data-id]');
    if (!card || e.button > 0) return;
    const id = card.dataset.id, start = { x: e.clientX, y: e.clientY }, touch = e.pointerType === 'touch';
    const host = $q('.sheet'), hr = host.getBoundingClientRect(), pr = card.querySelector('.pg').getBoundingClientRect();
    let ghost = null, to = -1, armed = !touch, moved = false;
    pressing = true;
    const hold = touch && setTimeout(() => { armed = dragging = true; card.classList.add('lifted'); }, 350);
    const move = m => {
      if (m.pointerId !== e.pointerId) return;
      const far = Math.hypot(m.clientX - start.x, m.clientY - start.y) > 6;
      if (far) moved = true;
      if (!armed) { if (far) end(); return; } // a finger moved before the long press: it's a scroll
      if (!ghost && !far) return;
      if (!ghost) {
        dragging = true;
        ghost = document.createElement('div');
        ghost.className = 'drag-ghost';
        Object.assign(ghost.style, { width: `${pr.width}px`, height: `${pr.height}px` });
        ghost.innerHTML = card.querySelector('.pg').innerHTML;
        const src = card.querySelector('canvas'), copy = ghost.querySelector('canvas');
        if (src?.width) { Object.assign(copy, { width: src.width, height: src.height }); copy.getContext('2d').drawImage(src, 0, 0); }
        host.append(ghost);
      }
      Object.assign(ghost.style, { left: `${m.clientX - hr.left - pr.width / 2}px`, top: `${m.clientY - hr.top - pr.height / 2}px` });
      // The new place: before the first page whose middle is right of / below the pointer.
      const cards = [...grid.querySelectorAll('.thumb[data-id]')];
      to = cards.findIndex(c => { const r = c.getBoundingClientRect(); return m.clientY < r.bottom && (m.clientX < r.left + r.width / 2 || m.clientY < r.top); });
      if (to < 0) to = cards.length;
      markInsert(to, id);
      // Near the top or bottom edge: scroll along.
      const br = body.getBoundingClientRect();
      if (m.clientY < br.top + 60) body.scrollBy(0, -12); else if (m.clientY > br.bottom - 60) body.scrollBy(0, 12);
    };
    const end = () => {
      clearTimeout(hold);
      dragging = pressing = false;
      if (stale) { stale = false; requestAnimationFrame(() => render()); }
      card.classList.remove('lifted');
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', cancel);
    };
    const cancel = () => { end(); ghost?.remove(); render(); };
    const up = async u => {
      if (u.pointerId !== e.pointerId) return;
      end();
      if (!ghost) { if (!moved) tap(id); return; }
      ghost.remove();
      await ed.movePage(id, to);
      render();
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', cancel);
  });
  // While dragging, only the insert mark and the faded original change: no full redraw, so nothing flickers.
  function markInsert(to, id) {
    grid.querySelector('.insert')?.remove();
    for (const c of grid.querySelectorAll('.thumb[data-id]')) c.classList.toggle('ghost', c.dataset.id === id);
    const target = [...grid.querySelectorAll('.thumb')][to];
    (target?.querySelector('.pg') ? (to === ed.pages().length ? target.querySelector('.pg') : target) : null)?.insertAdjacentHTML('afterbegin', '<span class="insert"></span>');
  }
  const stopListening = new MutationObserver(() => { if (!scrim.isConnected) { document.removeEventListener('touchmove', noScroll); stopListening.disconnect(); } });
  stopListening.observe(document.querySelector('.screen'), { childList: true });
}
