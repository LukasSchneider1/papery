// The library as data: folders and notebooks are elements of the user's "library" document.
//   folder:   { type: 'folder', name, parent, created, trashed }
//   notebook: { type: 'notebook', kind: 'notebook'|'note', name, parent, cover, paper, color, size: [w, h] mm,
//               created, edited, opened, fav, trashed }
// parent '' is the top level. trashed is 0 or the time it went to the trash. Deleting for good sets del.
// Functions here read `els` (live elements) and return changes as [[id, fields], …] for Doc.change().
import { newId } from '../shared/doc.js';

export const COVERS = { graphite: '#2C312E', fjord: '#33617F', mist: '#9DBBD3', moss: '#4F6E4A', sage: '#A7BEA4', lilac: '#B3A4D8', rose: '#E8B0BF', ochre: '#E3B652' };
export const PAPERS = ['blank', 'lined', 'squared', 'dotted'];
export const PAPER_COLORS = { white: { bg: '#FFFFFF', rule: '#C6D2DD' }, cream: { bg: '#FAF4E6', rule: '#DACBAA' }, dark: { bg: '#24272B', rule: '#414851' } };
export const SIZES = { A4: [210, 297], A5: [148, 210], B5: [176, 250], Letter: [216, 279] };
export const MIN_MM = 50, MAX_MM = 2000; // custom paper: bigger than A0, well inside PDF's page-size limit

const isFolder = e => e?.type === 'folder';
const isBook = e => e?.type === 'notebook';

// A parent that was deleted for good (maybe on another device) counts as the top level, so nothing gets lost.
// So does a cycle: two offline devices can move A into B and B into A; both then show at the top level.
export const parentOf = (els, id) => {
  const p = els[id]?.parent || '';
  if (!p || !isFolder(els[p])) return '';
  for (let cur = p, guard = 0; cur; cur = els[cur]?.parent || '', guard++) {
    if (cur === id || guard > 200) return '';
    if (!isFolder(els[cur])) break;
  }
  return p;
};

// Trashed itself or inside a trashed folder.
export function inTrash(els, id) {
  for (let cur = id, guard = 0; cur && guard < 200; cur = parentOf(els, cur), guard++) {
    if (els[cur]?.trashed) return true;
  }
  return false;
}

const live = (els, test) => Object.entries(els).filter(([id, e]) => test(e) && !inTrash(els, id)).map(([id, e]) => ({ id, ...e }));

export const foldersIn = (els, parent) => live(els, isFolder).filter(f => parentOf(els, f.id) === parent);
export const booksIn = (els, parent) => live(els, isBook).filter(b => parentOf(els, b.id) === parent);
export const allBooks = els => live(els, isBook);
export const allFolders = els => live(els, isFolder);

// Folder ids from the top level down to `id` (inclusive when it's a folder).
export function pathTo(els, id) {
  const out = [];
  for (let cur = isFolder(els[id]) ? id : parentOf(els, id), guard = 0; cur && guard < 200; cur = parentOf(els, cur), guard++) out.unshift(cur);
  return out;
}

export function descendants(els, folderId) {
  const out = [];
  const walk = f => {
    for (const [id, e] of Object.entries(els)) {
      if (parentOf(els, id) !== f) continue;
      out.push(id);
      if (isFolder(e)) walk(id);
    }
  };
  walk(folderId);
  return out;
}

// What the Trash view lists: things trashed themselves, not the contents of a trashed folder.
export const trashTop = els => Object.entries(els)
  .filter(([id, e]) => (isFolder(e) || isBook(e)) && e.trashed && !inTrash(els, parentOf(els, id)))
  .map(([id, e]) => ({ id, ...e }))
  .sort((a, b) => b.trashed - a.trashed);

export function sortList(list, by) {
  const cmp = {
    name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }),
    created: (a, b) => (b.created || 0) - (a.created || 0),
    edited: (a, b) => (b.edited || b.created || 0) - (a.edited || a.created || 0),
  }[by] || (() => 0);
  return [...list].sort(cmp);
}

// Case- and accent-insensitive name search over folders and notebooks.
export function search(els, q) {
  const norm = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const needle = norm(q.trim());
  if (!needle) return [];
  return [...allFolders(els), ...allBooks(els)].filter(e => norm(e.name).includes(needle));
}

// Folders an item may move into: not itself, not anything inside it.
export function moveTargets(els, id) {
  const banned = new Set([id, ...(isFolder(els[id]) ? descendants(els, id) : [])]);
  return allFolders(els).filter(f => !banned.has(f.id));
}

// ---------- changes ----------
export const cleanName = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 200);

export function newFolder(name, parent = '') {
  return [[newId(), { type: 'folder', name: cleanName(name), parent, created: Date.now(), trashed: 0 }]];
}

export function newBook({ kind = 'notebook', name, parent = '', cover = 'moss', paper = 'lined', color = 'white', size = SIZES.A5 }) {
  const now = Date.now();
  const id = newId();
  return [[id, { type: 'notebook', kind, name: cleanName(name), parent, cover, paper, color, size, created: now, edited: now, opened: 0, fav: false, trashed: 0 }]];
}

export function move(els, id, parent) {
  if (parent && !moveTargets(els, id).some(f => f.id === parent)) throw new Error('cannot move a folder into itself');
  return [[id, { parent }]];
}

// The library entry of a duplicated notebook (its content is copied on the server under `copyId`).
export function duplicate(els, id, copyId, name) {
  const now = Date.now();
  return [[copyId, { ...els[id], name: cleanName(name), created: now, edited: now, opened: 0, fav: false, trashed: 0 }]];
}
export const trash = id => [[id, { trashed: Date.now() }]];

// Back where it was; if that folder is gone or still in the trash, to the top level.
export function restore(els, id) {
  const p = parentOf(els, id);
  return [[id, { trashed: 0, ...(p && inTrash(els, p) ? { parent: '' } : {}) }]];
}

export const purge = (els, id) => [id, ...(isFolder(els[id]) ? descendants(els, id) : [])].map(x => [x, { del: true }]);

export const emptyTrash = els => trashTop(els).flatMap(e => purge(els, e.id));
