import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createApp, PULLS } from '../app.js';
import { readConfig } from '../config.js';
import { Users, Sessions, Throttle, KnownDevices, totp } from '../auth.js';
import { Store } from '../store.js';

async function start(env = {}) {
  const data = await fs.mkdtemp(path.join(os.tmpdir(), 'papery-http-'));
  const config = readConfig({ PAPERY_DATA: data, PAPERY_MAX_UPLOAD_MB: '1', ...env });
  const users = new Users(data), store = new Store(data, { quota: config.quotaMB * 1048576 });
  await users.add('anna', 'longenough');
  const server = http.createServer(createApp({ config, users, sessions: new Sessions(data, 30), store, throttle: new Throttle(), devices: new KnownDevices(data) }));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const root = `http://127.0.0.1:${server.address().port}${config.base}`;
  const call = async (p, { method = 'GET', body, cookie, headers = {}, raw } = {}) => {
    const res = await fetch(root + p, {
      method, redirect: 'manual',
      headers: { ...(method !== 'GET' ? { 'X-Papery': '1' } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: raw ?? (body ? JSON.stringify(body) : undefined),
    });
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, headers: res.headers, text, json };
  };
  const login = async (body = { name: 'anna', password: 'longenough' }) => {
    const r = await call('/api/login', { method: 'POST', body });
    return { ...r, cookie: r.headers.get('set-cookie')?.split(';')[0] };
  };
  return { server, call, login, users, store, data, close: () => { store.close(); server.close(); } };
}

let s;
before(async () => { s = await start(); });
after(() => s.close());

test('static files are served with security headers, nothing outside web/', async () => {
  const r = await s.call('/');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await s.call('/login.html')).status, 200);
  assert.match((await s.call('/shared/doc.js')).headers.get('content-type'), /javascript/);
  for (const p of ['/../package.json', '/%2e%2e/package.json', '/..%2fserver/auth.js', '/shared/../auth.js', '/shared/%2e%2e/auth.js', '/nope.html', '/%00']) {
    assert.notEqual((await s.call(p)).status, 200, p);
  }
  assert.equal((await s.call('/healthz')).text, 'ok');
});

test('API needs a session, and writes need the CSRF header', async () => {
  assert.equal((await s.call('/api/me')).status, 401);
  assert.equal((await s.call('/api/docs/nb', { method: 'POST', body: { ops: [] }, headers: { 'X-Papery': '' } })).status, 403);
  const { cookie } = await s.login();
  assert.equal((await s.call('/api/docs/nb', { method: 'POST', body: { ops: [] }, cookie, headers: { 'X-Papery': '' } })).status, 403);
  assert.equal((await s.call('/api/login', { method: 'POST', raw: 'name=anna', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })).status, 415);
});

test('login sets a hardened cookie, logout ends the session', async () => {
  const bad = await s.login({ name: 'anna', password: 'nope' });
  assert.equal(bad.status, 401);
  const r = await s.login({ name: ' Anna ', password: 'longenough' }); // trimmed and lowercased
  assert.equal(r.status, 200);
  const set = r.headers.get('set-cookie');
  assert.match(set, /HttpOnly/);
  assert.match(set, /SameSite=Strict/);
  assert.doesNotMatch(set, /Secure/); // plain HTTP
  assert.equal((await s.call('/api/me', { cookie: r.cookie })).json.name, 'anna');
  await s.call('/api/logout', { method: 'POST', cookie: r.cookie });
  assert.equal((await s.call('/api/me', { cookie: r.cookie })).status, 401);
});

test('notebook ops round-trip through the API', async () => {
  const { cookie } = await s.login();
  const t = `${(1).toString(36).padStart(9, '0')}.0000.dev1`;
  const push = await s.call('/api/docs/nb1', { method: 'POST', cookie, body: { ops: [{ c: 'dev1', n: 1, t, el: 'stroke1', set: { pts: [1, 2, 3] } }] } });
  assert.deepEqual(push.json, { seq: 1, stored: 1 });
  const pull = await s.call('/api/docs/nb1?since=0', { cookie });
  assert.deepEqual(pull.json.ops[0].set.pts, [1, 2, 3]);
  assert.deepEqual((await s.call('/api/docs', { cookie })).json.docs, ['nb1']);
  assert.equal((await s.call('/api/docs/nb1', { method: 'POST', cookie, body: { ops: [{ bad: 1 }] } })).status, 400);
  assert.equal((await s.call('/api/docs/nb1?since=-1', { cookie })).status, 400);
  assert.equal((await s.call('/api/docs/..%2Fx', { cookie })).status, 400);
});

