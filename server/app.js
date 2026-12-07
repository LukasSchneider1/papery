// HTTP layer: static files for the web app, and the JSON API. No framework; the route table below is all of it.
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pipeline, Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { ASSET_TYPES, LIBRARY } from './store.js';
import { ID, elements } from '../web/shared/doc.js';
import { buildPdfIsolated } from './pdfjob.js';
import { fileName } from './pdftree.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.join(HERE, '..', 'web');
const COOKIE = 'papery', KNOWN = 'papery-known';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.ico': 'image/x-icon', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8',
};

// Inline styles are allowed because the UI sets CSS variables from JS; scripts are only ever files from 'self'.
const HEADERS = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
    + "font-src 'self'; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'SAMEORIGIN',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
};

const fail = (status, message) => Object.assign(new Error(message), { status });
// The library fields the PDF folder depends on (names, folders, trash; a never-opened notebook's paper).
// The "opened" and "edited" stamps a visit writes don't move any PDF.
// Exports are built into this private folder (main.js empties it on start: files a crash left behind).
export const EXPORTS = path.join(os.tmpdir(), 'papery-exports');
// An export holds a full-size file until its download ends, so one account gets only this many at a time,
// and a download has to finish by its deadline: 10 minutes, or longer for big files (at 256 KB/s).
const EXPORTS_PER_USER = 2, EXPORT_RATE = 256 << 10;
// Pulls of one account under way at once (see the pull route).
// Largest push body: a field is at most 4 MB (FIELD_MAX), and the app splits batches that are bigger.
const PUSH_MAX = 8 << 20;
export const PULLS = { perUser: 8 }; // devices and tabs pull several notebooks at once; normal pulls take milliseconds

const PDF_LAYOUT = new Set(['type', 'name', 'parent', 'trashed', 'del', 'created', 'size', 'paper', 'color']);

function send(res, status, body, type = 'application/json; charset=utf-8', extra = {}) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  res.writeHead(status, { ...HEADERS, 'Content-Type': type, 'Content-Length': buf.length, 'Cache-Control': 'no-store', ...extra });
  res.end(buf);
}

// Drops the connection when a response makes no progress for `ms`. Only for this response: the socket is
// reused for the next request (keep-alive), so the timer and its listener go when the response ends.
function stallAfter(req, res, ms) {
  const socket = req.socket, drop = () => socket.destroy();
  socket.setTimeout(ms, drop);
  res.once('close', () => { socket.off('timeout', drop); socket.setTimeout(0); });
}

async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw fail(413, `too large (limit ${Math.round(limit / 1048576)} MB)`);
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

