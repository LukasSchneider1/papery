// The library page: folders, notebooks, recents, favourites, search and trash, all views of the
// user's "library" document. Views are hash routes: #/  #/f/<id>  #/recents  #/favourites  #/trash  #/search/<q>
import { Sync } from './sync.js';
import { api } from './api.js';
import { t } from './i18n.js';
import { $, esc, icon, LOGO, toast, openMenu, sheet, ask, confirmSheet, when } from './ui.js';
import * as L from './libmodel.js';
import { newId } from '../shared/doc.js';
import { symbol, keepCover, folderSVG, pageSVG, ILLO } from './symbols.js';

const sync = await Sync.start();
const lib = await sync.open('library');

// Per-device view preferences.
const prefs = (() => {
  const def = { view: 'grid', sort: 'edited', foldersTop: true, open: [] };
  try { return { ...def, ...JSON.parse(localStorage.getItem('papery-lib')) }; } catch { return def; }
})();
const savePrefs = () => { try { localStorage.setItem('papery-lib', JSON.stringify(prefs)); } catch { /* blocked */ } };

const els = () => lib.els;
const nameOf = id => els()[id]?.name || t('untitled');
const editorHref = id => `editor.html?doc=${encodeURIComponent(id)}`;

const decode = s => { try { return decodeURIComponent(s); } catch { return ''; } };

function route() {
  const [, view = '', arg = ''] = location.hash.split('/');
  if (view === 'f') return { view: 'folder', folder: decode(arg) };
  if (['recents', 'favourites', 'trash'].includes(view)) return { view };
  if (view === 'search') return { view, q: decode(arg) };
  return { view: 'folder', folder: '' };
}
const go = hash => { if (location.hash !== hash) location.hash = hash; else render(); };

// ---------- static labels ----------
$('q').placeholder = t('search');
$('quickBtn').querySelector('span').textContent = t('quickNote');
$('newBtn').querySelector('span').textContent = t('new');
$('drawerBtn').setAttribute('aria-label', t('showFolders'));
$('q').setAttribute('aria-label', t('search'));
// Set by the login page when a recovery code was used: say so once.
const note = sessionStorage.getItem('papery-note');
if (note) { sessionStorage.removeItem('papery-note'); setTimeout(() => toast(t('recoveryUsed')), 300); }

sync.onStatus((s, n) => {
  $('saveState').dataset.s = s;
  $('saveState').textContent = s === 'offline' ? (n ? t('offline', { n }) : t('offlineNone')) : s === 'full' ? t('full', { n }) : t(s);
});

// ---------- rendering ----------
let renderLater = false;
function render() {
  if (dragging) { renderLater = true; return; } // a redraw now would pull the dragged item away; after the drop
  const r = route();
  if (r.view === 'folder' && r.folder && (!L.allFolders(els()).some(f => f.id === r.folder))) return go('#/');
  try { sessionStorage.setItem('papery-back', location.hash || '#/'); } catch { /* blocked */ }
  if (r.view !== 'search' && document.activeElement !== $('q')) $('q').value = '';
  renderSide(r);
  renderHead(r);
  renderContent(r);
  $('screen').classList.remove('drawer-open');
}

function renderSide(r) {
  const e = els();
  const books = L.allBooks(e);
  const nav = (hash, ic, label, on, count = '', attr = '') =>
    `<a href="${hash}" ${on ? 'aria-current="page"' : ''} ${attr}>${icon(ic)}${esc(label)}${count !== '' ? `<span class="count">${count}</span>` : ''}</a>`;
  const open = new Set(prefs.open);
  const tree = [];
  (function walk(parent, d) {
    for (const f of L.sortList(L.foldersIn(e, parent), 'name')) {
      const kids = L.foldersIn(e, f.id).length;
      const on = r.view === 'folder' && r.folder === f.id;
      tree.push(`<div class="trow" style="--d:${d}">${kids ? `<button class="tw ${open.has(f.id) ? 'open' : ''}" data-tw="${esc(f.id)}" aria-expanded="${open.has(f.id)}" aria-label="${esc(t('expand'))}">${icon('chev-r')}</button>` : '<span class="tw"></span>'}
        <a href="#/f/${encodeURIComponent(f.id)}" data-drop="${esc(f.id)}" ${on ? 'aria-current="page"' : ''}>${icon('folder', 'fi')}<span class="nm">${esc(f.name)}</span></a></div>`);
      if (kids && open.has(f.id)) walk(f.id, d + 1);
    }
  })('', 0);
  $('side').innerHTML = `
    <a class="brand" href="#/">${LOGO}papery</a>
    <nav class="nav">
      ${nav('#/', 'library', t('library'), r.view === 'folder' && !r.folder, books.length, 'data-drop=""')}
      ${nav('#/recents', 'clock', t('recents'), r.view === 'recents')}
      ${nav('#/favourites', 'star', t('favourites'), r.view === 'favourites', books.filter(b => b.fav).length || '')}
      ${nav('#/trash', 'trash', t('trash'), r.view === 'trash', L.trashTop(e).length || '')}
    </nav>
    <div class="nav-head"><span class="eyebrow">${esc(t('folders'))}</span><button class="icon-btn sm" data-act="newFolder" aria-label="${esc(t('newFolder'))}">${icon('plus')}</button></div>
    <nav class="nav tree">${tree.join('')}</nav>
    <div class="side-foot"><nav class="nav">${nav('settings.html', 'settings', t('settings'), false)}</nav></div>`;
}