test('users only see their own documents', async () => {
  await s.users.add('ben', 'longenough');
  const a = await s.login(), b = await s.login({ name: 'ben', password: 'longenough' });
  const t = `${(1).toString(36).padStart(9, '0')}.0000.d`;
  await s.call('/api/docs/secret', { method: 'POST', cookie: a.cookie, body: { ops: [{ c: 'd', n: 1, t, el: 'x', set: { v: 'anna only' } }] } });
  const seen = await s.call('/api/docs/secret?since=0', { cookie: b.cookie });
  assert.equal(seen.json.ops.length, 0);
});

test('assets: upload, download, type and size checks', async () => {
  const { cookie } = await s.login();
  const bytes = Buffer.from('%PDF-1.7 test');
  const sha = crypto.createHash('sha256').update(bytes).digest('hex');
  const post = (type, raw) => s.call('/api/docs/nb1/assets', { method: 'POST', cookie, raw, headers: { 'Content-Type': type } });
  const up = await post('application/pdf', bytes);
  assert.equal(up.status, 201);
  assert.equal(up.json.name, `${sha}.pdf`);
  const got = await s.call(`/api/docs/nb1/assets/${sha}.pdf`, { cookie });
  assert.equal(got.text, bytes.toString());
  assert.match(got.headers.get('cache-control'), /immutable/);
  assert.equal((await post('text/html', bytes)).status, 415);
  assert.equal((await post('image/png', Buffer.alloc(1.5 * 1048576))).status, 413);
  assert.equal((await s.call(`/api/docs/nb1/assets/${sha}.pdf`)).status, 401);
});

test('repeated wrong passwords lock the name for a while', async () => {
  await s.users.add('carl', 'longenough');
  for (const n of ['carl', 'Carl', ' carl', 'CARL', 'carl ']) assert.equal((await s.login({ name: n, password: 'wrong' })).status, 401);
  // other spellings of the same name count against the same lock
  const locked = await s.login({ name: ' CARL ', password: 'longenough' });
  assert.equal(locked.status, 429);
  assert.ok(Number(locked.headers.get('retry-after')) > 0);
});

test('2FA: setup, login with code, password change signs out other devices', async () => {
  await s.users.add('dora', 'longenough');
  const first = await s.login({ name: 'dora', password: 'longenough' });
  const c = first.cookie;
  assert.equal((await s.call('/api/2fa/setup', { method: 'POST', cookie: c, body: { password: 'wrong' } })).status, 403);
  const { secret } = (await s.call('/api/2fa/setup', { method: 'POST', cookie: c, body: { password: 'longenough' } })).json;
  const step = Math.floor(Date.now() / 30000);
  const en = await s.call('/api/2fa/enable', { method: 'POST', cookie: c, body: { code: totp(secret, step - 1) } });
  assert.equal(en.json.recovery.length, 10);
  // turning 2FA on signs out older sessions; this device got a fresh cookie
  assert.equal((await s.call('/api/me', { cookie: c })).status, 401);
  const c2 = en.headers.get('set-cookie').split(';')[0];
  assert.equal((await s.call('/api/me', { cookie: c2 })).json.totp, true);
  const dorasSessions = async () => Object.values(JSON.parse(await fs.readFile(path.join(s.data, 'sessions.json'), 'utf8'))).filter(x => x.user === 'dora').length;
  assert.equal(await dorasSessions(), 1); // the old ones are gone from disk too

  const ask = await s.login({ name: 'dora', password: 'longenough' });
  assert.equal(ask.status, 401);
  assert.equal(ask.json.needCode, true);
  const second = await s.login({ name: 'dora', password: 'longenough', code: totp(secret, step) });
  assert.equal(second.status, 200);
  // the same code can't be used twice
  assert.equal((await s.login({ name: 'dora', password: 'longenough', code: totp(secret, step) })).status, 401);

  // turning 2FA off needs the password AND a second factor
  assert.equal((await s.call('/api/2fa/disable', { method: 'POST', cookie: c2, body: { password: 'longenough' } })).status, 403);
  const ch = await s.call('/api/password', { method: 'POST', cookie: c2, body: { current: 'longenough', next: 'evenlonger' } });
  assert.equal(ch.status, 200);
  const fresh = ch.headers.get('set-cookie').split(';')[0];
  assert.equal((await s.call('/api/me', { cookie: fresh })).status, 200);
  assert.equal((await s.call('/api/me', { cookie: second.cookie })).status, 401);
  assert.equal((await s.call('/api/me', { cookie: c2 })).status, 401);
  const off = await s.call('/api/2fa/disable', { method: 'POST', cookie: fresh, body: { password: 'evenlonger', code: en.json.recovery[1] } });
  assert.equal(off.status, 200);
  assert.equal(await dorasSessions(), 1);
});

