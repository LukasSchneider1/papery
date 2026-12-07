// Library chrome shared by library, recents, search, trash and empty-state mockups.
const ic = P.icon;

P.docRow = (d, { path = true, when = d.edited, acts = '' } = {}) => `
  <a class="row" href="${P.docHref(d)}">
    <span class="sym">${P.symbol(d)}</span>
    <span style="min-width:0"><b>${d.html || d.name}</b>${path ? `<span class="path">${ic('folder')}${d.path}</span>` : ''}</span>
    <span class="when">${when}</span>
    ${acts || `<span class="acts"><button class="icon-btn sm" data-menu="m-doc" aria-label="More">${ic('more')}</button></span>`}
  </a>`;

P.libOverlays = () => `
  <div class="menu" id="m-new">
    <a href="new-notebook.html">${ic('notebook')}New notebook<small class="mouse-only">⌘N</small></a>
    <a href="editor.html#note">${ic('note')}Quick note<small class="mouse-only">⇧⌘N</small></a>
    <button data-open="dlg-folder">${ic('folder-add')}New folder</button>
    <div class="sep"></div>
    <a href="import-pdf.html">${ic('import')}Import PDF…</a>
  </div>
  <div class="menu" id="m-doc">
    <a href="editor.html">${ic('notebook')}Open</a>
    <button data-toast="Renamed to “Databases (WS 26/27)”">${ic('rename')}Rename</button>
    <button data-toast="Added to Favourites">${ic('star')}Add to Favourites</button>
    <button data-toast="Duplicated “Databases”">${ic('duplicate')}Duplicate</button>
    <button data-open="dlg-move">${ic('folder-move')}Move to…</button>
    <button data-open="dlg-cover">${ic('image')}Change cover…</button>
    <a href="export.html">${ic('share')}Export & share…</a>
    <div class="sep"></div>
    <button class="danger" data-toast="“Databases” moved to Trash">${ic('trash')}Move to Trash</button>
  </div>
  <div class="menu" id="m-sort">
    <div class="menu-label eyebrow">Sort by</div>
    <button>Last edited<span class="check">${ic('check')}</span></button>
    <button>Name</button>
    <button>Date created</button>
    <div class="sep"></div>
    <button>Folders on top<span class="check">${ic('check')}</span></button>
  </div>
  <div class="scrim" id="dlg-folder" data-dialog hidden>
    <div class="sheet" style="width:min(100%,420px)">
      <div class="sheet-head"><div><h2>New folder</h2><p>in Semester 3</p></div><button class="icon-btn" data-close aria-label="Close">${ic('x')}</button></div>
      <div class="sheet-body"><input class="field" value="Exam prep" aria-label="Folder name"></div>
      <div class="sheet-foot"><span class="grow"></span><button class="btn quiet" data-close>Cancel</button><button class="btn primary" data-close data-toast="Folder created">Create folder</button></div>
    </div>
  </div>
  <div class="scrim" id="dlg-cover" data-dialog hidden>
    <div class="sheet" style="width:min(100%,460px)">
      <div class="sheet-head"><div><h2>Cover</h2></div><button class="icon-btn" data-close aria-label="Close">${ic('x')}</button></div>
      <div class="sheet-body cover-pick">
        <div class="cover-pv" id="coverPv"></div>
        <div>
          <div class="wrap-row" id="coverSw"></div>
          <div class="wrap-row" style="margin-top:14px">
            <button class="btn sm" id="coverUp">${ic('image')}Upload image…</button>
            <button class="btn sm quiet" id="coverRm" hidden>Remove image</button>
          </div>
          <input type="file" id="coverIn" accept="image/*" hidden>
        </div>
      </div>
      <div class="sheet-foot"><span class="grow"></span><button class="btn quiet" data-close>Cancel</button><button class="btn primary" data-close data-toast="Cover updated">Save</button></div>
    </div>
  </div>
  <div class="scrim" id="dlg-move" data-dialog hidden>
    <div class="sheet" style="width:min(100%,460px)">
      <div class="sheet-head"><div><h2>Move “Databases”</h2></div><button class="icon-btn" data-close aria-label="Close">${ic('x')}</button></div>
      <div class="sheet-body">
        <div class="mtree" id="mtree"></div>
        <div class="move-to" id="moveTo"></div>
      </div>
      <div class="sheet-foot"><button class="btn quiet" data-open="dlg-folder">${ic('folder-add')}New folder</button><span class="grow"></span><button class="btn quiet" data-close>Cancel</button><button class="btn primary" data-close id="moveGo">Move here</button></div>
    </div>
  </div>
</div>`;

