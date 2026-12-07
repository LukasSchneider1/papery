// Accounts, passwords, sessions, TOTP 2FA and login throttling. Only Node's crypto, no packages.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { writeAtomic } from './store.js';

export const NAME = /^[a-z0-9][a-z0-9_-]{0,31}$/;
export const MIN_PASSWORD = 8;

// ---------- Passwords (scrypt) ----------
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

const scrypt = (pw, salt, o) => new Promise((ok, fail) =>
  crypto.scrypt(pw.normalize('NFKC'), salt, 32, o, (e, key) => (e ? fail(e) : ok(key))));

export async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(pw, salt, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function checkPassword(pw, stored) {
  const [, N, r, p, salt, key] = stored.split('$');
  const got = await scrypt(pw, Buffer.from(salt, 'base64'), { N: +N, r: +r, p: +p, maxmem: SCRYPT.maxmem });
  return crypto.timingSafeEqual(got, Buffer.from(key, 'base64'));
}

// Unknown names still cost one scrypt, so response time doesn't reveal which accounts exist.
let dummy;
const dummyHash = async () => (dummy ??= await hashPassword(crypto.randomBytes(16).toString('hex')));

// ---------- TOTP (RFC 6238: SHA-1, 30 s, 6 digits, what every authenticator app expects) ----------
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32(buf) {
  let bits = 0, val = 0, out = '';
  for (const b of buf) {
    val = (val << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits) out += B32[(val << (5 - bits)) & 31];
  return out;
}

export function unbase32(s) {
  let bits = 0, val = 0;
  const out = [];
  for (const ch of s.replace(/[\s=]/g, '').toUpperCase()) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error('bad base32');
    val = (val << 5) | i; bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

export function totp(secret, step, digits = 6) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', unbase32(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  const bin = (h.readUInt32BE(o) & 0x7fffffff) % 10 ** digits;
  return String(bin).padStart(digits, '0');
}

// Accepts the previous, current and next 30 s step for clock drift. Returns the matched step, or 0.
// `last` is the step used at the previous login; codes at or before it are refused so a seen code can't be replayed.
export function checkTotp(secret, code, last = 0, now = Date.now()) {
  if (!/^\d{6}$/.test(code)) return 0;
  const step = Math.floor(now / 30000);
  for (const s of [step - 1, step, step + 1]) {
    if (s > last && crypto.timingSafeEqual(Buffer.from(totp(secret, s)), Buffer.from(code))) return s;
  }
  return 0;
}

const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');

// Recovery codes like "k7qm-x2pd-9fwa"; stored only as hashes, each works once.
export function makeRecoveryCodes(n = 10) {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: n }, () => {
    const b = crypto.randomBytes(12);
    return [0, 4, 8].map(i => Array.from(b.subarray(i, i + 4), x => abc[x % abc.length]).join('')).join('-');
  });
}
const normCode = c => c.toLowerCase().replace(/[^a-z0-9]/g, '');

// ---------- Users file ----------
export class Users {
  constructor(dataDir) { this.file = path.join(dataDir, 'users.json'); this.cache = null; this.stamp = ''; this.queue = Promise.resolve(); }

  // Re-read when the file changed, so `papery user add` from the CLI is seen without a restart.
  async all() {
    try {
      const stamp = await this.stampNow();
      if (!stamp) throw Object.assign(new Error('no users file'), { code: 'ENOENT' });
      if (!this.cache || stamp !== this.stamp) {
        this.cache = JSON.parse(await fs.readFile(this.file, 'utf8')).users;
        this.stamp = stamp;
      }
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
      this.cache = [];
    }
    return this.cache;
  }

  async get(name) { return (await this.all()).find(u => u.name === name) || null; }

  // mtime plus size and inode: a rename by another process within the same timestamp tick still shows up.
  async stampNow() {
    try { const st = await fs.stat(this.file); return `${st.mtimeMs}/${st.size}/${st.ino}`; }
    catch (e) { if (e.code === 'ENOENT') return ''; throw e; }
  }