test('a CLI password change signs the user out of the running server', async () => {
  await s.users.add('emil', 'longenough');
  const { cookie } = await s.login({ name: 'emil', password: 'longenough' });
  await new Promise(r => setTimeout(r, 5));
  await new Users(s.data).setPassword('emil', 'newpassword1'); // as `papery user passwd` would
  assert.equal((await s.call('/api/me', { cookie })).status, 401);
});

test('base path and proxy settings', async () => {
  const p = await start({ PAPERY_BASE_PATH: '/papery/', PAPERY_TRUST_PROXY: 'true' });
  try {
    assert.equal((await p.call('/')).status, 200);
    const outside = await fetch(new URL('/', `http://127.0.0.1:${p.server.address().port}`));
    assert.equal(outside.status, 404);
    const bare = await fetch(`http://127.0.0.1:${p.server.address().port}/papery`, { redirect: 'manual' });
    assert.equal(bare.headers.get('location'), '/papery/');
    const r = await p.call('/api/login', { method: 'POST', body: { name: 'anna', password: 'longenough' }, headers: { 'X-Forwarded-Proto': 'https' } });
    assert.match(r.headers.get('set-cookie'), /Path=\/papery; HttpOnly; SameSite=Strict; Max-Age=\d+; Secure/);
  } finally { p.close(); }
  assert.throws(() => readConfig({ PAPERY_BASE_PATH: '/a b' }), /BASE_PATH/);
  assert.throws(() => readConfig({ PAPERY_MAX_UPLOAD_MB: 'lots' }), /MAX_UPLOAD_MB/);
});

test('2FA enable codes are throttled', async () => {
  await s.users.add('fritz', 'longenough');
  const { cookie } = await s.login({ name: 'fritz', password: 'longenough' });
  await s.call('/api/2fa/setup', { method: 'POST', cookie, body: { password: 'longenough' } });
  for (let i = 0; i < 5; i++) assert.equal((await s.call('/api/2fa/enable', { method: 'POST', cookie, body: { code: '000000' } })).status, 400);
  assert.equal((await s.call('/api/2fa/enable', { method: 'POST', cookie, body: { code: '000000' } })).status, 429);
});

test('a deleted and recreated account does not inherit old sessions', async () => {
  await s.users.add('gina', 'longenough');
  const { cookie } = await s.login({ name: 'gina', password: 'longenough' });
  const op = { c: 'x', n: 1, t: '000000001.0000.x', el: 'p0', set: { type: 'page' } };
  assert.equal((await s.call('/api/docs/nbG', { method: 'POST', cookie, body: { ops: [op] } })).status, 200);
  // `papery user delete` runs in its own process, with its own Store: this server still has nbG in memory.
  const cli = new Store(s.data);
  await cli.removeUser('gina');
  cli.close();
  await s.users.remove('gina');
  await new Promise(r => setTimeout(r, 5));
  await s.users.add('gina', 'otherpassword');
  assert.equal((await s.call('/api/me', { cookie })).status, 401);
  // nor their notebooks, still cached by the server
  const fresh = await s.login({ name: 'gina', password: 'otherpassword' });
  assert.deepEqual((await s.call('/api/docs/nbG?since=0', { cookie: fresh.cookie })).json.ops, []);
});