function renderHead(r) {
  const e = els();
  let title, crumbs = '';
  if (r.view === 'folder') {
    title = r.folder ? nameOf(r.folder) : t('library');
    if (r.folder) {
      const path = L.pathTo(e, r.folder).slice(0, -1);
      crumbs = [`<a href="#/">${esc(t('library'))}</a>`, ...path.map(id => `<a href="#/f/${encodeURIComponent(id)}">${esc(nameOf(id))}</a>`), `<span>${esc(title)}</span>`].join(icon('chev-r'));
    }
  } else if (r.view === 'search') title = t('searchTitle', { q: r.q });
  else title = t(r.view);
  $('title').textContent = title;
  $('crumbs').innerHTML = crumbs;
  $('crumbs').hidden = !crumbs;
  document.title = `${title} · Papery`;

  let tools = '';
  if (r.view === 'folder' || r.view === 'favourites') {
    tools = `<button class="icon-btn" data-act="sortMenu" aria-label="${esc(t('sortBy'))}">${icon('sort')}</button>
      <div class="seg" data-group id="viewSeg">
        <button aria-pressed="${prefs.view === 'grid'}" data-v="grid" aria-label="${esc(t('grid'))}">${icon('pages')}</button>
        <button aria-pressed="${prefs.view === 'list'}" data-v="list" aria-label="${esc(t('list'))}">${icon('list')}</button>
      </div>`;
  }
  if (r.view === 'trash' && L.trashTop(e).length) tools = `<button class="btn" data-act="emptyTrash">${icon('trash')}${esc(t('emptyTrash'))}</button>`;
  if (r.view === 'folder' && r.folder) tools = `<button class="icon-btn" data-more="${esc(r.folder)}" aria-label="${esc(t('more'))}">${icon('more')}</button>` + tools;
  $('tools').innerHTML = tools;
  $('viewSeg')?.addEventListener('pick', ev => { prefs.view = ev.detail.dataset.v; savePrefs(); render(); });
}

const card = b => `
  <div class="doc" data-item="${esc(b.id)}">
    <a class="cover" href="${editorHref(b.id)}" data-openbook="${esc(b.id)}" aria-label="${esc(t('open'))} ${esc(b.name)}">${symbol(b)}${b.fav ? `<span class="fav">${icon('star-fill')}</span>` : ''}</a>
    <div class="title"><span class="name">${esc(b.name)}</span><button class="icon-btn sm" data-more="${esc(b.id)}" aria-label="${esc(t('more'))}">${icon('more')}</button></div>
    <span class="sub">${esc(when(b.edited || b.created))}</span>
  </div>`;

const pathLabel = id => {
  const p = L.pathTo(els(), id).filter(x => x !== id);
  return p.length ? p.map(nameOf).join(' / ') : t('library');
};

function row(item, { path = false, whenMs, mark = '', acts } = {}) {
  const folder = item.type === 'folder';
  const href = folder ? `#/f/${encodeURIComponent(item.id)}` : editorHref(item.id);
  let name = esc(item.name);
  if (mark) {
    const i = item.name.toLowerCase().indexOf(mark.toLowerCase());
    if (i >= 0) name = esc(item.name.slice(0, i)) + `<mark>${esc(item.name.slice(i, i + mark.length))}</mark>` + esc(item.name.slice(i + mark.length));
  }
  // The whole row is clickable through .hit; its buttons sit above it (no buttons inside links). A notebook
  // in the trash still opens (to read it, or take something out); a folder there has no view to go to.
  const hit = acts && folder ? '' : `<a class="hit" href="${href}" ${folder ? '' : `data-openbook="${esc(item.id)}"`} aria-label="${esc(item.name)}"></a>`;
  return `<div class="row${acts ? ' trash-row' : ''}" ${acts ? '' : `data-item="${esc(item.id)}"`}>${hit}
    <span class="sym">${folder ? folderSVG() : symbol(item)}</span>
    <span style="min-width:0"><b>${name}</b>${path ? `<span class="path">${icon('folder')}${esc(pathLabel(item.id))}</span>` : ''}</span>
    <span class="when">${esc(when(whenMs ?? item.edited ?? item.created))}</span>
    ${acts || `<span class="acts"><button class="icon-btn sm" data-more="${esc(item.id)}" aria-label="${esc(t('more'))}">${icon('more')}</button></span>`}
  </div>`;
}

function empty(illo, title, text, acts = '') {
  return `<div class="empty"><div class="empty-inner">${illo}<h2>${esc(title)}</h2><p>${esc(text)}</p>${acts ? `<div class="acts">${acts}</div>` : ''}</div></div>`;
}

const newActs = (label = t('newNotebook')) =>
  `<button class="btn primary" data-act="newNotebook">${icon('notebook')}${esc(label)}</button><button class="btn" data-act="quickNote">${icon('note')}${esc(t('quickNote'))}</button>`;