  // Every change is read-modify-write on a copy, one at a time, so two requests can't overwrite each other's edit
  // and a failed write doesn't leave the cache half-changed.
  change(fn) {
    const run = this.queue.then(async () => {
      // The CLI is a second process writing the same file. If it changed the file while we worked, redo our edit
      // on its version instead of overwriting it (a few retries; the window is milliseconds).
      for (let attempt = 0; ; attempt++) {
        const users = structuredClone(await this.all());
        const seen = this.stamp;
        const result = await fn(users);
        await fs.mkdir(path.dirname(this.file), { recursive: true });
        if (attempt < 3 && (await this.stampNow()) !== seen && seen) continue;
        await writeAtomic(this.file, JSON.stringify({ users }, null, 2), 0o600); // password hashes and 2FA secrets
        this.cache = users;
        this.stamp = await this.stampNow();
        return result;
      }
    });
    this.queue = run.catch(() => {});
    return run;
  }

  update(name, fn) {
    return this.change(async users => {
      const u = users.find(x => x.name === name);
      if (!u) throw Object.assign(new Error('no such user'), { status: 404 });
      await fn(u);
      return u;
    });
  }

  async add(name, password) {
    if (!NAME.test(name)) throw new Error('name: lowercase letters, digits, - and _, up to 32 chars');
    if (password.length < MIN_PASSWORD) throw new Error(`password needs at least ${MIN_PASSWORD} characters`);
    const hash = await hashPassword(password);
    await this.change(users => {
      if (users.some(u => u.name === name)) throw new Error(`user ${name} already exists`);
      // `since` also makes sure a deleted-and-recreated name can't reuse the old account's sessions.
      const now = Date.now();
      users.push({ name, password: hash, totp: null, recovery: [], created: new Date(now).toISOString(), since: now });
    });
  }

  async setPassword(name, password) {
    if (password.length < MIN_PASSWORD) throw Object.assign(new Error(`password needs at least ${MIN_PASSWORD} characters`), { status: 400 });
    const hash = await hashPassword(password);
    // Sessions older than this are refused, which signs the user out everywhere, also when the CLI changed it.
    await this.update(name, u => { u.password = hash; u.since = Date.now(); });
  }

  remove(name) {
    return this.change(users => {
      const i = users.findIndex(u => u.name === name);
      if (i < 0) throw new Error(`no user ${name}`);
      users.splice(i, 1);
    });
  }

  // Password only, for settings actions by a logged-in user (the second factor was given at login).
  async passwordOk(name, password) {
    const u = await this.get(name);
    return !!u && (await checkPassword(String(password || ''), u.password));
  }

  // Password check plus second factor. Returns { user } on success or { error, needCode }.
  async verify(name, password, code) {
    const u = NAME.test(name || '') ? await this.get(name) : null;
    const ok = await checkPassword(String(password || ''), u ? u.password : await dummyHash());
    if (!u || !ok) return { error: 'wrong name or password' };
    if (!u.totp?.on) return { user: u };
    if (!code) return { error: 'enter your 2FA code', needCode: true };
    // Checked inside the write queue, so two parallel logins can't both spend the same code.
    const how = await this.change(users => {
      const x = users.find(v => v.name === name);
      if (!x?.totp?.on) return null;
      const step = checkTotp(x.totp.secret, String(code).trim(), x.totp.last);
      if (step) { x.totp.last = step; return 'totp'; }
      const h = sha256(normCode(String(code)));
      if (!x.recovery.includes(h)) return null;
      x.recovery = x.recovery.filter(r => r !== h);
      return 'recovery';
    });
    if (!how) return { error: 'wrong 2FA code', needCode: true };
    return { user: u, usedRecovery: how === 'recovery' };
  }