test('malformed bodies and paths are 400, not server errors', async () => {
  const { cookie } = await s.login();
  for (const raw of ['null', '[]', '"x"', '42']) {
    assert.equal((await s.call('/api/login', { method: 'POST', raw, headers: { 'Content-Type': 'application/json' } })).status, 400, raw);
  }
  assert.equal((await s.call('/api/docs/%E0%A4%A', { cookie })).status, 400);
});

test('a faked X-Forwarded-For does not dodge the lock behind a proxy', async () => {
  const p = await start({ PAPERY_TRUST_PROXY: 'true' });
  try {
    for (let i = 0; i < 12; i++) {
      // the client puts a random address first; the proxy appends the real one (always the same here)
      await p.call('/api/login', { method: 'POST', body: { name: 'anna', password: 'wrong' }, headers: { 'X-Forwarded-For': `10.0.0.${i}, 203.0.113.7` } });
    }
    const r = await p.call('/api/login', { method: 'POST', body: { name: 'anna', password: 'longenough' }, headers: { 'X-Forwarded-For': '10.9.9.9, 203.0.113.7' } });
    assert.equal(r.status, 429);
  } finally { p.close(); }
});

test('notebooks: deleted for good refuses new changes; duplicate copies everything', async () => {
  const { cookie } = await s.login();
  const t = n => `${n.toString(36).padStart(9, '0')}.0000.x`;
  const push = (doc, ops) => s.call(`/api/docs/${doc}`, { method: 'POST', cookie, body: { ops } });
  assert.equal((await push('nbA', [{ c: 'x', n: 1, t: t(1), el: 'p0', set: { type: 'page' } }])).status, 200);
  await s.call('/api/docs/nbA/assets', { method: 'POST', cookie, headers: { 'Content-Type': 'image/png' }, raw: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1]) });
  assert.equal((await s.call('/api/docs/nbA/copy', { method: 'POST', cookie, body: { to: 'nbB' } })).status, 201);
  assert.equal((await s.call('/api/docs/nbA/copy', { method: 'POST', cookie, body: { to: 'nbB' } })).status, 409);
  assert.equal((await s.call('/api/docs/nbA/copy', { method: 'POST', cookie, body: { to: 'library' } })).status, 400);
  assert.equal((await s.call('/api/docs/nothere/copy', { method: 'POST', cookie, body: { to: 'nbC' } })).status, 404);
  // a notebook the library knows but that was never opened copies as an empty one
  assert.equal((await push('library', [{ c: 'w', n: 1, t: t(1), el: 'nbNew', set: { type: 'notebook' } }])).status, 200);
  assert.equal((await s.call('/api/docs/nbNew/copy', { method: 'POST', cookie, body: { to: 'nbNew2' } })).status, 201);
  const copy = await s.call('/api/docs/nbB?since=0', { cookie });
  assert.equal(copy.json.ops[0].el, 'p0');
  assert.equal((await fs.readdir(path.join(s.data, 'users/anna/docs/nbB/assets'))).length, 1);
  // delete nbA for good in the library: a device still editing it is refused
  const lib = [{ c: 'y', n: 1, t: t(2), el: 'nbA', set: { type: 'notebook' } }, { c: 'y', n: 2, t: t(3), el: 'nbA', set: { del: true } }];
  assert.equal((await push('library', lib)).status, 200);
  assert.equal((await push('nbA', [{ c: 'x', n: 2, t: t(4), el: 'p1', set: { type: 'page' } }])).status, 410);
  assert.equal(await fs.stat(path.join(s.data, 'users/anna/docs/nbA')).catch(() => null), null);
  // nor can an upload or a copy bring its folder back
  assert.equal((await s.call('/api/docs/nbA/assets', { method: 'POST', cookie, headers: { 'Content-Type': 'image/png' }, raw: Buffer.from('x') })).status, 410);
  assert.equal(await fs.stat(path.join(s.data, 'users/anna/docs/nbA')).catch(() => null), null);
  assert.equal((await push('nbB', [{ c: 'x', n: 2, t: t(4), el: 'p1', set: { type: 'page' } }])).status, 200);
  // and a device that pulls it hears that it's gone, instead of getting an empty notebook
  assert.equal((await s.call('/api/docs/nbA?since=0', { cookie })).status, 410);
});