function booksView(books) {
  const sorted = L.sortList(books, prefs.sort);
  return prefs.view === 'grid'
    ? `<div class="shelf"><a class="doc new-tile" href="#" data-act="newNotebook"><span class="cover">${icon('plus')}</span><div class="name">${esc(t('new'))}</div></a>${sorted.map(card).join('')}</div>`
    : `<div class="list">${sorted.map(b => row(b)).join('')}</div>`;
}

function renderContent(r) {
  const e = els();
  let html = '';
  if (r.view === 'folder') {
    const folders = L.sortList(L.foldersIn(e, r.folder), prefs.sort === 'edited' ? 'name' : prefs.sort);
    const books = L.booksIn(e, r.folder);
    if (!folders.length && !books.length) {
      html = r.folder
        ? empty(ILLO.folder, t('emptyFolderTitle', { name: nameOf(r.folder) }), t('emptyFolderText'), newActs(t('newHere')))
        : empty(ILLO.desk, t('emptyFirstTitle'), t('emptyFirstText'), newActs());
    } else {
      const fHtml = folders.length ? `<div class="section-head"><span class="eyebrow">${esc(t('folders'))}</span><span class="line"></span></div>
        <div class="folders">${folders.map(f => {
          const n = L.foldersIn(e, f.id).length + L.booksIn(e, f.id).length;
          return `<div class="folder" data-item="${esc(f.id)}" data-drop="${esc(f.id)}"><a class="hit" href="#/f/${encodeURIComponent(f.id)}" aria-label="${esc(f.name)}"></a>${folderSVG()}<span class="txt"><b>${esc(f.name)}</b><span>${esc(n === 1 ? t('item1') : t('items', { n }))}</span></span><button class="icon-btn sm" data-more="${esc(f.id)}" aria-label="${esc(t('more'))}">${icon('more')}</button></div>`;
        }).join('')}</div>` : '';
      const bHtml = `<div class="section-head"><span class="eyebrow">${esc(t('notebooks'))}</span><span class="line"></span></div>${booksView(books)}`;
      html = prefs.foldersTop ? fHtml + bHtml : bHtml + fHtml;
    }
  } else if (r.view === 'recents') {
    const list = L.allBooks(e).filter(b => b.opened).sort((a, b) => b.opened - a.opened).slice(0, 40);
    html = list.length ? `<div class="list">${list.map(b => row(b, { path: true, whenMs: b.opened })).join('')}</div>`
      : empty(ILLO.clock, t('emptyRecentsTitle'), t('emptyRecentsText'));
  } else if (r.view === 'favourites') {
    const list = L.allBooks(e).filter(b => b.fav);
    html = list.length ? booksView(list).replace(/<a class="doc new-tile"[\s\S]*?<\/a>/, '') : empty(ILLO.star, t('emptyFavTitle'), t('emptyFavText'));
  } else if (r.view === 'search') {
    const found = L.search(e, r.q);
    html = found.length ? `<div class="list">${L.sortList(found, 'name').map(x => row(x, { path: true, mark: r.q.trim() })).join('')}</div>`
      : empty(ILLO.search, t('emptySearchTitle', { q: r.q }), t('emptySearchText'), `<a class="btn" href="#/">${esc(t('clearSearch'))}</a>`);
  } else if (r.view === 'trash') {
    const list = L.trashTop(e);
    html = list.length ? `<div class="list">${list.map(x => row(x, {
      whenMs: x.trashed,
      acts: `<span class="acts"><button class="btn sm" data-act="restore" data-id="${esc(x.id)}">${esc(t('restore'))}</button><button class="btn sm quiet" data-act="purge" data-id="${esc(x.id)}">${esc(t('deleteForever'))}</button></span>`,
    })).join('')}</div>` : empty(ILLO.trash, t('emptyTrashTitle'), t('emptyTrashText'));
  }
  $('content').innerHTML = html;
}

// ---------- actions ----------
const here = () => { const r = route(); return r.view === 'folder' ? r.folder : ''; };

async function openBook(id) {
  await lib.change(id, { opened: Date.now() });
  location.href = editorHref(id);
}

async function newFolder(parent = here()) {
  const name = await ask(t('newFolder'), { label: t('folderName'), ok: t('createFolder'), sub: parent ? t('newInFolder', { name: nameOf(parent) }) : '' });
  if (!name) return;
  await lib.change(L.newFolder(name, parent));
  toast(t('created', { name: L.cleanName(name) }));
}

async function quickNote() {
  const date = new Date().toLocaleDateString(document.documentElement.lang, { day: 'numeric', month: 'short' });
  const [[id, fields]] = L.newBook({ kind: 'note', name: t('noteName', { date }), parent: here(), cover: 'lilac', paper: 'dotted', color: 'cream' });
  await lib.change(id, fields);
  openBook(id);
}

