// Local-first sync. Every change is written to IndexedDB first (state + an outgoing queue), shown at once,
// then sent to the server in the background. The server is the shared truth; this device keeps working
// without it and catches up when it's back. Merge rules live in shared/doc.js.
import { emptyState, applyOp, mergeState, elements, makeClock, newId } from '../shared/doc.js';
import { api, upload } from './api.js';
import { sha256 } from './sha256.js';

const PUSH_DELAY = 500; // ms after the last change before ops go out
const POLL = 20_000; // pull interval while the page is visible and the live stream is down
const BATCH = 500;
// Too big, said by Papery itself (its JSON error): such an op can never be stored. A proxy's 413 (its own
// body limit, an HTML page) isn't that: the op is kept, and it goes through once the proxy allows it.
const tooBig = e => e.status === 413 && typeof e.data?.error === 'string';
// The full state goes to IndexedDB at most this often. Every change is in the queue store at once, so
// nothing is lost in between; this only keeps big notebooks from rewriting megabytes after each stroke.
const SAVE_DELAY = 3000;

const req = r => new Promise((ok, fail) => { r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });
const done = tx => new Promise((ok, fail) => { tx.oncomplete = ok; tx.onerror = tx.onabort = () => fail(tx.error || new Error('IndexedDB: the change was aborted')); });
// A waiting file's record as a Blob (older records hold the Blob itself).
const FOR_GOOD = new Set([400, 404, 410, 413, 415]); // what an upload can't recover from
const blobOf = r => (r ? r.blob || new Blob([r.bytes], { type: r.type }) : null);
const write = (db, stores, fn) => { const tx = db.transaction(stores, 'readwrite'); fn(tx); return done(tx); };

function openDB(user) {
  const r = indexedDB.open(`papery-${user}`, 2);
  r.onupgradeneeded = e => {
    const db = r.result;
    if (e.oldVersion < 1) {
      db.createObjectStore('docs'); // docId -> { state, seq }  (seq = last server sequence we have)
      db.createObjectStore('queue', { autoIncrement: true }).createIndex('doc', 'doc'); // { doc, op } in creation order
    }
    // "<doc>/<name>" -> { doc, name, type, bytes }: pictures and PDFs added here that the server doesn't have yet.
    // Bytes, not a Blob: WebKit refuses Blobs in IndexedDB in some modes (private browsing, test browsers).
    if (e.oldVersion < 2) db.createObjectStore('files').createIndex('doc', 'doc');
  };
  return req(r).then(db => {
    // Another tab logged out and deletes this database: let go of it, and go to the login. (A newer
    // version of the app opening it instead: reload into that version.)
    db.onversionchange = e => { db.close(); if (e.newVersion === null) location.replace('login.html'); else location.reload(); };
    return db;
  });
}

const FILE_TYPES = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }; // as the server's

// Who's logged in. Offline, we fall back to the last known user so their local copy still opens.
export async function whoAmI() {
  try {
    const me = await api('me');
    localStorage.setItem('papery-user', me.name);
    return me;
  } catch (e) {
    if (e.status === 401) { localStorage.removeItem('papery-user'); location.replace('login.html'); return new Promise(() => {}); }
    const name = localStorage.getItem('papery-user');
    if (!name) throw e;
    return { name, offline: true };
  }
}

export class Sync {
  static async start() {
    // The app's files for offline use (HTTPS and localhost only: browsers don't run service workers elsewhere).
    if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
    const me = await whoAmI();
    const sync = new Sync(me, await openDB(me.name));
    setTimeout(() => sync.drain(), 1500);
    addEventListener('online', () => sync.drain());
    return sync;
  }

  // Changes still waiting for documents not open on this page (e.g. a notebook left right after the last
  // stroke, or written in while offline): open those documents here, which sends them.
  async drain() {
    const waiting = new Set((await req(this.db.transaction('queue').objectStore('queue').getAll())).filter(v => !v.sent).map(v => v.doc));
    for (const f of await req(this.db.transaction('files').objectStore('files').getAll())) waiting.add(f.doc);
    for (const id of waiting) if (!this.docs.has(id)) this.open(id).catch(() => {});
  }