test('a notebook downloads as a PDF named after it', async () => {
  const { cookie } = await s.login();
  const t = n => `${n.toString(36).padStart(9, '0')}.0000.z`;
  await s.call('/api/docs/library', { method: 'POST', cookie, body: { ops: [{ c: 'z', n: 1, t: t(1), el: 'nbP', set: { type: 'notebook', name: 'Übung 1/2', size: [148, 210] } }] } });
  const res = await s.call('/api/docs/nbP/pdf', { cookie });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/pdf');
  assert.match(res.headers.get('content-disposition'), /filename\*=UTF-8''%C3%9Cbung%201-2\.pdf/);
  assert.equal((await s.call('/api/docs/nbP/pdf?pages=nope', { cookie })).status, 400);
  assert.equal((await s.call('/api/docs/nothere/pdf', { cookie })).status, 404);
  assert.equal((await s.call('/api/docs/toString/pdf', { cookie })).status, 404); // not a notebook, just a name Object has
  assert.equal((await s.call('/api/docs/nbP/pdf')).status, 401);
});

test('app-files.json lists the app for the service worker, without tests or the worker itself', async () => {
  const r = (await s.call('/app-files.json')).json;
  assert.match(r.version, /^[0-9a-f]{16}$/);
  for (const f of ['index.html', 'editor.html', 'assets/editor.js', 'shared/doc.js', 'vendor/pdfjs-4.10.38/pdf.worker.min.mjs']) assert.ok(r.files.includes(f), f);
  assert.ok(!r.files.some(f => f.startsWith('tests/') || f === 'sw.js' || f.split('/').some(p => p.startsWith('.'))));
  assert.equal((await s.call('/sw.js')).status, 200);
  assert.equal((await s.call('/api/events')).status, 401);
});

// Their own server: the shared one has counted earlier tests' failures against 127.0.0.1.
test('a burst of parallel wrong logins gets no more guesses than one after another', async () => {
  const p = await start();
  try {
    const tries = await Promise.all(Array.from({ length: 30 }, (_, i) => p.login({ name: 'anna', password: `wrong-${i}` })));
    const checked = tries.filter(r => r.status === 401).length;
    assert.equal(checked, 5, `${checked} of 30 parallel guesses were checked`);
    assert.equal(tries.filter(r => r.status === 429).length, 25);
  } finally { p.close(); }
});

test('settings re-checks and 2FA codes are not raced either', async () => {
  const p = await start();
  try {
    const { cookie } = await p.login();
    const tries = await Promise.all(Array.from({ length: 20 }, () => p.call('/api/2fa/setup', { method: 'POST', cookie, body: { password: 'wrong' } })));
    assert.equal(tries.filter(r => r.status === 403).length, 5);
    assert.equal(tries.filter(r => r.status === 429).length, 15);
  } finally { p.close(); }
});

test('a device that logged in before is not locked out by strangers guessing the name', async () => {
  const p = await start({ PAPERY_TRUST_PROXY: 'true' });
  try {
    // The owner logs in once from home: the browser keeps a known-device mark.
    const first = await p.call('/api/login', { method: 'POST', body: { name: 'anna', password: 'longenough' }, headers: { 'X-Forwarded-For': '198.51.100.1' } });
    const known = first.headers.getSetCookie().find(c => c.startsWith('papery-known='));
    assert.match(known, /^papery-known=anna\.[\w-]+; Path=\/; HttpOnly; SameSite=Strict; Max-Age=34560000/);
    // Strangers from many addresses use up the name's 30 tries.
    for (let i = 0; i < 8; i++) {
      await Promise.all(Array.from({ length: 4 }, () => p.call('/api/login', { method: 'POST', body: { name: 'anna', password: 'wrong' }, headers: { 'X-Forwarded-For': `203.0.113.${i}` } })));
    }
    const ok = { name: 'anna', password: 'longenough' }, other = { 'X-Forwarded-For': '198.51.100.2' };
    assert.equal((await p.call('/api/login', { method: 'POST', body: ok, headers: other })).status, 429, 'a new device waits');
    const cookie = known.split(';')[0];
    assert.equal((await p.call('/api/login', { method: 'POST', body: ok, cookie, headers: other })).status, 200, 'the known one gets in');
    // A forged or foreign mark doesn't help, and a password change voids the real one.
    assert.equal((await p.call('/api/login', { method: 'POST', body: ok, cookie: 'papery-known=anna.forged', headers: other })).status, 429);
    await p.users.setPassword('anna', 'longenough2');
    assert.equal((await p.call('/api/login', { method: 'POST', body: { ...ok, password: 'longenough2' }, cookie, headers: other })).status, 429);
  } finally { p.close(); }
});