// A notebook made from a PDF: the file goes to the server first, the editor then makes one page per PDF page.
const pdfInput = Object.assign(document.createElement('input'), { type: 'file', accept: 'application/pdf,.pdf', hidden: true });
document.body.append(pdfInput);
pdfInput.addEventListener('change', () => {
  const file = pdfInput.files[0];
  pdfInput.value = '';
  if (file) importPdf(file);
});
async function importPdf(file) {
  // A quick look at the first bytes, so a wrong file doesn't become an empty notebook.
  if (new TextDecoder().decode(await file.slice(0, 1024).arrayBuffer()).indexOf('%PDF-') < 0) return toast(t('pdfUnreadable'));
  const [[id, fields]] = L.newBook({ name: file.name.replace(/\.pdf$/i, '') || t('untitled'), parent: here(), cover: 'graphite', paper: 'blank', size: L.SIZES.A4 });
  let src;
  try { src = await sync.putFile(id, file.type === 'application/pdf' ? file : new Blob([file], { type: 'application/pdf' })); }
  catch (e) { return toast(e.status ? e.message : t('fileNotKept')); }
  await lib.change(id, { ...fields, opened: Date.now() });
  location.href = `${editorHref(id)}&import=${encodeURIComponent(src)}`;
}

// The server builds the PDF; the browser just downloads it.
function exportPdf(id) {
  const a = Object.assign(document.createElement('a'), { href: `api/docs/${encodeURIComponent(id)}/pdf`, download: '' });
  document.body.append(a); a.click(); a.remove();
}

async function trashItem(id) {
  const name = nameOf(id);
  await lib.change(L.trash(id));
  toast(t('trashed', { name }), t('undo'), () => lib.change(L.restore(els(), id)));
}

async function rename(id) {
  const name = await ask(t('renameTitle', { name: nameOf(id) }), { initial: nameOf(id), label: t('name') });
  if (name && L.cleanName(name) !== nameOf(id)) await lib.change(id, { name: L.cleanName(name) });
}

function newNotebookSheet() {
  const s = { kind: 'notebook', paper: 'lined', color: 'white', size: 'A5', o: 'p', cover: 'moss', w: 300, h: 300 };
  const cap = w => t(w);
  const body = `<div class="new-grid">
    <div class="new-preview"><div class="pv-page" id="pvPage"></div><div class="pv-cover" id="pvCover"></div><div class="pv-meta" id="pvMeta"></div></div>
    <div class="new-form">
      <div class="form-row" style="margin-top:4px"><span class="eyebrow">${esc(t('name'))}</span><input class="field" name="name" maxlength="200" autocomplete="off" placeholder="${esc(t('untitled'))}"></div>
      <div class="form-row"><span class="eyebrow">${esc(t('type'))}</span>
        <div class="seg full" data-group id="nbKind"><button type="button" aria-pressed="true" data-v="notebook">${icon('notebook')}${esc(t('notebook'))}</button><button type="button" aria-pressed="false" data-v="note">${icon('note')}${esc(t('quickNote'))}</button></div></div>
      <div class="form-row"><span class="eyebrow">${esc(t('paper'))}</span><div class="paper-opts" data-group id="nbPaper">${L.PAPERS.map(p =>
        `<button type="button" class="paper-opt" aria-pressed="${p === s.paper}" data-v="${p}"><span class="pp">${pageSVG({ paper: p, w: 90, h: 120 })}</span>${esc(cap(p))}</button>`).join('')}</div></div>
      <div class="form-row"><span class="eyebrow">${esc(t('paperColour'))}</span><div class="paper-colors" data-group id="nbColor">${Object.entries(L.PAPER_COLORS).map(([k, v]) =>
        `<button type="button" class="paper-color" aria-pressed="${k === s.color}" data-v="${k}"><i style="--c:${v.bg}"></i>${esc(t(k))}</button>`).join('')}</div></div>
      <div class="form-row"><span class="eyebrow">${esc(t('size'))}</span>
        <div class="wrap-row"><div class="wrap-row" data-group id="nbSize">${Object.entries(L.SIZES).map(([k, [w, h]]) =>
          `<button type="button" class="chip" aria-pressed="${k === s.size}" data-v="${k}">${k}<small>${w}×${h}</small></button>`).join('')}<button type="button" class="chip" aria-pressed="false" data-v="Custom">${esc(t('custom'))}</button></div>
          <span style="flex:1"></span>
          <div class="seg" data-group id="nbOrient"><button type="button" aria-pressed="true" data-v="p" aria-label="${esc(t('portrait'))}">${icon('tablet')}</button><button type="button" aria-pressed="false" data-v="l" aria-label="${esc(t('landscape'))}">${icon('tablet-l')}</button></div></div>
        <div class="wrap-row" id="nbCustom" hidden style="margin-top:4px">
          <label class="dim"><input class="field" name="cw" type="number" min="${L.MIN_MM}" max="${L.MAX_MM}" value="300" inputmode="numeric"><span>mm</span></label><span class="muted">×</span>
          <label class="dim"><input class="field" name="ch" type="number" min="${L.MIN_MM}" max="${L.MAX_MM}" value="300" inputmode="numeric"><span>mm</span></label>
          <span class="muted" style="font-size:12.5px">${L.MIN_MM} – ${L.MAX_MM} mm</span></div></div>
      <div class="form-row" id="nbCoverRow"><span class="eyebrow">${esc(t('cover'))}</span><div class="wrap-row" data-group id="nbCover">${Object.entries(L.COVERS).map(([k, c]) =>
        `<button type="button" class="swatch" style="--c:${c};width:34px;height:34px" aria-pressed="${k === s.cover}" data-v="${k}" title="${k}"></button>`).join('')}</div></div>
    </div></div>`;
  const clamp = v => Math.min(L.MAX_MM, Math.max(L.MIN_MM, Math.round(+v) || L.MIN_MM));
  const dims = form => {
    let [w, h] = s.size === 'Custom' ? [clamp(form.cw.value), clamp(form.ch.value)] : L.SIZES[s.size];
    if (s.size !== 'Custom' && s.o === 'l') [w, h] = [h, w];
    return [w, h];
  };
  return sheet({
    title: t('newNotebook'), sub: here() ? t('newInFolder', { name: nameOf(here()) }) : '', ok: t('createNotebook'),
    body, bare: true, width: 860, cls: 'new-nb',
    onOpen({ form }) {
      const q = sel => form.querySelector(sel);
      const draw = () => {
        const custom = s.size === 'Custom', [w, h] = dims(form);
        q('#nbCustom').hidden = !custom;
        q('#nbOrient').hidden = custom;
        q('#pvPage').className = 'pv-page' + (w > h ? ' landscape' : '');
        q('#pvPage').style.width = custom ? `${Math.max(24, Math.round(Math.min(220, 250 * w / h)))}px` : '';
        q('#pvPage').innerHTML = pageSVG({ paper: s.paper, color: s.color, w, h });
        q('#pvCover').innerHTML = symbol({ kind: s.kind, cover: s.cover, paper: s.paper, color: s.color });
        q('#pvMeta').textContent = `${custom ? `${w}×${h} mm` : s.size} · ${t(s.paper)} · ${t(s.color)}`;
        q('#nbCoverRow').hidden = s.kind === 'note';
        const note = s.kind === 'note';
        form.querySelector('h2').textContent = note ? t('newNote') : t('newNotebook');
        form.querySelector('.sheet-foot .primary').textContent = note ? t('createNote') : t('createNotebook');
      };
      for (const [id, key] of [['#nbKind', 'kind'], ['#nbPaper', 'paper'], ['#nbColor', 'color'], ['#nbSize', 'size'], ['#nbOrient', 'o'], ['#nbCover', 'cover']]) {
        q(id).addEventListener('pick', e => { s[key] = e.detail.dataset.v; draw(); });
      }
      for (const n of ['cw', 'ch']) { form[n].addEventListener('input', draw); form[n].addEventListener('change', () => { form[n].value = clamp(form[n].value); draw(); }); }
      draw();
    },
    async value({ form }) {
      const name = L.cleanName(form.name.value) || t('untitled');
      const [[id, fields]] = L.newBook({ kind: s.kind, name, parent: here(), cover: s.cover, paper: s.paper, color: s.color, size: dims(form) });
      await lib.change(id, fields);
      return id;
    },
  }).then(id => id && openBook(id));
}

