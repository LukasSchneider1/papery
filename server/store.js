// Documents on disk: an append-only op log plus a snapshot of the merged state.
// users/<name>/docs/<docId>/log.jsonl      one op per line, each with its server sequence number `s`
// users/<name>/docs/<docId>/snapshot.json  the merged state, rewritten when the log gets long: a line
//                                          { seq, clients }, then a line [id, field, value, clock] per field
//                                          (older versions wrote one { state } object; still read)
// A notebook can be 128 MB. Nothing here handles one in a single step: writing, reading and sending it go
// in pieces of about a megabyte with other requests in between, so one account can't stall the others.
import fs from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import crypto from 'node:crypto';
import { emptyState, applyOp, checkOp, ID, FIELDS_MAX, FIELD_MAX } from '../web/shared/doc.js';

const COMPACT_AT = 2000; // log lines before the state is folded into a new snapshot
const IDLE_MS = 10 * 60 * 1000; // docs untouched this long are dropped from memory
export const LIBRARY = 'library'; // the document listing a user's folders and notebooks
export const ELEMENTS = 'elements'; // the account's reusable snippets (editor: Elements)

// Assets are named by the sha256 of their bytes plus the extension of their type.
export const ASSET_NAME = /^[0-9a-f]{64}\.(pdf|png|jpg|webp|gif)$/;
export const ASSET_TYPES = {
  'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif',
};

const MAGIC = {
  pdf: b => b.subarray(0, 5).toString('latin1') === '%PDF-',
  png: b => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  jpg: b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  gif: b => /^GIF8[79]a$/.test(b.subarray(0, 6).toString('latin1')),
  webp: b => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
};

// Write to a temp file and rename, so a crash never leaves a half-written file behind.
export async function writeAtomic(file, data, mode = 0o644) {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  await fs.writeFile(tmp, data, { mode });
  await fs.rename(tmp, file);
}

// Temp files a crash left behind (mid-compaction, mid-upload, mid-write). Nothing counts them (see usage), so
// they would fill the disk past every quota. Only on start, before anything writes: then none is in use.
// Only files named the way Papery names them (<name>.<random hex>.tmp): the PDF folder holds names people
// chose, and a folder there called "x.tmp" must neither be removed nor keep the server from starting.
export async function removeLeftovers(dir) {
  let entries;
  try { entries = await fs.readdir(dir, { recursive: true, withFileTypes: true }); } catch { return 0; }
  const tmp = entries.filter(e => e.isFile() && /\.[0-9a-f]{8,12}\.tmp$/.test(e.name));
  for (const e of tmp) await fs.rm(path.join(e.parentPath, e.name), { force: true });
  return tmp.length;
}

const PIECE = 1 << 20;
const breather = () => new Promise(r => setImmediate(r));

// Joins small pieces into ones of about PIECE, with a breather between them.
async function* batched(pieces) {
  let out = '';
  for await (const p of pieces) {
    out += p;
    if (out.length >= PIECE) { yield out; out = ''; await breather(); }
  }
  if (out) yield out;
}

// Lines of a snapshot (see the top). Only written under the document's lock: nothing changes meanwhile.
function* snapshotLines(state) {
  yield JSON.stringify({ seq: state.seq, clients: state.clients }) + '\n';
  for (const [id, el] of Object.entries(state.els)) {
    for (const k of Object.keys(el.t)) yield JSON.stringify([id, k, el.f[k], el.t[k]]) + '\n';
  }
}

// A pull's { seq, more, state } from a snapshot file's lines after its header (see the top). Fields come
// one line at a time and are passed on as they come; only an element's clocks wait for its last field.
async function* snapshotState(lines, clients, seq, more) {
  yield `{"seq":${seq},"more":${more},"state":{"seq":${seq},"clients":${JSON.stringify(clients)},"els":{`;
  let el = null, clocks = {};
  const close = () => `},"t":${JSON.stringify(clocks)}}`;
  for await (const line of lines) {
    if (!line) continue;
    const [id, k, v, t] = JSON.parse(line);
    if (id !== el) {
      if (el !== null) yield close() + ',';
      yield `${JSON.stringify(id)}:{"f":{`;
      el = id;
      clocks = {};
    } else yield ',';
    yield `${JSON.stringify(k)}:${JSON.stringify(v)}`;
    clocks[k] = t;
  }
  if (el !== null) yield close();
  yield '}}}';
}