test('with proxy addresses set, proxy headers count only from those', async () => {
  for (const [trust, counted] of [['10.1.2.3', false], ['127.0.0.1', true], ['127.0.0.0/8, ::1', true]]) {
    const p = await start({ PAPERY_TRUST_PROXY: trust });
    try {
      for (let i = 0; i < 6; i++) await p.call('/api/login', { method: 'POST', body: { name: 'anna', password: 'wrong' }, headers: { 'X-Forwarded-For': `10.0.0.${i}` } });
      // From a trusted proxy each address is its own client (none locked); from anyone else the header is ignored (locked).
      const r = await p.call('/api/login', { method: 'POST', body: { name: 'anna', password: 'longenough' }, headers: { 'X-Forwarded-For': '10.9.9.9', 'X-Forwarded-Proto': 'https' } });
      assert.equal(r.status, counted ? 200 : 429, trust);
      if (counted) assert.match(r.headers.get('set-cookie'), /Secure/);
    } finally { p.close(); }
  }
  assert.equal(readConfig({ PAPERY_TRUST_PROXY: 'false' }).trustProxy, false);
  assert.equal(readConfig({ PAPERY_TRUST_PROXY: 'yes' }).trustProxy, true);
  for (const bad of ['caddy', '10.0.0.0/33', '1.2.3.4/8/2', '::1/129']) assert.throws(() => readConfig({ PAPERY_TRUST_PROXY: bad }), /PAPERY_TRUST_PROXY/, bad);
});

test('an account gets two exports at a time: a download nobody reads holds its slot until it ends', async () => {
  const s = await start(); // a library of its own
  const { cookie } = await s.login();
  const t = n => `${n.toString(36).padStart(9, '0')}.0000.z`;
  // A page whose content is 24 MB of PDF comments: the export is far bigger than what the sockets buffer.
  const { PDFDocument, PDFName } = await import('pdf-lib');
  const src = await PDFDocument.create(), p = src.addPage([100, 100]);
  const junk = Array.from({ length: 24 * 1024 }, () => `%${crypto.randomBytes(511).toString('base64').slice(0, 1022)}\n`).join('');
  p.node.set(PDFName.of('Contents'), src.context.register(src.context.stream(junk)));
  const bytes = Buffer.from(await src.save()), name = await s.store.putAsset('anna', 'nbBig', 'application/pdf', bytes, 1 << 30);
  await s.call('/api/docs/library', { method: 'POST', cookie, body: { ops: [{ c: 'z', n: 1, t: t(1), el: 'nbBig', set: { type: 'notebook', name: 'Big' } }] } });
  await s.call('/api/docs/nbBig', { method: 'POST', cookie, body: { ops: [{ c: 'z', n: 1, t: t(1), el: 'pg', set: { type: 'page', pos: 'i', w: 210, h: 297, pdf: name, pdfPage: 0 } }] } });
  const { port } = s.server.address();
  const hold = () => new Promise((resolve, reject) => {
    http.get({ port, host: '127.0.0.1', path: '/api/docs/nbBig/pdf', headers: { Cookie: cookie } }, res => { res.pause(); resolve(res); }).on('error', reject);
  });
  const held = [await hold(), await hold()];
  assert.deepEqual(held.map(r => r.statusCode), [200, 200]);
  assert.equal((await s.call('/api/docs/nbBig/pdf', { cookie })).status, 429);
  held[0].destroy();
  await new Promise(r => setTimeout(r, 200));
  assert.equal((await s.call('/api/docs/nbBig/pdf', { cookie })).status, 200);
  held[1].destroy();
  s.close();
});