function moveSheet(id) {
  const e = els();
  const targets = new Set(L.moveTargets(e, id).map(f => f.id));
  const now = L.parentOf(e, id);
  let sel = now;
  const open = new Set(['', ...L.pathTo(e, now)]);
  const draw = form => {
    const rows = [];
    (function walk(fid, d) {
      const kids = L.sortList(L.foldersIn(e, fid), 'name').filter(f => targets.has(f.id));
      const guides = Array.from({ length: d }, (_, i) => `<span class="g" style="left:${17 + i * 22}px"></span>`).join('');
      const isHere = fid === now;
      rows.push(`<div class="mrow ${isHere ? 'here' : ''}" style="--d:${d}" data-id="${esc(fid)}" aria-selected="${fid === sel && !isHere}">${guides}
        <button type="button" class="tw ${open.has(fid) ? 'open' : ''}" data-tw="${esc(fid)}" ${kids.length ? '' : 'style="visibility:hidden"'} aria-label="${esc(t('expand'))}">${icon('chev-r')}</button>
        ${icon(fid ? 'folder' : 'library')}<span class="nm">${esc(fid ? nameOf(fid) : t('library'))}</span>${isHere ? `<span class="badge">${esc(t('nowHere'))}</span>` : fid === sel ? icon('check') : ''}</div>`);
      if (kids.length && open.has(fid)) kids.forEach(k => walk(k.id, d + 1));
    })('', 0);
    form.querySelector('.mtree').innerHTML = rows.join('');
    const path = [t('library'), ...L.pathTo(e, sel).map(nameOf)];
    form.querySelector('.move-to').innerHTML = `${esc(t('moveToPath'))} ` + (sel ? path : [t('library')]).map(n => `<b>${esc(n)}</b>`).join(icon('chev-r'));
    form.querySelector('.sheet-foot .primary').disabled = sel === now;
  };
  return sheet({
    title: t('moveTitle', { name: nameOf(id) }), ok: t('move'), width: 460,
    body: '<div class="mtree"></div><div class="move-to"></div>',
    onOpen({ form }) {
      form.querySelector('.mtree').addEventListener('click', ev => {
        const tw = ev.target.closest('[data-tw]');
        if (tw) { const f = tw.dataset.tw; open.has(f) ? open.delete(f) : open.add(f); return draw(form); }
        const r = ev.target.closest('.mrow');
        if (r && !r.classList.contains('here')) { sel = r.dataset.id; open.add(sel); draw(form); }
      });
      draw(form);
    },
    value: () => sel,
  }).then(async target => {
    if (target === null || target === now) return;
    await lib.change(L.move(els(), id, target));
    toast(t('moved', { name: target ? nameOf(target) : t('library') }));
  });
}