async function readJson(req, limit = 1 << 20) {
  if (!/^application\/json\b/.test(req.headers['content-type'] || '')) throw fail(415, 'expected JSON');
  let body;
  try { body = JSON.parse((await readBody(req, limit)).toString('utf8') || '{}'); }
  catch (e) { throw e.status ? e : fail(400, 'invalid JSON'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail(400, 'expected a JSON object');
  return body;
}

const cookieOf = (req, name = COOKIE) => {
  for (const part of (req.headers.cookie || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
};

export function createApp({ config, users, sessions, store, throttle, devices, pdfs = null }) {
  const { base, trustProxy } = config;
  fs.mkdirSync(EXPORTS, { recursive: true, mode: 0o700 });
  const exporting = new Map(); // user -> exports building or downloading
  const pushing = new Map(); // user -> the latest push's promise (resolves when it's done), see below
  const pulls = new Map(); // user -> pulls under way
  // Proxy headers only count when the request comes from the proxy: from anyone else they'd be made up.
  // trustProxy is true (any peer: the port must be reachable only by the proxy) or a net.BlockList of proxies.
  const peer = req => (req.socket.remoteAddress || '').replace(/^::ffff:(?=\d+\.)/, '');
  const viaProxy = req => trustProxy === true || (!!trustProxy && trustProxy.check(peer(req), peer(req).includes(':') ? 'ipv6' : 'ipv4'));
  // Behind one reverse proxy, the last X-Forwarded-For entry is the one the proxy added; earlier ones are
  // whatever the client sent and can be faked.
  const ipOf = req => (viaProxy(req) && req.headers['x-forwarded-for']?.split(',').at(-1).trim()) || peer(req) || '?';
  const httpsOf = req => !!req.socket.encrypted || (viaProxy(req) && req.headers['x-forwarded-proto']?.split(',')[0].trim() === 'https');

  const setCookie = (req, token, maxAge, name = COOKIE) => [
    `${name}=${token}`, `Path=${base || '/'}`, 'HttpOnly', 'SameSite=Strict', `Max-Age=${maxAge}`,
    ...(httpsOf(req) ? ['Secure'] : []),
  ].join('; ');

  // Which account each name was when last seen. `papery user delete` runs in another process: when a name
  // turns out to be a new account, this server's cached documents of the old one must go.
  const accounts = new Map();
  async function auth(req) {
    const s = await sessions.get(cookieOf(req));
    const u = s && (await users.get(s.user));
    // Deleted users and sessions from before a password change are out.
    if (!u || (u.since && s.created < u.since)) throw fail(401, 'not logged in');
    if (accounts.get(u.name) !== u.created) {
      if (accounts.has(u.name)) store.forget(u.name);
      accounts.set(u.name, u.created);
    }
    return s;
  }
  // A notebook of the user's library, or 404.
  async function notebook(user, id) {
    if (id === LIBRARY) throw fail(400, 'not a notebook');
    const lib = elements((await store.load(user, LIBRARY)).state), book = Object.hasOwn(lib, id) ? lib[id] : null;
    if (book?.type !== 'notebook') throw fail(404, 'not found');
    return book;
  }


  // Settings actions re-ask for the password. Throttled too, so a stolen session can't be used to guess it.
  async function recheck(name, password) {
    const key = `recheck|${name}`;
    if (throttle.wait(key)) throw fail(429, 'too many attempts, try again later');
    throttle.fail(key, 5); // counted before checking (see Throttle)
    if (!(await users.passwordOk(name, password))) throw fail(403, 'password is wrong');
    throttle.clear(key);
  }
  // The same for 2FA codes: check(), counted before it runs, and cleared when it passes.
  async function codeCheck(key, check) {
    if (throttle.wait(key)) throw fail(429, 'too many attempts, try again later');
    throttle.fail(key, 5);
    const r = await check();
    throttle.clear(key);
    return r;
  }

  // ---------- live updates ----------
  // Every open page keeps one event stream. When a document changes, the user's other pages hear
  // { doc, seq } at once and pull the change. Comments every 25 s keep proxies from closing the stream,
  // and re-check the login: a stream ends when its session does.
  const streams = new Map(); // user -> Set of { res, req }
  const MAX_STREAMS = 32; // per user: tabs and devices; the oldest one goes when there are more
  function changed(user, doc, seq) {
    const data = `data: ${JSON.stringify({ doc, seq })}\n\n`;
    for (const st of streams.get(user) || []) st.res.write(data);
  }
  const beat = setInterval(async () => {
    for (const set of streams.values()) for (const st of set) {
      try { await auth(st.req); st.res.write(': ok\n\n'); } catch { st.res.end(); }
    }
  }, 25_000);
  beat.unref();

  // ---------- API ----------
  const routes = [
    ['GET', /^\/api\/events$/, async (req, res, s) => {
      req.socket.setTimeout(0); // a stream is meant to stay open
      res.writeHead(200, { ...HEADERS, 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
      res.write('retry: 3000\n: hi\n\n');
      const set = streams.get(s.user) || new Set(), st = { res, req };
      streams.set(s.user, set);
      set.add(st);
      if (set.size > MAX_STREAMS) [...set][0].res.end();
      res.on('close', () => { set.delete(st); if (!set.size) streams.delete(s.user); });
    }, true],
    ['POST', /^\/api\/login$/, async (req, res) => {
      const body = await readJson(req);
      const name = String(body.name || '').trim().toLowerCase(), { password, code } = body;
      // Three limits: this name from this address, this address overall, and this name from anywhere
      // (so rotating addresses doesn't buy unlimited guesses). A device that logged in to the name before
      // skips the last one, so strangers can't lock the owner out.
      const ip = ipOf(req), key = `${ip}|${name}`, acct = `name|${name}`;
      const known = await devices.ok(await users.get(name), cookieOf(req, KNOWN));
      const limits = [[key, 5], [ip, 20], ...(known ? [] : [[acct, 30]])];
      const wait = throttle.wait(...limits.map(([k]) => k));
      if (wait) return send(res, 429, { error: `too many attempts, try again in ${Math.ceil(wait / 60000)} min` }, undefined, { 'Retry-After': Math.ceil(wait / 1000) });
      // Counted as failed before the slow check, so a burst of parallel guesses can't all get through (see Throttle).
      const counted = limits.map(([k, free]) => throttle.fail(k, free));
      const r = await users.verify(name, password, code);
      if (!r.user) {
        // Asking for the code after a correct password isn't a failed attempt.
        if (r.needCode && !code) for (const c of counted) throttle.undo(c);
        return send(res, 401, { error: r.error, needCode: !!r.needCode });
      }
      throttle.clear(key);
      if (!known) throttle.clear(acct); // a device that went around the account's lock doesn't lift it for the others
      throttle.undo(counted[1]); // the address's
      const token = await sessions.create(r.user.name);
      send(res, 200, { name: r.user.name, usedRecovery: !!r.usedRecovery }, undefined, { 'Set-Cookie': [
        setCookie(req, token, config.sessionDays * 86400),
        setCookie(req, await devices.mark(r.user), 400 * 86400, KNOWN), // 400 days: the longest browsers keep a cookie
      ] });
    }],
    ['POST', /^\/api\/logout$/, async (req, res) => {
      const token = cookieOf(req);
      if (token) await sessions.drop(token);
      // Clear-Site-Data: the notebook files the browser cached must not stay for the next person at this device.
      send(res, 200, {}, undefined, { 'Set-Cookie': setCookie(req, '', 0), 'Clear-Site-Data': '"cache"' });
    }],
    ['GET', /^\/api\/me$/, async (req, res, s) => {
      const u = await users.get(s.user);
      send(res, 200, { name: u.name, totp: !!u.totp?.on, recoveryLeft: u.recovery.length });
    }, true],
    ['POST', /^\/api\/password$/, async (req, res, s) => {
      const { current, next } = await readJson(req);
      await recheck(s.user, current);
      await users.setPassword(s.user, String(next || ''));
      // Every other device has to log in again; this one gets a fresh session.
      await sessions.dropUser(s.user);
      const token = await sessions.create(s.user);
      send(res, 200, {}, undefined, { 'Set-Cookie': setCookie(req, token, config.sessionDays * 86400) });
    }, true],
    ['POST', /^\/api\/2fa\/setup$/, async (req, res, s) => {
      const { password } = await readJson(req);
      await recheck(s.user, password);
      send(res, 200, await users.startTotp(s.user));
    }, true],
    ['POST', /^\/api\/2fa\/enable$/, async (req, res, s) => {
      const { code } = await readJson(req);
      const recovery = await codeCheck(`2fa|${s.user}`, () => users.enableTotp(s.user, code));
      // Enabling signs out all other sessions (see enableTotp); this device gets a fresh one.
      await sessions.dropUser(s.user); // `since` already locks them out; this also clears them from sessions.json
      send(res, 200, { recovery }, undefined, { 'Set-Cookie': setCookie(req, await sessions.create(s.user), config.sessionDays * 86400) });
    }, true],
    ['POST', /^\/api\/2fa\/disable$/, async (req, res, s) => {
      const { password, code } = await readJson(req);
      await recheck(s.user, password);
      // Password alone isn't enough to remove the second factor: a stolen session + password would be.
      await codeCheck(`2fa|${s.user}`, async () => { if (!(await users.checkSecondFactor(s.user, code))) throw fail(403, 'wrong 2FA code'); });
      await users.disableTotp(s.user); // signs out all sessions; this device gets a fresh one
      await sessions.dropUser(s.user);
      send(res, 200, {}, undefined, { 'Set-Cookie': setCookie(req, await sessions.create(s.user), config.sessionDays * 86400) });
    }, true],
    ['GET', /^\/api\/docs$/, async (req, res, s) => send(res, 200, { docs: await store.listDocs(s.user) }), true],
    ['GET', /^\/api\/docs\/([^/]+)$/, async (req, res, s, [id], url) => {
      const since = Number(url.searchParams.get('since') || 0);
      if (!Number.isSafeInteger(since) || since < 0) throw fail(400, 'bad since');
      // Deleted for good: say so, instead of an empty notebook (which a device would then keep).
      if (await store.purged(s.user, id)) throw fail(410, 'this notebook was deleted');
      // Sent in pieces as the client takes them, so a reader that doesn't read holds a megabyte, not the
      // notebook. A few pulls per account at a time (each can be big), and a stalled one is dropped.
      const n = pulls.get(s.user) || 0;
      if (n >= PULLS.perUser) throw fail(429, 'too busy, try again in a moment');
      pulls.set(s.user, n + 1);
      res.once('close', () => { const m = pulls.get(s.user) - 1; if (m) pulls.set(s.user, m); else pulls.delete(s.user); });
      const { pieces, close } = await store.pullPieces(s.user, id, since);
      res.once('close', close);
      res.writeHead(200, { ...HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      stallAfter(req, res, 60_000);
      if (res.destroyed) return close(); // the reader is gone already
      pipeline(Readable.from(pieces), res, () => {});
    }, true],
    ['POST', /^\/api\/docs\/([^/]+)$/, async (req, res, s, [id]) => {
      // One push per account at a time: each may carry PUSH_MAX, and many at once would add up.
      const before = pushing.get(s.user);
      let done;
      const mine = new Promise(r => { done = r; });
      pushing.set(s.user, mine);
      try {
        await before;
        const refused = await store.tooFull(s.user, id, Number(req.headers['content-length']));
        if (refused) throw refused;
        if (!/^application\/json\b/.test(req.headers['content-type'] || '')) throw fail(415, 'expected JSON');
        const raw = await readBody(req, PUSH_MAX);
        let ops;
        try { ({ ops } = JSON.parse(raw.toString('utf8') || '{}') || {}); } catch { throw fail(400, 'invalid JSON'); }
        if (await store.purged(s.user, id)) throw fail(410, 'this notebook was deleted');
        const r = await store.push(s.user, id, ops, raw.length);
        if (r.stored) {
          if (id !== LIBRARY || ops.some(op => Object.keys(op.set).some(k => PDF_LAYOUT.has(k)))) pdfs?.changed(s.user, id);
          changed(s.user, id, r.seq);
        }
        send(res, 200, r);
      } finally {
        done();
        if (pushing.get(s.user) === mine) pushing.delete(s.user);
      }
    }, true],
    // The notebook as a PDF, built now: ?pages=id,id (default all) and ?paper=0 (no paper pattern).
    ['GET', /^\/api\/docs\/([^/]+)\/pdf$/, async (req, res, s, [id], url) => {
      const book = await notebook(s.user, id);
      const pages = url.searchParams.get('pages');
      if ((exporting.get(s.user) || 0) >= EXPORTS_PER_USER) throw fail(429, 'too many PDFs at once, try again in a moment');
      exporting.set(s.user, (exporting.get(s.user) || 0) + 1);
      // Built into a temp file and sent from there; a browser that goes away stops the build.
      const out = path.join(EXPORTS, `${crypto.randomBytes(8).toString('hex')}.pdf`), gone = new AbortController();
      res.once('close', () => {
        if (!res.writableFinished) gone.abort();
        const n = exporting.get(s.user) - 1;
        if (n) exporting.set(s.user, n); else exporting.delete(s.user);
      });
      await buildPdfIsolated({
        user: s.user, docDir: store.docDir(s.user, id), book, title: book.name,
        only: pages ? pages.split(',') : null, paper: url.searchParams.get('paper') !== '0',
        assetDir: store.assetDir(s.user, id),
      }, out, { signal: gone.signal });
      const name = `${fileName(book.name)}.pdf`, { size } = await fsp.stat(out);
      res.writeHead(200, { ...HEADERS, 'Content-Type': 'application/pdf', 'Content-Length': size, 'Cache-Control': 'no-store',
        'Content-Disposition': `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(name)}` });
      // A download that stalls, or crawls, is dropped instead of holding the file open for hours.
      stallAfter(req, res, 60_000);
      const deadline = setTimeout(() => req.socket.destroy(), Math.max(600_000, size / EXPORT_RATE * 1000));
      res.once('close', () => clearTimeout(deadline));
      if (res.destroyed) return fsp.rm(out, { force: true }); // the reader is gone already
      pipeline(fs.createReadStream(out), res, () => fsp.rm(out, { force: true }));
    }, true],
    ['POST', /^\/api\/docs\/([^/]+)\/copy$/, async (req, res, s, [id]) => {
      const { to } = await readJson(req);
      if (typeof to !== 'string' || !ID.test(to) || to === LIBRARY || id === LIBRARY) throw fail(400, 'bad target id');
      if (await store.purged(s.user, id) || await store.purged(s.user, to)) throw fail(410, 'this notebook was deleted');
      await store.copy(s.user, id, to, await notebook(s.user, id).then(() => true, () => false));
      send(res, 201, {});
    }, true],
    ['POST', /^\/api\/docs\/([^/]+)\/assets$/, async (req, res, s, [id]) => {
      const type = (req.headers['content-type'] || '').split(';')[0].trim();
      if (!ASSET_TYPES[type]) throw fail(415, 'unsupported file type');
      if (await store.purged(s.user, id)) throw fail(410, 'this notebook was deleted');
      send(res, 201, { name: await store.putAsset(s.user, id, type, req, config.maxUploadMB * 1048576) });
    }, true],
    ['GET', /^\/api\/docs\/([^/]+)\/assets\/([^/]+)$/, async (req, res, s, [id, name]) => {
      const file = store.assetPath(s.user, id, name);
      // Content-addressed, so the bytes behind a name never change: cache forever (privately).
      await sendFile(req, res, file, { 'Cache-Control': 'private, max-age=31536000, immutable' });
    }, true],
  ];

  async function sendFile(req, res, file, extra = {}) {
    let st;
    try { st = await fsp.stat(file); } catch { throw fail(404, 'not found'); }
    if (!st.isFile()) throw fail(404, 'not found');
    const etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
    const head = { ...HEADERS, ETag: etag, 'Cache-Control': 'no-cache', ...extra };
    if ((req.headers['if-none-match'] || '').split(',').some(t => t.trim().replace(/^W\//, '') === etag)) { res.writeHead(304, head); return res.end(); }
    res.writeHead(200, { ...head, 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Length': st.size });
    if (req.method === 'HEAD') return res.end();
    if (res.destroyed) return; // the browser already gave up on it (e.g. a cancelled image load)
    // pipeline closes the file when the client goes away and handles read errors instead of crashing.
    pipeline(fs.createReadStream(file), res, () => {});
  }

  // The app's own files, for the service worker to keep offline, and a version that changes with any of them.
  let appList = null; // { at, value }: walked again at most every 10 s (files only change on deploys)
  async function appFiles() {
    if (appList && Date.now() - appList.at < 10_000) return appList.value;
    const files = [], sig = crypto.createHash('sha256');
    const walk = async dir => {
      for (const e of (await fsp.readdir(dir, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : 1))) {
        if (e.name.startsWith('.') || e.name === 'tests' || e.name === 'sw.js') continue;
        const full = path.join(dir, e.name);
        if (e.isDirectory()) { await walk(full); continue; }
        const st = await fsp.stat(full), rel = path.relative(WEB, full).split(path.sep).join('/');
        files.push(rel);
        sig.update(`${rel}|${st.size}|${st.mtimeMs}\n`);
      }
    };
    await walk(WEB);
    appList = { at: Date.now(), value: { version: sig.digest('hex').slice(0, 16), files } };
    return appList.value;
  }

  async function serveStatic(req, res, rel) {
    if (rel === '/app-files.json') return send(res, 200, await appFiles());
    if (req.method !== 'GET' && req.method !== 'HEAD') throw fail(405, 'method not allowed');
    const root = WEB;
    if (rel.endsWith('/')) rel += 'index.html';
    let decoded;
    try { decoded = decodeURIComponent(rel); } catch { throw fail(400, 'bad path'); }
    const file = path.join(root, path.normalize(decoded));
    // path.join + normalize already collapse "..", this makes sure we're still inside the root.
    if (!file.startsWith(root + path.sep) || decoded.includes('\0')) throw fail(404, 'not found');
    await sendFile(req, res, file);
  }

  // On shutdown: end the event streams (they'd keep server.close() waiting) and stop their heartbeat.
  handle.close = () => {
    clearInterval(beat);
    for (const set of streams.values()) for (const st of set) st.res.end();
  };
  return handle;

  async function handle(req, res) {
    try {
      const url = new URL(req.url, 'http://x');
      // Health check for Docker lives at the root, whatever the base path.
      if (url.pathname === '/healthz') return send(res, 200, 'ok', 'text/plain');
      if (base && url.pathname === base) { res.writeHead(301, { Location: base + '/' }); return res.end(); }
      if (base && !url.pathname.startsWith(base + '/')) throw fail(404, 'not found');
      const rel = url.pathname.slice(base.length);

      if (!rel.startsWith('/api/')) return await serveStatic(req, res, rel);

      // A custom header can't be sent cross-site without a CORS preflight we never allow, so this blocks CSRF.
      if (req.method !== 'GET' && req.headers['x-papery'] !== '1') throw fail(403, 'missing X-Papery header');
      for (const [method, re, fn, needsAuth] of routes) {
        const m = rel.match(re);
        if (!m) continue;
        if (req.method !== method) continue;
        const s = needsAuth ? await auth(req) : null;
        // Sliding expiry: when the server extended the session, the browser's cookie gets the new date too.
        if (s?.renewed) res.setHeader('Set-Cookie', setCookie(req, cookieOf(req), config.sessionDays * 86400));
        let params;
        try { params = m.slice(1).map(decodeURIComponent); } catch { throw fail(400, 'bad path'); }
        return await fn(req, res, s, params, url);
      }
      throw fail(404, 'no such API');
    } catch (e) {
      if (!e.status) console.error(e);
      if (res.headersSent) return res.destroy();
      // A body we stopped reading (too large) would be read as the next request on a kept-alive connection.
      const extra = req.complete ? {} : { Connection: 'close' };
      send(res, e.status || 500, { error: e.status ? e.message : 'server error' }, undefined, extra);
    }
  };
}