// Folder tree for the move dialog. The item currently lives in "Semester 3".
const TREE = { n: 'Library', id: 'root', c: [
  { n: 'Semester 3', id: 's3', c: [{ n: 'Exercises', id: 'ex' }, { n: 'Exam prep', id: 'exam' }] },
  { n: 'Semester 2', id: 's2', c: [{ n: 'Analysis', id: 'an' }, { n: 'Programming I', id: 'p1', c: [{ n: 'Projects', id: 'proj' }] }] },
  { n: 'Personal', id: 'pers', c: [{ n: 'Recipes', id: 'rec' }] },
  { n: 'Archive', id: 'arch', c: [{ n: 'Semester 1', id: 's1', c: [{ n: 'Math', id: 'math' }, { n: 'Intro to CS', id: 'intro' }] }] },
] };
const mv = { open: new Set(['root', 's3']), sel: 'exam', here: 's3' };
function pathTo(node, id, trail = []) {
  if (node.id === id) return [...trail, node.n];
  for (const k of node.c || []) { const r = pathTo(k, id, [...trail, node.n]); if (r) return r; }
}
function renderMove() {
  const el = document.getElementById('mtree');
  if (!el) return;
  const rows = [];
  (function walk(node, d) {
    const kids = node.c?.length, open = mv.open.has(node.id), here = node.id === mv.here;
    const guides = Array.from({ length: d }, (_, i) => `<span class="g" style="left:${17 + i * 22}px"></span>`).join('');
    rows.push(`<div class="mrow ${here ? 'here' : ''}" style="--d:${d}" data-id="${node.id}" aria-selected="${node.id === mv.sel}">${guides}
      <button class="tw ${open ? 'open' : ''}" data-tw="${node.id}" ${kids ? '' : 'style="visibility:hidden"'} aria-label="Expand">${ic('chev-r')}</button>
      ${ic(node.id === 'root' ? 'library' : 'folder')}<span class="nm">${node.n}</span>${here ? '<span class="badge">now here</span>' : node.id === mv.sel ? ic('check') : ''}</div>`);
    if (kids && open) node.c.forEach(k => walk(k, d + 1));
  })(TREE, 0);
  el.innerHTML = rows.join('');
  document.getElementById('moveTo').innerHTML = 'Move to ' + pathTo(TREE, mv.sel).map(n => `<b>${n}</b>`).join(ic('chev-r'));
  document.getElementById('moveGo').dataset.toast = `Moved to “${pathTo(TREE, mv.sel).at(-1)}”`;
}
document.addEventListener('click', e => {
  const tw = e.target.closest('[data-tw]');
  if (tw) { const id = tw.dataset.tw; mv.open.has(id) ? mv.open.delete(id) : mv.open.add(id); return renderMove(); }
  const row = e.target.closest('.mrow');
  if (row && !row.classList.contains('here')) { mv.sel = row.dataset.id; mv.open.add(row.dataset.id); renderMove(); }
});

// Cover dialog: a colour, or an uploaded image (cropped to fill the cover).
const cov = { cover: 'graphite', img: null };
function renderCover() {
  const pv = document.getElementById('coverPv');
  if (!pv) return;
  pv.innerHTML = P.symbol({ kind: 'notebook', cover: cov.cover, paper: 'dotted', coverImg: cov.img });
  document.getElementById('coverSw').innerHTML = Object.entries(P.covers).map(([k, c]) => `<button class="swatch" style="--c:${c};width:32px;height:32px" data-cv="${k}" aria-pressed="${!cov.img && k === cov.cover}" title="${k}"></button>`).join('');
  document.getElementById('coverRm').hidden = !cov.img;
}
document.addEventListener('click', e => {
  const sw = e.target.closest('[data-cv]');
  if (sw) { cov.cover = sw.dataset.cv; cov.img = null; renderCover(); }
  if (e.target.closest('#coverUp')) document.getElementById('coverIn').click();
  if (e.target.closest('#coverRm')) { cov.img = null; renderCover(); }
});
document.addEventListener('change', e => {
  if (e.target.id !== 'coverIn' || !e.target.files[0]) return;
  const fr = new FileReader();
  fr.onload = () => { cov.img = fr.result; renderCover(); };
  fr.readAsDataURL(e.target.files[0]);
  e.target.value = '';
});

// Double-tap "New" = quick note.
let lastNew = 0;
document.addEventListener('click', e => {
  if (!e.target.closest('[data-menu="m-new"]')) return;
  const now = Date.now();
  if (now - lastNew < 350) location.href = 'editor.html#note';
  lastNew = now;
}, true);

document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('[data-sidebar]').forEach(el => (el.innerHTML = P.sidebar(el.dataset.sidebar)));
  document.querySelector('[data-lib-overlays]')?.insertAdjacentHTML('afterend', P.libOverlays());
  renderMove(); renderCover();
  // search field jumps to the search mockup
  document.querySelectorAll('.search input').forEach(inp => inp.addEventListener('keydown', e => { if (e.key === 'Enter') location.href = 'search.html'; }));
});