// Cover images are scaled down in the browser before upload: a cover never needs more than ~480 px.
async function shrink(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 480 / bmp.height, 360 / bmp.width);
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.86));
  if (!blob) throw new Error(t('imageUnreadable'));
  return blob;
}

function coverSheet(id) {
  const b = els()[id];
  let cover = b.cover;
  // A picked image stays in the browser until Save, so Cancel leaves nothing behind on the server.
  let picked = null, pickedUrl = '';
  const forget = () => { if (pickedUrl) URL.revokeObjectURL(pickedUrl); picked = null; pickedUrl = ''; };
  return sheet({
    title: t('cover'), width: 460,
    body: `<div class="cover-pick"><div class="cover-pv"></div><div>
      <div class="wrap-row cov-sw">${Object.entries(L.COVERS).map(([k, c]) => `<button type="button" class="swatch" style="--c:${c};width:32px;height:32px" data-v="${k}" title="${k}"></button>`).join('')}</div>
      <div class="wrap-row" style="margin-top:14px"><button type="button" class="btn sm cov-up">${icon('image')}${esc(t('uploadImage'))}</button>
      <button type="button" class="btn sm quiet cov-rm">${esc(t('removeImage'))}</button></div>
      <input type="file" class="cov-in" accept="image/*" hidden></div></div>`,
    onOpen({ form, error }) {
      const q = s => form.querySelector(s);
      const draw = () => {
        q('.cover-pv').innerHTML = symbol({ ...b, cover: picked ? 'img:' : cover, coverUrl: pickedUrl });
        form.querySelectorAll('.cov-sw .swatch').forEach(s => s.setAttribute('aria-pressed', !picked && s.dataset.v === cover));
        q('.cov-rm').hidden = !picked && !cover.startsWith('img:');
      };
      q('.cov-sw').addEventListener('click', e => { const s = e.target.closest('.swatch'); if (s) { forget(); cover = s.dataset.v; draw(); } });
      q('.cov-up').addEventListener('click', () => q('.cov-in').click());
      q('.cov-rm').addEventListener('click', () => { forget(); cover = L.COVERS[b.cover] ? b.cover : 'moss'; draw(); });
      q('.cov-in').addEventListener('change', async e => {
        const f = e.target.files[0];
        e.target.value = '';
        if (!f) return;
        try { const blob = await shrink(f); forget(); picked = blob; pickedUrl = URL.createObjectURL(blob); error(''); draw(); }
        catch { error(t('imageUnreadable')); }
      });
      draw();
    },
    value: async () => {
      if (!picked) return cover;
      const name = await sync.putFile('library', picked); // (kept on the device until the server has it)
      keepCover(name, URL.createObjectURL(picked));
      return `img:${name}`;
    },
  }).then(c => { forget(); return c && c !== b.cover && lib.change(id, { cover: c }); });
}

function itemMenu(id, trigger) {
  const it = els()[id];
  if (!it) return;
  const b = (act, ic, label, cls = '') => `<button class="${cls}" data-act="${act}" data-id="${esc(id)}">${icon(ic)}${esc(label)}</button>`;
  const folder = it.type === 'folder';
  $('menu').innerHTML = [
    folder ? '' : b('open', 'notebook', t('open')),
    b('rename', 'rename', t('rename')),
    folder ? '' : b('fav', 'star', it.fav ? t('removeFav') : t('addFav')),
    b('move', 'folder-move', t('moveTo')),
    folder ? '' : b('duplicate', 'duplicate', t('duplicate')),
    folder ? '' : b('exportPdf', 'pdf', t('exportPdf')),
    folder || it.kind === 'note' ? '' : b('cover', 'image', t('changeCover')),
    '<div class="sep"></div>',
    b('trash', 'trash', t('toTrash'), 'danger'),
  ].join('');
  openMenu($('menu'), trigger, 'end');
}

function newMenu(trigger) {
  $('menu').innerHTML = `<button data-act="newNotebook">${icon('notebook')}${esc(t('newNotebook'))}</button>
    <button data-act="quickNote">${icon('note')}${esc(t('quickNote'))}</button>
    <button data-act="newFolder">${icon('folder-add')}${esc(t('newFolder'))}</button>
    <div class="sep"></div><button data-act="importPdf">${icon('import')}${esc(t('importPdfLib'))}</button>`;
  openMenu($('menu'), trigger, 'end');
}

function sortMenu(trigger) {
  const opt = (k, label) => `<button data-act="sort" data-v="${k}">${esc(label)}${prefs.sort === k ? `<span class="check">${icon('check')}</span>` : ''}</button>`;
  $('menu').innerHTML = `<div class="menu-label eyebrow">${esc(t('sortBy'))}</div>${opt('edited', t('sortEdited'))}${opt('name', t('sortName'))}${opt('created', t('sortCreated'))}
    <div class="sep"></div><button data-act="foldersTop">${esc(t('foldersTop'))}${prefs.foldersTop ? `<span class="check">${icon('check')}</span>` : ''}</button>`;
  openMenu($('menu'), trigger, 'end');
}