  constructor(me, db) {
    this.me = me;
    this.db = db;
    // A fresh client id per page load: two tabs never share an op counter, so their ops can't collide.
    this.client = newId(9);
    this.clock = makeClock(this.client);
    this.n = 0;
    this.docs = new Map();
    this.status = me.offline ? 'offline' : 'saved';
    this.listeners = new Set();
    this.channel = 'BroadcastChannel' in self ? new BroadcastChannel(`papery-${me.name}`) : null;
    this.channel?.addEventListener('message', e => this.docs.get(e.data)?.then(d => d.pull()));
    const wake = () => { if (document.visibilityState === 'visible') for (const d of this.docs.values()) d.then(x => x.refresh()); };
    addEventListener('online', wake);
    document.addEventListener('visibilitychange', wake);
    // Live: the server says which document changed, and only that one is pulled. Whenever the stream
    // (re)connects, everything open catches up on what it missed. Without it, a slow poll does the job.
    const listen = () => {
      if (!('EventSource' in self) || this.events?.readyState < 2) return; // none, or still connected/connecting
      this.events = new EventSource('api/events');
      this.events.addEventListener('message', e => {
        let m;
        try { m = JSON.parse(e.data); } catch { return; }
        this.docs.get(m.doc)?.then(d => { if (m.seq > d.seq) d.pull(); });
      });
      this.events.addEventListener('open', () => { for (const d of this.docs.values()) d.then(x => x.refresh()); });
      // Closed for good (the browser gives up on anything but a 200): if the login ended, say so.
      this.events.addEventListener('error', () => {
        if (this.events.readyState === 2) api('me').catch(e => { if (e.status === 401) location.replace('login.html'); });
      });
    };
    if (!me.offline) listen();
    addEventListener('online', listen); // started offline: listen once the connection is back
    setInterval(() => {
      if (document.visibilityState !== 'visible' || this.events?.readyState === 1) return;
      for (const d of this.docs.values()) d.then(x => x.pull());
    }, POLL);
    // No saving on the way out: Safari freezes the page we leave in its back/forward cache, and a write
    // frozen halfway keeps the database locked for the next page. Nothing is lost by skipping it: every
    // change is already in the queue store, and the next load applies the queue on top of the saved state.
  }

  // Changes on this device the server doesn't have yet.
  async pending() {
    const tx = this.db.transaction(['queue', 'files']);
    const [ops, files] = await Promise.all([req(tx.objectStore('queue').getAll()), req(tx.objectStore('files').count())]);
    return ops.filter(v => !v.sent).length + files;
  }

  // A picture or PDF for document `doc`: named by its content like on the server, kept on the device
  // until the server has it, so it can be used (and drawn) at once, offline too. Resolves to the name.
  // The server refusing it (too big, wrong type) throws that error; no connection just means later.
  async putFile(doc, blob) {
    const ext = FILE_TYPES[blob.type];
    if (!ext) throw Object.assign(new Error('unsupported file type'), { status: 415 });
    const bytes = await blob.arrayBuffer(), name = `${await sha256(new Uint8Array(bytes))}.${ext}`;
    // Kept here first, so it survives going offline; a device that can't keep it (storage full) still uploads it.
    const kept = await write(this.db, 'files', tx => tx.objectStore('files').put({ doc, name, type: blob.type, bytes }, `${doc}/${name}`))
      .then(() => true, e => { console.error('Papery: could not keep a file on this device', e); return false; });
    try { await this.sendFile(doc, name, blob); } catch (e) { if (FOR_GOOD.has(e.status) || !kept) throw e; } // else it goes up later
    this.report();
    return name;
  }

  // A file this device still holds for `doc` (not uploaded yet), or null.
  async file(doc, name) {
    return blobOf(await req(this.db.transaction('files').objectStore('files').get(`${doc}/${name}`)));
  }

  // The file's bytes: from the device if they're still here, else from the server.
  async fileBlob(doc, name) {
    const local = await this.file(doc, name).catch(() => null);
    if (local) return local;
    const r = await fetch(`api/docs/${encodeURIComponent(doc)}/assets/${encodeURIComponent(name)}`);
    if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
    return r.blob();
  }