// Lines of a file as they're read, with a breather every megabyte; [] when it doesn't exist. `file` is a
// path, or an open handle read up to `end` bytes (it's closed afterwards).
async function* linesOf(file, end) {
  let input;
  try {
    const handle = typeof file === 'string' ? await fs.open(file) : file;
    if (end === 0) { await handle.close(); return; }
    input = handle.createReadStream({ encoding: 'utf8', ...(end ? { start: 0, end: end - 1 } : {}) });
  } catch (e) { if (e.code === 'ENOENT') return; throw e; }
  try {
    let since = 0;
    for await (const line of readline.createInterface({ input, crlfDelay: Infinity })) {
      yield line;
      if ((since += line.length) >= PIECE) { since = 0; await breather(); }
    }
  } finally { input.destroy(); } // also when the reader stops early
}

// The state in a snapshot file and the file's size, or null without one.
async function readSnapshot(file) {
  let state = null, bytes = 0;
  for await (const line of linesOf(file)) {
    bytes += Buffer.byteLength(line) + 1;
    if (!line) continue;
    if (state) {
      const [id, k, f, t] = JSON.parse(line);
      const el = Object.hasOwn(state.els, id) ? state.els[id] : (state.els[id] = { f: {}, t: {} });
      el.f[k] = f;
      el.t[k] = t;
      continue;
    }
    if (line.startsWith('{"state":')) return { state: JSON.parse(line).state, bytes, old: true }; // written by an older version (one line)
    const { seq, clients } = JSON.parse(line);
    state = { seq, clients, els: {} };
  }
  return state && { state, bytes };
}

// How much of a log is whole lines: up to and including its last newline byte (`size` when it ends with one).
// A crash mid-append, or an append under way, leaves a part after that. Read as bytes: decoded text can't
// tell how long a cut-off character was.
async function wholeLines(handle, size) {
  const buf = Buffer.alloc(64 << 10);
  for (let end = size; end > 0;) {
    const start = Math.max(0, end - buf.length);
    const { bytesRead } = await handle.read(buf, 0, end - start, start);
    const i = buf.subarray(0, bytesRead).lastIndexOf(0x0a);
    if (i >= 0) return start + i + 1;
    end = start;
  }
  return 0;
}

