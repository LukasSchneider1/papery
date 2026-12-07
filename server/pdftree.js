// Keeps users/<name>/PDF/ as a readable copy of the library: one PDF per notebook, in folders named like
// the library's. It's what rclone or Nextcloud should mirror. A notebook's PDF is rebuilt `delay` ms after
// its last change; renames, moves, trash and deletes are applied to the files within seconds.
// users/<name>/pdf-index.json remembers which file belongs to which notebook (outside PDF/, so it isn't mirrored).
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { elements } from '../web/shared/doc.js';
import { pathTo, inTrash } from '../web/assets/libmodel.js';
import { LIBRARY, writeAtomic } from './store.js';
import { buildPdfIsolated } from './pdfjob.js';

const LAYOUT_DELAY = 2000;

// A library name as a file or folder name that works on Linux, Windows and macOS, and in every cloud.
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;
export function fileName(name) {
  let s = String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '-').replace(/\s+/g, ' ').trim().replace(/^[.\s]+|[.\s]+$/g, '');
  s = [...s].slice(0, 100).join('');
  if (!s) s = 'Untitled';
  return RESERVED.test(s) ? `${s}_` : s;
}

// Where each live notebook's PDF goes: { notebookId: 'Folder/Sub/Name.pdf' }. Same names in one folder get " (2)".
export function layout(els) {
  const out = {}, taken = new Set();
  const books = Object.entries(els).filter(([id, e]) => e.type === 'notebook' && !inTrash(els, id))
    .sort((a, b) => (a[1].created || 0) - (b[1].created || 0) || (a[0] < b[0] ? -1 : 1)); // the older one keeps the plain name
  for (const [id, e] of books) {
    // parentOf inside pathTo skips folders deleted elsewhere. A folder called "Notes.pdf" would clash with
    // a notebook called "Notes" next to it, so folder names never end in .pdf.
    const dir = pathTo(els, id).map(fid => fileName(els[fid]?.name).replace(/\.pdf$/i, '$&_'));
    const base = fileName(e.name);
    for (let n = 1; ; n++) {
      const rel = [...dir, `${base}${n > 1 ? ` (${n})` : ''}.pdf`].join('/');
      if (taken.has(rel.toLowerCase())) continue; // Windows and macOS don't tell case apart
      taken.add(rel.toLowerCase());
      out[id] = rel;
      break;
    }
  }
  return out;
}

export class PdfTree {
  constructor(store, dataDir, delay) {
    Object.assign(this, { store, dir: path.join(dataDir, 'users'), delay });
    this.timers = new Map(); // key -> timeout
    this.running = new Map(); // user -> promise chain, so one user's files are changed one step at a time
  }

  // Called after every stored change.
  changed(user, docId) {
    if (docId === LIBRARY) this.later(`${user}|layout`, LAYOUT_DELAY, () => this.relayout(user));
    else this.later(`${user}|${docId}`, this.delay, () => this.build(user, docId));
  }

  later(key, ms, fn) {
    clearTimeout(this.timers.get(key));
    const timer = setTimeout(() => { this.timers.delete(key); this.queue(key.split('|')[0], fn); }, ms);
    timer.unref(); // pending PDFs never keep the process alive; start() catches up after a restart
    this.timers.set(key, timer);
  }

  queue(user, fn) {
    // An account deleted meanwhile (the CLI runs as another process) gets nothing written for it.
    const run = () => fs.access(path.join(this.dir, user, 'docs')).then(fn, () => {});
    const next = (this.running.get(user) || Promise.resolve()).then(run).catch(e => console.error(`Papery: PDF for ${user} failed:`, e.message));
    this.running.set(user, next);
    return next;
  }

  async index(user) {
    try { return JSON.parse(await fs.readFile(path.join(this.dir, user, 'pdf-index.json'), 'utf8')); } catch { return {}; }
  }
  saveIndex(user, idx) { return writeAtomic(path.join(this.dir, user, 'pdf-index.json'), JSON.stringify(idx)); }

  // { notebookId: version } of notebooks whose PDF couldn't be built (see build). Kept on disk: a restart
  // would otherwise try every one of them again.
  async failed(user) {
    try { return JSON.parse(await fs.readFile(path.join(this.dir, user, 'pdf-failed.json'), 'utf8')); } catch { return {}; }
  }
  async setFailed(user, id, version) {
    const f = await this.failed(user);
    if ((f[id] ?? null) === version) return;
    if (version === null) delete f[id]; else f[id] = version;
    await writeAtomic(path.join(this.dir, user, 'pdf-failed.json'), JSON.stringify(f));
  }