const ACTIONS = {
  open: id => openBook(id),
  rename,
  fav: id => { const on = !els()[id].fav; lib.change(id, { fav: on }); toast(on ? t('favAdded') : t('favRemoved')); },
  move: moveSheet,
  // The server copies the notebook's pages and files; then it gets its library entry.
  duplicate: async id => {
    const copy = newId();
    try { await api(`docs/${encodeURIComponent(id)}/copy`, { method: 'POST', body: { to: copy } }); }
    catch (e) { return toast(e.status ? e.message : t('duplicateOffline')); }
    await lib.change(L.duplicate(els(), id, copy, t('copyName', { name: nameOf(id) })));
    toast(t('duplicated'));
  },
  cover: coverSheet,
  trash: trashItem,
  restore: id => { const name = nameOf(id); lib.change(L.restore(els(), id)); toast(t('restored', { name })); },
  purge: async id => {
    if (await confirmSheet(t('deleteTitle', { name: nameOf(id) }), t('deleteText'), t('deleteForever'))) {
      await lib.change(L.purge(els(), id));
      toast(t('deleted'));
    }
  },
  emptyTrash: async () => {
    const n = L.trashTop(els()).length;
    if (await confirmSheet(t('emptyTitle'), t('emptyText', { n }), t('emptyTrash'))) { await lib.change(L.emptyTrash(els())); toast(t('trashEmptied')); }
  },
  newFolder: () => newFolder(),
  importPdf: () => pdfInput.click(),
  exportPdf,
  newNotebook: newNotebookSheet,
  quickNote,
  sort: (_, el) => { prefs.sort = el.dataset.v; savePrefs(); render(); },
  foldersTop: () => { prefs.foldersTop = !prefs.foldersTop; savePrefs(); render(); },
};

document.addEventListener('click', e => {
  const tw = e.target.closest('[data-tw]');
  if (tw && tw.closest('#side')) {
    e.preventDefault();
    const id = tw.dataset.tw, open = new Set(prefs.open);
    open.has(id) ? open.delete(id) : open.add(id);
    prefs.open = [...open];
    savePrefs();
    return renderSide(route());
  }
  const more = e.target.closest('[data-more]');
  if (more) { e.preventDefault(); return itemMenu(more.dataset.more, more); }
  if (e.target.closest('#newBtn')) return newMenu($('newBtn'));
  const a = e.target.closest('[data-act]');
  if (a) {
    e.preventDefault();
    if (a.dataset.act === 'sortMenu') return sortMenu(a);
    return ACTIONS[a.dataset.act]?.(a.dataset.id, a);
  }
  const ob = e.target.closest('[data-openbook]');
  if (ob && !e.metaKey && !e.ctrlKey) { e.preventDefault(); return openBook(ob.dataset.openbook); }
  if (e.target.closest('[data-drawer]')) $('screen').classList.toggle('drawer-open');
});

$('quickBtn').addEventListener('click', quickNote);

// ---------- drag and drop ----------
// Notebooks and folders can be dragged onto a folder (in the list or the sidebar) or onto "Library".
// Mouse or Pencil: press and move. A finger: press a moment first, so a plain swipe still scrolls.
let dragging = null, touchPress = false; // dragging: { id, ghost, target }
document.addEventListener('touchmove', e => { if (dragging) e.preventDefault(); }, { passive: false });
document.addEventListener('dragstart', e => { if (e.target.closest?.('[data-item]')) e.preventDefault(); }); // no native link dragging
document.addEventListener('contextmenu', e => { if (dragging || (touchPress && e.target.closest?.('[data-item]'))) e.preventDefault(); }); // a long press drags instead
document.addEventListener('pointerdown', e => {
  const item = e.target.closest('[data-item]');
  if (!item || e.button > 0 || e.target.closest('button, .acts')) return;
  const id = item.dataset.item, x0 = e.clientX, y0 = e.clientY, touch = e.pointerType === 'touch';
  let armed = !touch;
  touchPress = touch;
  const hold = touch && setTimeout(() => { armed = true; start(e); item.classList.add('lifted'); }, 400);
  const start = m => {
    const ghost = document.createElement('div');
    ghost.className = 'lib-ghost';
    const sym = item.querySelector('.sym, .cover');
    ghost.innerHTML = `<span class="g-sym">${(sym ? sym.innerHTML : item.querySelector('svg')?.outerHTML || '').replace(/<span class="fav">[\s\S]*?<\/span>/, '')}</span><span>${esc(nameOf(id))}</span>`;
    document.body.append(ghost);
    dragging = { id, ghost, target: null };
    item.classList.add('dragged');
    place(m);
  };
  const place = m => {
    dragging.ghost.style.transform = `translate(${m.clientX + 12}px, ${m.clientY + 12}px)`;
    const el = document.elementFromPoint(m.clientX, m.clientY)?.closest('[data-drop]');
    const to = el?.dataset.drop, e2 = els();
    const ok = el && to !== id && (e2[id]?.parent || '') !== to && (!to || L.moveTargets(e2, id).some(f => f.id === to));
    if (dragging.target && dragging.target !== el) dragging.target.classList.remove('drop-on');
    dragging.target = ok ? el : null;
    el?.classList.toggle('drop-on', !!ok);
  };
  const move = m => {
    if (m.pointerId !== e.pointerId) return;
    const far = Math.hypot(m.clientX - x0, m.clientY - y0) > 6;
    if (!armed) { if (far) end(); return; } // a finger moved before the long press: it's a scroll
    if (!dragging && far) start(m);
    if (dragging) place(m);
  };
  const end = () => {
    clearTimeout(hold);
    touchPress = false;
    removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', cancel);
    item.classList.remove('lifted', 'dragged');
    const d = dragging;
    dragging = null;
    d?.ghost.remove(); d?.target?.classList.remove('drop-on');
    if (renderLater) { renderLater = false; render(); }
    return d;
  };
  const cancel = () => end();
  const up = async u => {
    if (u.pointerId !== e.pointerId) return;
    const d = end();
    if (!d) return;
    // The click that ends a drag doesn't open what was dragged.
    addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => removeEventListener('click', swallow, true), 300);
    if (!d.target) return;
    const to = d.target.dataset.drop;
    await lib.change(L.move(els(), d.id, to));
    toast(t('moved', { name: to ? nameOf(to) : t('library') }));
  };
  addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', cancel);
});
const swallow = c => { c.preventDefault(); c.stopPropagation(); };