// A document's state from its files: the snapshot, then the log's lines after it. Only reads: `torn` is the
// length to cut the log to when its last line is incomplete (a crash mid-append), `logSize` its length, `old` the snapshot's own
// state when it's in the older one-object format. (Also used by the PDF worker, which only reads.)
export async function readFiles(dir) {
  let state = emptyState(), snapSeq = 0, bytes = 0, old = null;
  const snap = await readSnapshot(path.join(dir, 'snapshot.json'));
  if (snap) {
    ({ state, bytes } = snap);
    snapSeq = state.seq;
    if (snap.old) old = structuredClone(state); // (the log is applied onto `state` below)
  }
  const logFile = path.join(dir, 'log.jsonl');
  let handle = null, size = 0, whole = 0, lines = 0;
  try { handle = await fs.open(logFile); size = (await handle.stat()).size; whole = await wholeLines(handle, size); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  for await (const line of handle ? linesOf(handle, whole) : []) {
    if (!line) continue;
    let entry;
    try { entry = JSON.parse(line); } catch { console.error(`${dir}: skipped an unreadable log line`); continue; }
    // Lines already folded into the snapshot can remain if we crashed between writing the snapshot and the new log.
    if (entry.s <= snapSeq) continue;
    const { s, ...op } = entry;
    applyOp(state, op);
    state.seq = s;
    lines++;
  }
  const torn = whole < size ? whole : null;
  bytes += whole;
  return { state, snapSeq, bytes, lines, torn, old, logSize: whole };
}

const notebookFull = () => Object.assign(new Error('this notebook is full: start a new one'), { status: 507 });
const full = () => Object.assign(new Error('this account’s storage is full'), { status: 507 });
// Changes that only delete or trash something that exists: allowed with a full account (or notebook), so
// its owner can make room. Small by construction, and compaction folds repeats away.
const freesRoom = (state, op) => Object.hasOwn(state.els, op.el) && Object.entries(op.set).every(([k, v]) =>
  (k === 'del' && typeof v === 'boolean') || (k === 'trashed' && (v === null || Number.isSafeInteger(v))));
// One document's changes are held in memory while it's in use (about 3× their size on disk). So a document
// has a size limit (several hundred pages of dense handwriting), and documents in use together have one too
// (this keeps the server well under 2 GB):
// past it, the ones used longest ago are dropped from memory.
export const DOC_LIMIT = 128 << 20, MEMORY_LIMIT = 128 << 20;
export const MAX_OPS = 1000; // per push; the app sends 500
const ORPHAN_DAYS = 7;

export class Store {
  // `quota`: bytes one account may store (notebooks and their files), 0 for no limit. (The other two are for tests.)
  constructor(dataDir, { quota = 0, docLimit = DOC_LIMIT, memoryLimit = MEMORY_LIMIT } = {}) {
    this.dir = path.join(dataDir, 'users');
    Object.assign(this, { quota, docLimit, memoryLimit });
    this.used = new Map(); // user -> bytes on disk under docs/ (worked out on first need, see usage)
    this.arriving = new Map(); // user -> bytes of uploads under way
    this.recounts = 0;
    this.docs = new Map(); // key -> { state, snapSeq, lines (in the log), bytes (on disk), used, lock }
    this.loading = new Map(); // key -> promise, so two requests never read the same doc from disk at once
    this.fileLocks = new Map(); // key -> promise chain, see withFiles
    this.loadingBytes = 0; // on-disk size of documents being read into memory right now
    this.roomWaiters = [];
    this.sweeper = setInterval(() => this.sweep(), 60_000).unref();
  }

  docDir(user, docId) {
    if (!ID.test(docId)) throw Object.assign(new Error('bad document id'), { status: 400 });
    return path.join(this.dir, user, 'docs', docId);
  }

  async load(user, docId) {
    const key = `${user}/${docId}`;
    let doc = this.docs.get(key);
    if (!doc) {
      if (!this.loading.has(key)) {
        this.loading.set(key, this.room(user, docId).then(release => this.read(user, docId).finally(release))
          .then(d => { this.docs.set(key, d); this.trim(key); return d; }).finally(() => this.loading.delete(key)));
      }
      doc = await this.loading.get(key);
    }
    doc.used = Date.now();
    return doc;
  }

  async read(user, docId) {
    const dir = this.docDir(user, docId), snapFile = path.join(dir, 'snapshot.json');
    const { state, snapSeq, bytes, lines, torn, old, logSize } = await readFiles(dir);
    await this.withFiles(`${user}/${docId}`, async () => { // not while a pull opens them
      // A crash mid-append leaves a line without its newline. Cut it off, or the next append would glue onto it.
      if (torn !== null) await fs.truncate(path.join(dir, 'log.jsonl'), torn);
      // Pulls send the snapshot field by field from the file: one from an older version is rewritten so.
      if (old) await writeAtomic(snapFile, batched(snapshotLines(old)));
    });
    return { state, snapSeq, lines, bytes, logSize, lock: Promise.resolve() };
  }

  // Waits until reading this document into memory fits: documents being read at once may add up to
  // MEMORY_LIMIT (on disk; one always may), with the cache trimmed first. Resolves to a release function.
  async room(user, docId) {
    const dir = this.docDir(user, docId), size = f => fs.stat(path.join(dir, f)).then(st => st.size, () => 0);
    const bytes = (await size('snapshot.json')) + (await size('log.jsonl'));
    this.trim(null, bytes);
    while (this.loadingBytes && this.loadingBytes + bytes > this.memoryLimit) await new Promise(r => this.roomWaiters.push(r));
    this.loadingBytes += bytes;
    return () => {
      this.loadingBytes -= bytes;
      for (const wake of this.roomWaiters.splice(0)) wake();
    };
  }

  // Drops documents used longest ago from memory while those held (and `coming`) add up to more than
  // MEMORY_LIMIT (never `keep`, nor one being written).
  trim(keep, coming = 0) {
    let total = coming;
    for (const d of this.docs.values()) total += d.bytes;
    const idle = [...this.docs].filter(([k, d]) => k !== keep && !d.busy).sort((a, b) => a[1].used - b[1].used);
    for (const [k, d] of idle) {
      if (total <= this.memoryLimit) break;
      this.docs.delete(k);
      total -= d.bytes;
    }
  }

  // What a device needs to catch up from `since`, as JSON text in pieces: { ops, seq }. One that's behind the
  // last snapshot gets the snapshot's state instead: { seq, more, state } (`more`: newer ops may follow, its
  // next pull gets them). Read from the files only, never loaded into memory: pulls of big notebooks must
  // not add up there, and a reader that doesn't read holds nothing but two open files. Both are opened while
  // no compaction swaps them (a new snapshot or log is a new file, so an open one stays as it was), and only
  // lines that were complete then are sent (a write may be under way at the end of the log).
  async pullPieces(user, docId, since = 0, converted = false) {
    const dir = this.docDir(user, docId);
    const open = async f => { try { const h = await fs.open(path.join(dir, f)); return { h, size: (await h.stat()).size }; } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
    const { snap, log } = await this.withFiles(`${user}/${docId}`, async () => ({ snap: await open('snapshot.json'), log: await open('log.jsonl') }));
    // For a reader gone before reading began (the files close themselves once read to the end).
    const close = () => { snap?.h.close().catch(() => {}); log?.h.close().catch(() => {}); };
    const snapLines = snap && linesOf(snap.h, snap.size);
    const head = snapLines ? (await snapLines.next()).value : undefined;
    if (head?.startsWith('{"state":') && !converted) { // an older version's snapshot: loading rewrites it
      await snapLines.return();
      close();
      await this.load(user, docId);
      return this.pullPieces(user, docId, since, true);
    }
    const { seq: snapSeq = 0, clients = {} } = head ? JSON.parse(head) : {};
    if (since < snapSeq) {
      log?.h.close().catch(() => {});
      return { pieces: batched(snapshotState(snapLines, clients, snapSeq, !!log?.size)), close };
    }
    await snapLines?.return();
    const whole = log ? await wholeLines(log.h, log.size) : 0;
    const pieces = batched((async function* () {
      yield '{"ops":[';
      let first = true, seq = snapSeq;
      for await (const text of log ? linesOf(log.h, whole) : []) {
        const s = Number(/^\{"s":(\d+),/.exec(text)?.[1]);
        if (!(s > snapSeq)) continue; // folded into the snapshot already (left by a crash)
        seq = Math.max(seq, s);
        if (s <= since) continue;
        yield (first ? '' : ',') + text;
        first = false;
      }
      yield `],"seq":${seq}}`;
    })());
    return { pieces, close };
  }

  // Runs `fn` while no other `withFiles` for the same document runs: opening a document's files for a pull,
  // and swapping in new ones after a compaction.
  withFiles(key, fn) {
    const run = (this.fileLocks.get(key) || Promise.resolve()).then(fn);
    const tail = run.catch(() => {});
    this.fileLocks.set(key, tail);
    tail.then(() => { if (this.fileLocks.get(key) === tail) this.fileLocks.delete(key); });
    return run;
  }

  async pull(user, docId, since = 0) {
    let text = '';
    for await (const piece of (await this.pullPieces(user, docId, since)).pieces) text += piece;
    return JSON.parse(text);
  }

  // Validates and stores ops in order. Retries of ops already stored are skipped.
  // `size`: the ops' size as JSON, when known (the request body's).
  async push(user, docId, ops, size = null) {
    if (!Array.isArray(ops)) throw Object.assign(new Error('ops must be a list'), { status: 400 });
    if (ops.length > MAX_OPS) throw Object.assign(new Error(`at most ${MAX_OPS} changes at once`), { status: 413 });
    for (const op of ops) {
      const err = checkOp(op, size === null || size > FIELD_MAX);
      if (err) throw Object.assign(new Error(err), { status: 400 });
    }
    const doc = await this.load(user, docId);
    doc.busy = (doc.busy || 0) + 1; // keeps sweep() from dropping a doc mid-write
    // One writer per document at a time, so sequence numbers and log lines stay in order.
    const run = doc.lock.then(async () => {
      // Room for the whole batch, counted as under way first: pushes to other notebooks at the same time
      // see it, so together they can't overshoot the quota either.
      if (ops.every(op => freesRoom(doc.state, op))) size = 0;
      else size ??= Buffer.byteLength(JSON.stringify(ops));
      if (doc.bytes + size > this.docLimit) throw notebookFull();
      if (this.quota && size) {
        this.arrive(user, size);
        const over = (await this.usage(user)) > this.quota;
        this.arrive(user, -size);
        if (over) throw full();
      }
      // Fields per element are limited too (each is at most FIELD_MAX). Checked before anything is applied:
      // the batch is refused whole, and the app then sends it op by op and drops only the one at fault.
      const adding = new Map(); // element -> fields this batch adds
      for (const op of ops) {
        const known = Object.hasOwn(doc.state.els, op.el) ? doc.state.els[op.el].t : {};
        const added = adding.get(op.el) || new Set();
        for (const k of Object.keys(op.set)) if (!Object.hasOwn(known, k)) added.add(k);
        adding.set(op.el, added);
        if (Object.keys(known).length + added.size > FIELDS_MAX) throw Object.assign(new Error(`an element has at most ${FIELDS_MAX} fields`), { status: 400 });
      }
      const fresh = [];
      for (const op of ops) {
        const { c, n, t, el, set } = op; // keep only known keys on disk
        const clean = { c, n, t, el, set };
        if (!applyOp(doc.state, clean)) continue;
        doc.state.seq++;
        fresh.push({ s: doc.state.seq, ...clean });
      }
      if (fresh.length) {
        const dir = this.docDir(user, docId);
        const texts = fresh.map(e => JSON.stringify(e));
        try {
          await fs.mkdir(dir, { recursive: true });
          const lines = texts.join('\n') + '\n';
          await fs.appendFile(path.join(dir, 'log.jsonl'), lines);
          const n = Buffer.byteLength(lines);
          this.grew(user, onDisk(doc.logSize + n) - onDisk(doc.logSize)); // counted as the walk does: whole blocks
          doc.logSize += n;
          doc.bytes += n;
        } catch (e) {
          // Disk full, permissions…: memory already has the ops, disk doesn't. Go back to what's on disk,
          // so the client's retry is stored instead of being skipped as a duplicate.
          const { state, lines, snapSeq, bytes, logSize } = await this.read(user, docId);
          Object.assign(doc, { state, lines, snapSeq, bytes, logSize });
          throw e;
        }
        doc.lines += fresh.length;
        if (doc.lines >= COMPACT_AT) { await this.compact(dir, doc, `${user}/${docId}`); this.recount(user); }
        if (docId === LIBRARY) await this.purgeBooks(user, doc.state, fresh).catch(e => console.error(`${dir}: cleanup failed`, e));
        // A replaced cover, a notebook deleted for good or a deleted element can leave a picture nothing uses
        // any more. (The same picture may be another notebook's cover too, set offline and not sent yet:
        // the day's grace in sweepAssets keeps it for that.)
        if ((docId === LIBRARY && fresh.some(o => 'cover' in o.set || o.set.del === true)) || (docId === ELEMENTS && fresh.some(o => o.set.del === true))) {
          await this.sweepAssets(user, docId, doc.state).catch(e => console.error(`${dir}: cleanup failed`, e));
        }
      }
      return { seq: doc.state.seq, stored: fresh.length };
    });
    // Documents written to can't be dropped while busy, so several accounts writing at once may hold more than
    // MEMORY_LIMIT. Once done, the cache shrinks back (keeping this one, the most likely to be written to next).
    doc.lock = run.catch(() => {}).finally(() => { doc.busy--; doc.used = Date.now(); this.trim(`${user}/${docId}`); });
    return run;
  }

  // Folds the log into a new snapshot. Both are new files, swapped in together (see pullPieces).
  async compact(dir, doc, key = null) {
    let bytes = 0;
    const counted = (async function* (pieces) { for await (const p of pieces) { bytes += Buffer.byteLength(p); yield p; } })(batched(snapshotLines(doc.state)));
    const tmp = f => path.join(dir, `${f}.${crypto.randomBytes(4).toString('hex')}.tmp`), snap = tmp('snapshot.json'), log = tmp('log.jsonl');
    try {
      await fs.writeFile(snap, counted);
      await fs.writeFile(log, '');
      await this.withFiles(key || dir, async () => {
        await fs.rename(snap, path.join(dir, 'snapshot.json'));
        await fs.rename(log, path.join(dir, 'log.jsonl'));
      });
    } finally { await fs.rm(snap, { force: true }); await fs.rm(log, { force: true }); }
    doc.bytes = bytes;
    doc.snapSeq = doc.state.seq;
    doc.lines = 0;
    doc.logSize = 0;
  }

  // "Delete forever" in the library sets del on a notebook. Its own document goes from disk then, so deleted
  // notes don't linger on the server (or in mirrors of the data folder); its cover goes with sweepAssets.
  async purgeBooks(user, state, fresh) {
    for (const { el, set } of fresh) {
      const book = Object.hasOwn(state.els, el) ? state.els[el].f : null;
      if (set.del !== true || book?.type !== 'notebook') continue;
      const key = `${user}/${el}`;
      const open = this.docs.get(key) || (await this.loading.get(key));
      if (open) await open.lock; // let a running write finish before its folder goes
      this.docs.delete(key);
      await fs.rm(this.docDir(user, el), { recursive: true, force: true });
      this.recount(user);
    }
  }

  // Removes the pictures of the library (covers) or of the elements document that nothing uses any more.
  // Only files older than a day: a device uploads a file before the change that uses it, and one that was
  // offline for a while may send that change much later.
  async sweepAssets(user, docId, state) {
    const used = new Set();
    for (const { f } of Object.values(state.els)) {
      if (f.del) continue;
      if (typeof f.cover === 'string' && f.cover.startsWith('img:')) used.add(f.cover.slice(4));
      for (const it of Array.isArray(f.items) ? f.items : []) if (typeof it?.src === 'string') used.add(it.src);
    }
    const dir = path.join(this.docDir(user, docId), 'assets'), old = Date.now() - 864e5;
    let names;
    try { names = await fs.readdir(dir); } catch { return; }
    for (const name of names) {
      if (used.has(name)) continue;
      const st = await fs.stat(path.join(dir, name)).catch(() => null);
      if (st?.isFile() && st.mtimeMs < old) { await fs.rm(path.join(dir, name), { force: true }); this.recount(user); }
    }
  }

  // A big push that can't fit anyway is refused before its body is even read (`bytes` from Content-Length).
  // Small ones always get through: deleting things to make room must work when full.
  // Returns the error to answer with, or null.
  async tooFull(user, docId, bytes) {
    if (!(bytes > 64 << 10)) return null;
    if (this.quota && (await this.usage(user)) + bytes > this.quota) return full();
    const doc = this.docs.get(`${user}/${docId}`);
    return doc && doc.bytes + bytes > this.docLimit ? notebookFull() : null;
  }

  arrive(user, n) { this.arriving.set(user, (this.arriving.get(user) || 0) + n); }

  // Bytes the account stores under docs/, uploads under way included.
  async usage(user) {
    while (!this.used.has(user)) {
      const gen = this.recounts;
      let sum = 0;
      // Uploads under way (.tmp) are in `arriving` already.
      for (const f of await walk(path.join(this.dir, user, 'docs'), true)) sum += f.size;
      // Something changed on disk during the walk: its sum may miss that, so walk again.
      if (gen === this.recounts && !this.used.has(user)) this.used.set(user, sum);
    }
    return this.used.get(user) + (this.arriving.get(user) || 0);
  }

  grew(user, n) {
    if (this.used.has(user)) this.used.set(user, this.used.get(user) + n);
    else this.recounts++; // a walk under way may have missed it
  }

  // The disk changed in a way that's easier to count again than to work out.
  recount(user) {
    this.used.delete(user);
    this.recounts++;
  }

  // Document folders the library knows nothing about: files uploaded (or changes sent) for a notebook whose
  // library entry never came, or made up by hand. Gone when nothing in them changed for a week: a device
  // sends its files and changes before the library change, but never days before.
  async sweepOrphans(user) {
    const lib = await this.load(user, LIBRARY), old = Date.now() - ORPHAN_DAYS * 864e5;
    const known = id => id === LIBRARY || id === ELEMENTS || Object.hasOwn(lib.state.els, id);
    for (const id of await this.listDocs(user)) {
      const key = `${user}/${id}`;
      if (known(id) || this.loading.has(key)) continue;
      const files = await walk(this.docDir(user, id));
      if (files.every(f => f.mtimeMs < old) && !known(id)) {
        // Only read lately (nothing written for a week): it goes from memory too. A write still running finishes first.
        const open = this.docs.get(key);
        if (open) { await open.lock; this.docs.delete(key); }
        await fs.rm(this.docDir(user, id), { recursive: true, force: true });
        this.recount(user);
      }
    }
  }

  // True when the library says this notebook was deleted for good: its changes must not bring it back.
  async purged(user, docId) {
    if (docId === LIBRARY) return false;
    const lib = await this.load(user, LIBRARY);
    return Object.hasOwn(lib.state.els, docId) && lib.state.els[docId].f.del === true;
  }

  // Duplicating a notebook copies its folder (log, snapshot, assets) under a new id. A notebook that was
  // never opened has no folder yet (`unopened`: the library knows it): its copy is just as empty, nothing to do.
  async copy(user, from, to, unopened = false) {
    const src = this.docDir(user, from), dst = this.docDir(user, to), toKey = `${user}/${to}`;
    if (!(await fs.stat(src).then(() => true, () => false))) {
      if (!unopened) throw Object.assign(new Error('not found'), { status: 404 });
      if (this.docs.get(toKey)?.state.seq || (await fs.stat(dst).then(() => true, () => false))) throw Object.assign(new Error('target exists'), { status: 409 });
      return;
    }
    await this.loading.get(toKey); // a pull of the target may be reading it right now
    const doc = await this.load(user, from);
    doc.busy = (doc.busy || 0) + 1;
    const run = doc.lock.then(async () => {
      const target = this.docs.get(toKey);
      if (target?.state.seq || (await fs.stat(dst).then(() => true, () => false))) throw Object.assign(new Error('target exists'), { status: 409 });
      await fs.mkdir(path.dirname(dst), { recursive: true });
      // Not an upload still arriving (its temp file): it may vanish mid-copy, and it's no asset yet.
      if (this.quota && (await this.usage(user)) + (await walk(src)).reduce((n, f) => n + f.size, 0) > this.quota) throw full();
      await fs.cp(src, dst, { recursive: true, errorOnExist: true, force: false, filter: f => !f.endsWith('.tmp') });
      this.docs.delete(toKey); // a pull may have cached it empty
      this.recount(user);
    });
    doc.lock = run.catch(() => {}).finally(() => { doc.busy--; this.trim(); });
    return run;
  }

  async listDocs(user) {
    try {
      return (await fs.readdir(path.join(this.dir, user, 'docs'), { withFileTypes: true })).filter(d => d.isDirectory()).map(d => d.name);
    } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  }

  // Assets are content-addressed: the name is the sha256 of the bytes, so the same PDF is stored once per doc.
  assetPath(user, docId, name) {
    if (!ASSET_NAME.test(name)) throw Object.assign(new Error('bad asset name'), { status: 400 });
    return path.join(this.assetDir(user, docId), name);
  }
  assetDir(user, docId) { return path.join(this.docDir(user, docId), 'assets'); }

  // The server names the file by its hash (browsers on plain-HTTP LAN addresses have no crypto.subtle).
  // `bytes` is a Buffer or a stream (an upload): streams go to a temp file while they're hashed, so a
  // 100 MB upload never sits in memory, and many at once can't use it up.
  async putAsset(user, docId, type, bytes, limit = Infinity) {
    const ext = ASSET_TYPES[type];
    if (!ext) throw Object.assign(new Error('unsupported file type'), { status: 415 });
    const dir = this.assetDir(user, docId);
    await fs.mkdir(dir, { recursive: true });
    const tmp = path.join(dir, `upload.${crypto.randomBytes(6).toString('hex')}.tmp`), hash = crypto.createHash('sha256');
    const out = await fs.open(tmp, 'wx', 0o644);
    let size = 0;
    // Bytes under way count as used, so many uploads at once can't overshoot the quota together.
    const arrive = n => this.arrive(user, n);
    try {
      for await (const chunk of Buffer.isBuffer(bytes) ? [bytes] : bytes) {
        if (size + chunk.length > limit) throw Object.assign(new Error(`too large (limit ${Math.round(limit / 1048576)} MB)`), { status: 413 });
        if (this.quota && (await this.usage(user)) + chunk.length > this.quota) throw full();
        size += chunk.length;
        arrive(chunk.length);
        hash.update(chunk);
        await out.write(chunk);
      }
      await out.close();
      // The type the browser named must be what the bytes are.
      const head = Buffer.alloc(12);
      const fh = await fs.open(tmp);
      let got;
      try { ({ bytesRead: got } = await fh.read(head, 0, 12, 0)); } finally { await fh.close(); }
      if (got < 12 || !MAGIC[ext](head)) throw Object.assign(new Error(`not a ${ext.toUpperCase()} file`), { status: 415 });
      const name = `${hash.digest('hex')}.${ext}`, file = this.assetPath(user, docId, name);
      const known = await fs.stat(file).then(() => true, () => false); // the same file again: no more space used
      await fs.rename(tmp, file);
      if (!known) this.grew(user, onDisk(size));
      return name;
    } catch (e) {
      await out.close().catch(() => {});
      await fs.rm(tmp, { force: true });
      throw e;
    } finally { arrive(-size); }
  }

  async removeUser(user) {
    this.forget(user);
    this.recount(user);
    await fs.rm(path.join(this.dir, user), { recursive: true, force: true });
  }

  // Drops a user's documents from memory (the CLI deleted the account in another process).
  forget(user) { for (const key of this.docs.keys()) if (key.startsWith(`${user}/`)) this.docs.delete(key); }

  // Runs sweepOrphans for every account (on start and daily, from main.js).
  async sweepAllOrphans() {
    let users = [];
    try { users = await fs.readdir(this.dir); } catch { return; }
    for (const u of users) await this.sweepOrphans(u).catch(e => console.error(`Papery: cleanup for ${u} failed:`, e.message));
  }

  sweep() {
    const old = Date.now() - IDLE_MS;
    for (const [key, doc] of this.docs) if (doc.used < old && !doc.busy) this.docs.delete(key);
  }

  close() { clearInterval(this.sweeper); }
}

// Every file under `dir` with its stat (none when it doesn't exist), without .tmp files if `noTmp`.
// Two at a time: Node has four threads for file work, and a walk over many thousand files must leave the
// others to everyone else's reads and writes. `size` is what the file takes on disk (whole blocks).
async function walk(dir, noTmp = false) {
  let names;
  try { names = await fs.readdir(dir, { recursive: true }); } catch { return []; }
  if (noTmp) names = names.filter(n => !n.endsWith('.tmp'));
  const out = [];
  let next = 0;
  const worker = async () => {
    while (next < names.length) {
      const st = await fs.stat(path.join(dir, names[next++])).catch(() => null);
      if (st?.isFile()) out.push({ size: onDisk(st.size, st.blocks), mtimeMs: st.mtimeMs });
    }
  };
  await Promise.all([worker(), worker()]);
  return out;
}
// Bytes a file takes on disk: whole 4 KB blocks (thousands of tiny files would otherwise count as nothing).
const onDisk = (size, blocks = 0) => Math.max(Math.ceil(size / 4096) * 4096, blocks * 512);