  // 2FA setup is two steps: a pending secret is shown as QR/text, and only turns on once a code from it checks out.
  async startTotp(name) {
    const secret = base32(crypto.randomBytes(20));
    await this.update(name, u => { u.totpPending = secret; });
    return { secret, uri: `otpauth://totp/Papery:${encodeURIComponent(name)}?secret=${secret}&issuer=Papery` };
  }

  // Validated and written in one step of the queue, so a parallel setup can't swap the secret in between.
  // Turning 2FA on also signs out every other session: one that was stolen before keeps no access.
  async enableTotp(name, code) {
    const codes = makeRecoveryCodes();
    await this.update(name, x => {
      if (!x.totpPending) throw Object.assign(new Error('start 2FA setup first'), { status: 400 });
      const step = checkTotp(x.totpPending, String(code || '').trim());
      if (!step) throw Object.assign(new Error('wrong code, check the time on your phone'), { status: 400 });
      x.totp = { on: true, secret: x.totpPending, last: step };
      delete x.totpPending;
      x.recovery = codes.map(c => sha256(normCode(c)));
      x.since = Date.now();
    });
    return codes;
  }

  // A current TOTP or an unused recovery code (which is then used up). For actions that change 2FA itself.
  async checkSecondFactor(name, code) {
    return !!(await this.change(users => {
      const x = users.find(v => v.name === name);
      if (!x?.totp?.on || !code) return false;
      const step = checkTotp(x.totp.secret, String(code).trim(), x.totp.last);
      if (step) { x.totp.last = step; return true; }
      const h = sha256(normCode(String(code)));
      if (!x.recovery.includes(h)) return false;
      x.recovery = x.recovery.filter(r => r !== h);
      return true;
    }));
  }

  async disableTotp(name) {
    // Signs out every session too: whoever turned 2FA off (or lost the phone) shouldn't leave old logins behind.
    await this.update(name, u => { u.totp = null; u.recovery = []; delete u.totpPending; u.since = Date.now(); });
  }
}

// ---------- Sessions ----------
// Only a hash of each token is stored, so a leaked sessions.json can't be used to log in.
export class Sessions {
  constructor(dataDir, days) {
    this.file = path.join(dataDir, 'sessions.json');
    this.ttl = days * 864e5;
    this.map = null;
    this.saving = Promise.resolve();
  }

  // One read shared by every caller: requests arriving together right after a start would otherwise each
  // read the file, and the last read would replace a map that already held the others' new sessions.
  async load() {
    this.loading ??= fs.readFile(this.file, 'utf8').then(
      s => new Map(Object.entries(JSON.parse(s))),
      e => { if (e.code !== 'ENOENT') throw e; return new Map(); });
    try { this.map = await this.loading; } catch (e) { this.loading = null; throw e; }
    return this.map;
  }

  // Rejects when the write fails, so a logout that didn't reach the disk isn't reported as done.
  persist() {
    const data = JSON.stringify(Object.fromEntries(this.map));
    const run = this.saving.then(() => writeAtomic(this.file, data, 0o600));
    this.saving = run.catch(e => console.error('sessions:', e.message));
    return run;
  }

  async create(user) {
    await this.load();
    const token = crypto.randomBytes(32).toString('base64url');
    const now = Date.now();
    this.map.set(sha256(token), { user, created: now, exp: now + this.ttl });
    for (const [k, s] of this.map) if (s.exp < now) this.map.delete(k);
    await this.persist();
    return token;
  }

  // Sliding expiry: an active session is extended, at most once a day so we don't write on every request.
  async get(token) {
    if (!token) return null;
    await this.load();
    const key = sha256(token), s = this.map.get(key), now = Date.now();
    if (!s) return null;
    if (s.exp < now) { this.map.delete(key); this.persist().catch(() => {}); return null; }
    // The browser's cookie must be renewed too (see app.js), or it would still expire at the old date.
    if (s.exp - now < this.ttl - 864e5) { s.exp = now + this.ttl; this.persist().catch(() => {}); return { ...s, renewed: true }; }
    return s;
  }