// A PDF dropped onto the library from the computer becomes a notebook here.
document.addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
document.addEventListener('drop', e => {
  const file = [...(e.dataTransfer?.files || [])].find(f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
  if (!e.dataTransfer?.files.length) return;
  e.preventDefault();
  if (file) importPdf(file); else toast(t('pdfUnreadable'));
});

// Search as you type; the URL keeps the query so back/forward work.
$('q').addEventListener('input', () => {
  const q = $('q').value;
  const hash = q.trim() ? `#/search/${encodeURIComponent(q)}` : '#/';
  history.replaceState(null, '', hash);
  render();
});

document.addEventListener('keydown', e => {
  const typing = e.target.closest('input, textarea, [contenteditable]');
  if ((e.key === '/' && !typing) || (e.key === 'k' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); $('q').focus(); }
});

addEventListener('hashchange', () => { render(); $('content').scrollTop = 0; });
lib.on(render);

// Offline use: the most recent notebooks are kept on this device, with their pages and their PDFs and
// images, also when they were last used on another device. (Pulled into IndexedDB here; the files go
// through the service worker, which stores them where it runs, i.e. over HTTPS.)
const KEEP = 6;
let keeping = false;
async function keepRecent() {
  if (keeping || !navigator.onLine) return;
  keeping = true;
  try {
    await lib.pull(); // a first visit: the library itself may still be on its way
    // On the very first visit the service worker takes over only once it has stored the app.
    if ('serviceWorker' in navigator && isSecureContext && !navigator.serviceWorker.controller) {
      await new Promise(ok => { navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true }); setTimeout(ok, 30_000); });
    }
    const worker = !!navigator.serviceWorker?.controller, get = url => (worker ? fetch(url).catch(() => {}) : null);
    const books = L.allBooks(els());
    // covers, for the library itself: the server's copy (one picked here may still be shown from the device)
    for (const b of books) if (b.cover?.startsWith('img:')) await get(`api/docs/library/assets/${encodeURIComponent(b.cover.slice(4))}`);
    const recent = books.sort((a, b) => Math.max(b.opened || 0, b.edited || 0) - Math.max(a.opened || 0, a.edited || 0)).slice(0, KEEP);
    for (const b of recent) {
      const d = await sync.open(b.id);
      await d.pull();
      await d.flush(); // saved now, not in a few seconds: this page may be left any moment
      const files = new Set(Object.values(d.els).flatMap(f => [f.pdf, f.img, f.type === 'image' && f.src]).filter(Boolean));
      for (const src of files) await get(`api/docs/${encodeURIComponent(b.id)}/assets/${encodeURIComponent(src)}`);
    }
  } finally { keeping = false; }
}
setTimeout(() => keepRecent().catch(() => {}), 2500);
// Covers picked offline and not uploaded yet are shown from the device.
(async () => {
  let found = false;
  for (const b of L.allBooks(els())) {
    const name = b.cover?.startsWith('img:') && b.cover.slice(4), blob = name && (await sync.file('library', name).catch(() => null));
    if (blob) { keepCover(name, URL.createObjectURL(blob)); found = true; }
  }
  if (found) render();
})();
addEventListener('online', () => keepRecent().catch(() => {}));
render();
// Back from a notebook (the editor's home button): scrolled where you left this view.
try {
  const [hash, y] = (sessionStorage.getItem('papery-back-y') || '').split('|');
  if (hash === (location.hash || '#/')) $('content').scrollTop = +y || 0;
} catch { /* blocked */ }
$('content').addEventListener('scroll', () => {
  try { sessionStorage.setItem('papery-back-y', `${location.hash || '#/'}|${Math.round($('content').scrollTop)}`); } catch { /* blocked */ }
}, { passive: true });