  // Renames, moves and removals; notebooks without a PDF yet get one built.
  async relayout(user) {
    const lib = elements((await this.store.load(user, LIBRARY)).state);
    const want = layout(lib), have = await this.index(user), root = path.join(this.dir, user, 'PDF');
    // Out of the way first (rename through a temporary name), so swapping two names can't clobber a file.
    const moving = Object.keys(want).filter(id => have[id] && have[id] !== want[id]);
    for (const id of Object.keys(have)) {
      if (!want[id]) await fs.rm(path.join(root, have[id]), { force: true });
      else if (moving.includes(id)) await fs.rename(path.join(root, have[id]), path.join(root, `${have[id]}.${id}.moving`)).catch(() => {});
    }
    const lost = new Set(); // couldn't be moved: built again below
    for (const id of moving) {
      const to = path.join(root, want[id]);
      try {
        await fs.mkdir(path.dirname(to), { recursive: true });
        await fs.rename(path.join(root, `${have[id]}.${id}.moving`), to);
      } catch { lost.add(id); }
    }
    await this.saveIndex(user, Object.fromEntries(Object.keys(want).filter(id => have[id] && !lost.has(id)).map(id => [id, want[id]])));
    await pruneDirs(root);
    // One notebook that can't be built (a broken file in it) must not hold up the others.
    for (const id of Object.keys(want)) {
      if (!have[id] || lost.has(id)) await this.build(user, id, lib, want).catch(e => console.error(`Papery: PDF of ${user}/${id} failed:`, e.message));
    }
  }

  async build(user, id, lib, want) {
    lib ||= elements((await this.store.load(user, LIBRARY)).state);
    want ||= layout(lib);
    if (!want[id]) return; // trashed or deleted meanwhile
    if (await this.store.purged(user, id)) return; // deleted for good while this waited (don't bring it back empty)
    const doc = await this.store.load(user, id);
    // A notebook whose PDF couldn't be built (too big, say) isn't tried again until it changes: each try
    // can cost a gigabyte of memory, and library changes and restarts would otherwise repeat it.
    const version = `${doc.state.seq}|${JSON.stringify(lib[id])}`;
    if ((await this.failed(user))[id] === version) return;
    const root = path.join(this.dir, user, 'PDF'), file = path.join(root, want[id]);
    await fs.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${crypto.randomBytes(4).toString('hex')}.tmp`; // next to it, so the rename below is atomic
    try {
      await buildPdfIsolated({ user, docDir: this.store.docDir(user, id), book: lib[id], title: lib[id].name, assetDir: this.store.assetDir(user, id) }, tmp, { background: true });
    } catch (e) {
      if (e.status === 422) await this.setFailed(user, id, version);
      throw e;
    }
    await this.setFailed(user, id, null);
    const idx = await this.index(user);
    // The old file goes first: renamed only in case ("notes" → "Notes"), on a case-insensitive disk (a NAS
    // share) it's the same file as the new one, and removing it afterwards would remove the new PDF.
    if (idx[id] && idx[id] !== want[id]) await fs.rm(path.join(root, idx[id]), { force: true });
    await fs.rename(tmp, file);
    idx[id] = want[id];
    await this.saveIndex(user, idx);
  }

  // On start: catch up with changes made while the server was down (or before PDFs existed).
  // Also rebuilds PDFs older than their notebook: builds still waiting when the server stopped.
  async start() {
    let users = [];
    try { users = await fs.readdir(this.dir); } catch { return; }
    for (const u of users) this.queue(u, () => this.relayout(u).then(() => this.catchUp(u)));
  }

  async catchUp(user) {
    const idx = await this.index(user);
    const mtime = f => fs.stat(f).then(s => s.mtimeMs, () => 0);
    for (const [id, rel] of Object.entries(idx)) {
      const dir = this.store.docDir(user, id);
      const changed = Math.max(await mtime(path.join(dir, 'log.jsonl')), await mtime(path.join(dir, 'snapshot.json')));
      if (changed > (await mtime(path.join(this.dir, user, 'PDF', rel)))) await this.build(user, id).catch(e => console.error(`Papery: PDF of ${user}/${id} failed:`, e.message));
    }
  }

  close() { for (const t of this.timers.values()) clearTimeout(t); }
}

// Folders that became empty go too, and files a crash left behind: half-moved in relayout (that notebook's
// PDF couldn't be moved then, so relayout builds it again) or half-built (.tmp).
async function pruneDirs(dir) {
  let entries;
  try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) if (e.isFile() && /\.(moving|tmp)$/.test(e.name)) await fs.rm(path.join(dir, e.name), { force: true });
  for (const e of entries) if (e.isDirectory()) {
    const sub = path.join(dir, e.name);
    await pruneDirs(sub);
    await fs.rmdir(sub).catch(() => {}); // only works when empty
  }
}