  async drop(token) {
    await this.load();
    if (this.map.delete(sha256(token))) await this.persist();
  }

  async dropUser(user) {
    await this.load();
    for (const [k, s] of this.map) if (s.user === user) this.map.delete(k);
    await this.persist();
  }
}

// ---------- Known devices ----------
// A browser that logged in to an account once gets a signed mark for it. The mark lets it past the
// account-wide login lock, so a stranger who guesses wrong passwords for the name can't lock its owner out.
// It's tied to the account's `since`, so a password change (or a deleted and recreated name) voids it.
export class KnownDevices {
  constructor(dataDir) { this.file = path.join(dataDir, 'device-key'); this.key = null; }

  secret() {
    this.key ||= fs.readFile(this.file).catch(async e => {
      if (e.code !== 'ENOENT') throw e;
      const key = crypto.randomBytes(32);
      // 'wx': if another process made one meanwhile, use that one.
      await fs.writeFile(this.file, key, { mode: 0o600, flag: 'wx' }).catch(err => { if (err.code !== 'EEXIST') throw err; });
      return fs.readFile(this.file);
    });
    return this.key;
  }

  async mark(u) {
    const mac = crypto.createHmac('sha256', await this.secret()).update(`${u.name}|${u.since || u.created}`).digest('base64url');
    return `${u.name}.${mac}`;
  }

  async ok(u, value) {
    if (!u || typeof value !== 'string') return false;
    const want = Buffer.from(await this.mark(u)), got = Buffer.from(value);
    return want.length === got.length && crypto.timingSafeEqual(want, got);
  }
}

// ---------- Throttling ----------
// After 5 failures for one name from one address (or 20 from one address in total), logins pause:
// 1 minute, doubling per further failure, up to an hour. A success clears the name's counter.
// Callers count an attempt as failed *before* the slow password check and undo it when it was right:
// counted afterwards, a burst of parallel requests would all be checked before the first failure lands.
export class Throttle {
  constructor(now = Date.now) { this.now = now; this.map = new Map(); }

  wait(...keys) {
    const t = this.now();
    return Math.max(0, ...keys.map(k => (this.map.get(k)?.until || 0) - t));
  }

  // Counts a failure. Returns what undo() needs to take exactly this one back.
  fail(key, free) {
    const t = this.now();
    const e = this.map.get(key) || { n: 0, until: 0, last: 0 };
    if (t - e.last > 3600_000) e.n = 0; // an hour without failures forgives the old ones
    const before = e.until;
    e.n++; e.last = t; e.free = free;
    if (e.n >= free) e.until = t + Math.min(60_000 * 2 ** (e.n - free), 3600_000);
    if (e.until !== before) (e.prev ||= new Map()).set(e.until, before); // for undo: which lock this one replaced
    this.map.set(key, e);
    // Bounded under a flood: first forget entries that are neither locked nor recent (their count would be
    // forgiven anyway); only if that isn't enough, drop the oldest, so memory stays capped.
    if (this.map.size > 10_000) {
      for (const [k, v] of this.map) if (v.until <= t && t - v.last > 3600_000) this.map.delete(k);
      for (const k of this.map.keys()) { if (this.map.size <= 20_000) break; this.map.delete(k); }
    }
    return { key, set: e.until };
  }

  clear(key) { this.map.delete(key); }

  // Takes back one attempt counted by fail() (it turned out not to be a failure): one less, and the newest
  // lock set by an attempt that wasn't taken back is the one that holds (none, if all were).
  undo({ key, set }) {
    const e = this.map.get(key);
    if (!e) return;
    e.n = Math.max(0, e.n - 1);
    (e.undone ||= new Set()).add(set);
    while (e.until && e.undone.has(e.until)) e.until = e.prev?.get(e.until) ?? 0;
    if (!e.n) this.map.delete(key);
  }
}