  async sendFile(doc, name, blob) {
    let got;
    try { got = await upload(doc, blob); } catch (e) {
      // Refused for good (too big, wrong type, notebook gone): drop it, or it would block the notebook's changes.
      // Anything else (signed out, too many requests, a proxy's refusal) may pass later: kept.
      if (FOR_GOOD.has(e.status)) await write(this.db, 'files', tx => tx.objectStore('files').delete(`${doc}/${name}`));
      // Storage full: the file waits here, and the status says why (until a file gets through).
      if (e.status === 507 && !this.full) { this.full = true; this.report(); }
      throw e;
    }
    if (this.full) { this.full = false; this.report(); }
    if (got !== name) console.error('Papery: the server named a file differently', name, got);
    // The service worker stores a file the first time it's loaded from the server, but this device may never
    // load it from there (it had its own copy), and then it would be missing offline. So it's stored now.
    const url = `api/docs/${encodeURIComponent(doc)}/assets/${encodeURIComponent(got)}`;
    await globalThis.caches?.open('papery-assets').then(c => c.put(url, new Response(blob, { headers: { 'Content-Type': blob.type } }))).catch(() => {});
    await write(this.db, 'files', tx => tx.objectStore('files').delete(`${doc}/${name}`));
  }

  // Uploads `doc`'s waiting files, before its changes go out (so the server's PDF finds them).
  async sendFiles(doc) {
    const list = await req(this.db.transaction('files').objectStore('files').index('doc').getAll(doc));
    for (const f of list) {
      try { await this.sendFile(f.doc, f.name, blobOf(f)); } catch (e) { if (!FOR_GOOD.has(e.status)) throw e; console.error('Papery: the server refused a file', e.message); }
    }
  }

  // Logging out: this account's copy on the device goes (the next person here shouldn't find it).
  async forget() {
    this.events?.close();
    this.db.close();
    await Promise.race([req(indexedDB.deleteDatabase(`papery-${this.me.name}`)), new Promise(ok => setTimeout(ok, 3000))]);
    await globalThis.caches?.delete('papery-assets'); // notebook files the service worker kept (HTTPS only)
  }

  async open(id) {
    if (!this.docs.has(id)) this.docs.set(id, Doc.load(this, id));
    return this.docs.get(id);
  }

  // 'saved' | 'saving' | 'offline' | 'full' (the account's storage); `pending` is the number of changes not yet on the server.
  onStatus(fn) { this.listeners.add(fn); fn(this.status, 0); return () => this.listeners.delete(fn); }

  async report() {
    const docs = await Promise.all(this.docs.values());
    const pending = await this.pending();
    const busy = docs.some(d => d.pushing || d.timer);
    const status = this.full || docs.some(d => d.full) ? 'full' : docs.some(d => d.offline) ? 'offline' : pending || busy ? 'saving' : 'saved';
    this.status = status;
    for (const fn of this.listeners) fn(status, pending);
  }
}

export class Doc {
  static async load(sync, id) {
    const saved = await req(sync.db.transaction('docs').objectStore('docs').get(id));
    const doc = new Doc(sync, id, saved?.state || emptyState(), saved?.seq || 0);
    // The saved state can be older than the queue (it's written lazily), so queued ops go back on top.
    for (const { op } of await doc.queued(true)) applyOp(doc.state, op);
    // Our next stamps must sort after everything already here, even if this device's clock is behind.
    doc.observeAll();
    doc.refresh();
    return doc;
  }

  constructor(sync, id, state, seq) {
    Object.assign(this, { sync, id, state, seq });
    this.listeners = new Set();
    this.pushing = null;
    this.timer = 0;
    this.offline = false;
    this.retry = 2000;
    this.dirty = false;
    this.saveTimer = 0;
    this.gone = false; // deleted for good (on another device): the server refuses new changes
  }

  observeAll() {
    for (const el of Object.values(this.state.els)) for (const t of Object.values(el.t)) this.sync.clock.observe(t);
  }

  // Live view: { elementId: fields }. Deleted elements are left out.
  get els() { return elements(this.state); }

  // One element's fields, deleted or not; null when it never existed. Don't modify the result.
  fields(id) { return Object.hasOwn(this.state.els, id) ? this.state.els[id].f : null; }

  // fn(remote, ids): ids is the set of changed element ids, or null when anything may have changed.
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(remote, ids = null) { for (const fn of this.listeners) fn(remote, ids); }