test('a full account gets 507 for new files; logging out tells the browser to drop its cache', async () => {
  const s = await start({ PAPERY_QUOTA_MB: '1' });
  const { cookie } = await s.login();
  const up = () => s.call('/api/docs/nbQ/assets', { method: 'POST', cookie, raw: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), crypto.randomBytes(600_000)]), headers: { 'Content-Type': 'image/png' } });
  assert.equal((await up()).status, 201);
  const full = await up();
  assert.equal(full.status, 507);
  assert.match(full.json.error, /storage is full/);
  const out = await s.call('/api/logout', { method: 'POST', cookie });
  assert.equal(out.headers.get('clear-site-data'), '"cache"');
  s.close();
});

test('one account\'s pushes are taken one at a time, all of them', async () => {
  const s = await start();
  const { cookie } = await s.login();
  const rs = await Promise.all(Array.from({ length: 6 }, (_, i) => s.call('/api/docs/nbS', { method: 'POST', cookie, body: { ops: [{ c: `c${i}`, n: 1, t: `00000000${i}.0000.c`, el: `e${i}`, set: { v: i } }] } })));
  assert.deepEqual(rs.map(r => r.status), [200, 200, 200, 200, 200, 200]);
  assert.deepEqual(rs.map(r => r.json.seq).sort(), [1, 2, 3, 4, 5, 6]);
  assert.equal((await s.call('/api/docs/nbS', { method: 'POST', cookie, body: { ops: Array.from({ length: 1001 }, (_, i) => ({ c: 'z', n: i + 1, t: `000000001.0000.z`, el: 'e', set: { v: i } })) } })).status, 413);
  s.close();
});

test('a big notebook is sent in pieces; an account gets a few pulls at a time', async () => {
  const s = await start();
  const { cookie } = await s.login();
  const big = 'x'.repeat(1 << 20);
  for (let i = 0; i < 8; i++) await s.call('/api/docs/nbR', { method: 'POST', cookie, body: { ops: [{ c: 'r', n: i + 1, t: `00000000${i}.0000.r`, el: `e${i}`, set: { text: big } }] } });
  const { perUser } = PULLS;
  PULLS.perUser = 2;
  const { port } = s.server.address();
  const hold = () => new Promise((resolve, reject) => {
    http.get({ port, host: '127.0.0.1', path: '/api/docs/nbR?since=0', headers: { Cookie: cookie } }, res => { res.pause(); resolve(res); }).on('error', reject);
  });
  const held = [await hold(), await hold()];
  assert.deepEqual(held.map(r => r.statusCode), [200, 200]);
  assert.equal((await s.call('/api/docs/nbR?since=0', { cookie })).status, 429);
  held[0].destroy();
  await new Promise(r => setTimeout(r, 200));
  const again = await s.call('/api/docs/nbR?since=0', { cookie });
  assert.equal(again.status, 200);
  assert.equal(again.json.ops.length, 8);
  assert.equal(again.json.ops[7].set.text.length, 1 << 20);
  PULLS.perUser = perUser;
  held[1].destroy();
  s.close();
});

test('a big push to a full account is refused before its body is read; small deletions still pass', async () => {
  const s = await start({ PAPERY_QUOTA_MB: '1' });
  const { cookie } = await s.login();
  const push = ops => s.call('/api/docs/nbF', { method: 'POST', cookie, body: { ops } });
  assert.equal((await push([{ c: 'f', n: 1, t: '000000001.0000.f', el: 'a', set: { text: 'x'.repeat(1_000_000) } }])).status, 200);
  assert.equal((await push([{ c: 'f', n: 2, t: '000000002.0000.f', el: 'b', set: { text: 'y'.repeat(200_000) } }])).status, 507);
  assert.equal((await push([{ c: 'f', n: 3, t: '000000003.0000.f', el: 'a', set: { del: true } }])).status, 200);
  s.close();
});

test('a connection reused for many pulls keeps no timers from earlier ones', async () => {
  const s = await start();
  const { cookie } = await s.login();
  let socket;
  s.server.once('connection', c => { socket = c; });
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  const get = () => new Promise((resolve, reject) => http.get({ port: s.server.address().port, host: '127.0.0.1', path: '/api/docs/nbK?since=0', headers: { Cookie: cookie }, agent }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); }).on('error', reject));
  for (let i = 0; i < 15; i++) assert.equal(await get(), 200);
  assert.ok(socket.listenerCount('timeout') <= 2, `${socket.listenerCount('timeout')} timeout listeners`);
  agent.destroy();
  s.close();
});