  // Writes our state to IndexedDB inside `tx`, merged with whatever another tab saved there meanwhile.
  // Read and write share one transaction, so tabs never overwrite each other's changes.
  save(tx) {
    const store = tx.objectStore('docs');
    const r = store.get(this.id);
    r.onsuccess = () => {
      if (r.result) {
        if (mergeState(this.state, r.result.state)) this.merged = true;
        this.seq = Math.max(this.seq, r.result.seq);
      }
      store.put({ state: this.state, seq: this.seq }, this.id);
    };
  }

  // After save(): show what other tabs had saved.
  afterSave() {
    if (!this.merged) return;
    this.merged = false;
    this.observeAll();
    this.emit(true);
  }

  touch() {
    this.dirty = true;
    if (!this.saveTimer) this.saveTimer = setTimeout(() => this.flush(), SAVE_DELAY);
  }

  // Saves the state and drops sent ops from the queue: from then on the saved state holds them.
  async flush() {
    clearTimeout(this.saveTimer);
    this.saveTimer = 0;
    if (!this.dirty || this.gone) return;
    this.dirty = false;
    try {
      await write(this.sync.db, ['docs', 'queue'], tx => {
        // Sent ops go from the queue in the same step, so the state saved must hold them: also ones another
        // tab (or the other half of split view) sent but hasn't saved yet. Those go into our state first,
        // then it's saved.
        const q = tx.objectStore('queue'), r = q.index('doc').openCursor(this.id);
        r.onsuccess = () => {
          const c = r.result;
          if (!c) return this.save(tx);
          if (applyOp(this.state, c.value.op)) this.merged = true;
          if (c.value.sent) c.delete();
          c.continue();
        };
      });
    } catch (e) {
      console.error('Papery: saving the local copy failed', e);
      return this.touch();
    }
    this.afterSave();
  }

  // Make changes: change(id, fields) or change([[id, fields], ...]). Queued locally before this resolves.
  async change(id, fields) {
    if (this.gone) return;
    const list = Array.isArray(id) ? id : [[id, fields]];
    if (!list.length) return;
    const ops = list.map(([el, set]) => ({ c: this.sync.client, n: ++this.sync.n, t: this.sync.clock.next(), el, set }));
    for (const op of ops) applyOp(this.state, op);
    this.emit(false, new Set(list.map(([el]) => el)));
    await write(this.sync.db, 'queue', tx => { for (const op of ops) tx.objectStore('queue').add({ doc: this.id, op }); });
    this.touch();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = 0; this.push(); }, PUSH_DELAY);
    this.sync.report();
  }

  // Ops waiting for the server, oldest first; `all` includes the ones already sent.
  async queued(all = false) {
    const store = this.sync.db.transaction('queue').objectStore('queue').index('doc');
    const [keys, vals] = await Promise.all([req(store.getAllKeys(this.id)), req(store.getAll(this.id))]);
    return vals.map((v, i) => ({ key: keys[i], op: v.op, sent: !!v.sent })).filter(b => all || !b.sent);
  }

  refresh() { return this.push().then(() => this.pull()); }

  // The server has these: they're marked sent in the queue (so every page knows they're not waiting any
  // more) and dropped from it with the next state save. Ops from another tab land in our state here too,
  // so that save holds everything it drops.
  async acked(batch, refused = false) {
    const ids = new Set();
    for (const b of batch) if (!refused && applyOp(this.state, b.op)) ids.add(b.op.el);
    await write(this.sync.db, 'queue', tx => { for (const b of batch) tx.objectStore('queue').put({ doc: this.id, op: b.op, sent: 1 }, b.key); });
    this.touch();
    if (ids.size) this.emit(true, ids);
  }

  // Sends queued ops in order. Retries until the server has them; ops are idempotent, so resending is safe.
  push() {
    if (this.pushing) return this.pushing;
    this.pushing = (async () => {
      for (;;) {
        // Files before the changes that use them, every round: a file added while this push was under way
        // (its own upload failed) has to be up before the change pointing at it goes out.
        try { await this.sync.sendFiles(this.id); } catch (e) { return this.failed(e); }
        const batch = (await this.queued()).slice(0, BATCH);
        if (!batch.length || this.gone) break;
        try {
          await api(`docs/${encodeURIComponent(this.id)}`, { method: 'POST', body: { ops: batch.map(b => b.op) } });
        } catch (e) {
          // Refused (400), or too big as a whole (413): one by one, so only an op at fault is dropped.
          if ((e.status === 400 || tooBig(e)) && batch.length > 1) {
            try { await this.pushOneByOne(batch); } catch (e2) { return this.failed(e2); }
            continue;
          }
          if (e.status !== 400 && !tooBig(e)) return this.failed(e);
          // The server will never take this op; keeping it would block everything behind it.
          console.error('Papery: dropped an op the server refused', e.message, batch[0].op);
          await this.acked(batch, true);
          continue;
        }
        await this.acked(batch);
        this.online();
        this.sync.channel?.postMessage(this.id);
      }
    })().finally(() => { this.pushing = null; this.sync.report(); });
    return this.pushing;
  }

  async pushOneByOne(batch) {
    for (const b of batch) {
      let refused = false;
      try {
        await api(`docs/${encodeURIComponent(this.id)}`, { method: 'POST', body: { ops: [b.op] } });
      } catch (e) {
        if (e.status !== 400 && !tooBig(e)) throw e;
        console.error('Papery: dropped an op the server refused', e.message, b.op);
        refused = true;
      }
      await this.acked([b], refused);
    }
  }

  // A pull asked for while one is under way runs again after it: the news that triggered it (a live event,
  // another tab) may be newer than what the running pull will bring.
  async pull() {
    if (this.gone) return; // deleted for good: nothing more will come (refresh() pulls after a push that found out)
    if (this.pulling) { this.pullAgain = true; return this.pulling; }
    this.pullAgain = false;
    this.pulling = (async () => {
      let r;
      try { r = await api(`docs/${encodeURIComponent(this.id)}?since=${this.seq}`); }
      catch (e) { return this.failed(e); }
      this.online();
      let ids = new Set(), all = false;
      if (r.state) {
        // We were too far behind for a list of ops: merge the server's whole state. Merging (instead of
        // replacing) keeps our own changes, including ones a push sent while this request was under way.
        all = mergeState(this.state, r.state);
        if (all) this.observeAll();
        if (r.more) this.pullAgain = true; // that was the server's last snapshot: the changes after it come next
      } else if (r.seq < this.seq) {
        // The server is behind us (its data was restored from a backup): start over from its whole state,
        // merged into ours, or the changes it has below our number would never reach this device.
        this.seq = 0;
        this.pullAgain = true;
        return;
      } else {
        for (const op of r.ops) {
          this.sync.clock.observe(op.t);
          if (applyOp(this.state, op)) ids.add(op.el);
        }
      }
      if (!all && !ids.size && r.seq === this.seq) return;
      this.seq = r.seq;
      this.touch();
      if (all || ids.size) this.emit(true, all ? null : ids);
    })().finally(() => {
      this.pulling = null;
      if (this.pullAgain) this.pull();
    });
    return this.pulling;
  }

  online() {
    if (this.offline) { this.offline = this.full = false; this.retry = 2000; this.sync.report(); }
  }

  async failed(e) {
    if (e.status === 401) { location.replace('login.html'); return; }
    if (e.status === 410) {
      // Deleted for good elsewhere. What's queued can never be stored; drop it so it doesn't wait forever.
      this.gone = true;
      clearTimeout(this.saveTimer);
      clearTimeout(this.timer);
      const keys = (await this.queued(true)).map(b => b.key);
      const files = await req(this.sync.db.transaction('files').objectStore('files').index('doc').getAllKeys(this.id));
      await write(this.sync.db, ['queue', 'docs', 'files'], tx => {
        for (const k of keys) tx.objectStore('queue').delete(k);
        for (const k of files) tx.objectStore('files').delete(k);
        tx.objectStore('docs').delete(this.id);
      });
      this.sync.report();
      return this.emit(true);
    }
    // Offline, server down or storage full (507: until something is deleted): keep everything queued and
    // try again with growing pauses (2 s … 30 s).
    this.offline = true;
    this.full = e.status === 507;
    this.sync.report();
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => this.refresh(), this.retry);
    this.retry = Math.min(this.retry * 2, 30_000);
  }
}
