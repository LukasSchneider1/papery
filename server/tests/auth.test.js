import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { hashPassword, checkPassword, totp, checkTotp, base32, unbase32, Users, Sessions, Throttle } from '../auth.js';

const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'papery-auth-'));

test('scrypt hash checks the right password only', async () => {
  const h = await hashPassword('correct horse');
  assert.match(h, /^scrypt\$/);
  assert.equal(await checkPassword('correct horse', h), true);
  assert.equal(await checkPassword('correct hors', h), false);
  assert.notEqual(h, await hashPassword('correct horse')); // salted
});

test('TOTP matches the RFC 6238 SHA-1 test vectors', () => {
  const secret = base32(Buffer.from('12345678901234567890'));
  assert.equal(secret, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  for (const [t, code] of [[59, '94287082'], [1111111109, '07081804'], [1234567890, '89005924'], [2000000000, '69279037']]) {
    assert.equal(totp(secret, Math.floor(t / 30), 8), code);
  }
  assert.deepEqual(unbase32(secret), Buffer.from('12345678901234567890'));
});

test('TOTP accepts ±1 step, refuses replays and junk', () => {
  const secret = base32(Buffer.from('12345678901234567890'));
  const now = 1_700_000_000_000, step = Math.floor(now / 30000);
  assert.equal(checkTotp(secret, totp(secret, step), 0, now), step);
  assert.equal(checkTotp(secret, totp(secret, step - 1), 0, now), step - 1);
  assert.equal(checkTotp(secret, totp(secret, step - 2), 0, now), 0);
  assert.equal(checkTotp(secret, totp(secret, step), step, now), 0); // already used
  assert.equal(checkTotp(secret, '12345', 0, now), 0);
  assert.equal(checkTotp(secret, 'abcdef', 0, now), 0);
});

test('users: add, verify, 2FA with recovery codes, remove', async () => {
  const dir = await tmp();
  const users = new Users(dir);
  await users.add('anna', 'longenough');
  await assert.rejects(users.add('anna', 'longenough'), /exists/);
  await assert.rejects(users.add('Anna!', 'longenough'), /name/);
  await assert.rejects(users.add('bob', 'short'), /at least/);

  assert.ok((await users.verify('anna', 'longenough')).user);
  assert.equal((await users.verify('anna', 'wrong')).error, 'wrong name or password');
  assert.equal((await users.verify('ghost', 'longenough')).error, 'wrong name or password');

  const { secret, uri } = await users.startTotp('anna');
  assert.match(uri, /^otpauth:\/\/totp\/Papery:anna\?secret=/);
  await assert.rejects(users.enableTotp('anna', '000000'), /wrong code/);
  const codes = await users.enableTotp('anna', totp(secret, Math.floor(Date.now() / 30000) + 1));
  assert.equal(codes.length, 10);

  assert.equal((await users.verify('anna', 'longenough')).needCode, true);
  assert.equal((await users.verify('anna', 'longenough', '000000')).error, 'wrong 2FA code');
  const r = await users.verify('anna', 'longenough', codes[0].toUpperCase());
  assert.ok(r.user && r.usedRecovery);
  assert.equal((await users.verify('anna', 'longenough', codes[0])).error, 'wrong 2FA code'); // used up
  assert.equal((await users.get('anna')).recovery.length, 9);

  // A second process (the CLI) writing users.json is picked up.
  await new Users(dir).disableTotp('anna');
  assert.ok((await users.verify('anna', 'longenough')).user);

  await users.remove('anna');
  assert.equal(await users.get('anna'), null);
});

test('sessions: create, look up, expire, drop', async () => {
  const dir = await tmp();
  const s = new Sessions(dir, 30);
  const t = await s.create('anna');
  assert.equal((await s.get(t)).user, 'anna');
  assert.equal(await s.get('nope'), null);
  // Stored hashed: the raw token is not in the file.
  assert.ok(!(await fs.readFile(path.join(dir, 'sessions.json'), 'utf8')).includes(t));
  // Survives a restart.
  assert.equal((await new Sessions(dir, 30).get(t)).user, 'anna');
  for (const v of s.map.values()) v.exp = Date.now() - 1;
  assert.equal(await s.get(t), null);
  const t2 = await s.create('anna');
  await s.dropUser('anna');
  assert.equal(await s.get(t2), null);
});

test('throttle locks after the free attempts and backs off', () => {
  let now = 0;
  const th = new Throttle(() => now);
  for (let i = 0; i < 4; i++) th.fail('k', 5);
  assert.equal(th.wait('k'), 0);
  th.fail('k', 5);
  assert.equal(th.wait('k'), 60_000);
  th.fail('k', 5);
  assert.equal(th.wait('k'), 120_000);
  now += 120_000;
  assert.equal(th.wait('k'), 0);
  now += 3600_001; // an hour clean resets the count
  th.fail('k', 5);
  assert.equal(th.wait('k'), 0);
  th.clear('k');
});

test('enabling 2FA is atomic with a parallel re-setup', async () => {
  const dir = await tmp();
  const users = new Users(dir);
  await users.add('anna', 'longenough');
  const { secret } = await users.startTotp('anna');
  const code = totp(secret, Math.floor(Date.now() / 30000));
  // a second setup races the enable; either the enable fails or it stores the secret it checked
  const [en] = await Promise.allSettled([users.enableTotp('anna', code), users.startTotp('anna')]);
  const u = await users.get('anna');
  if (en.status === 'fulfilled') assert.equal(u.totp.secret, secret);
  else assert.equal(u.totp, null);
});

test('a CLI write during a server change is not lost', async () => {
  const dir = await tmp();
  const server = new Users(dir);
  await server.add('anna', 'longenough');
  await server.all();
  // the server starts a change; the "CLI" (another instance) adds a user before the server writes
  let cliRan = false;
  await server.update('anna', async u => {
    if (!cliRan) { cliRan = true; await new Users(dir).add('bob', 'longenough'); }
    u.note = 'server edit';
  });
  assert.ok(await new Users(dir).get('bob'));
  assert.equal((await new Users(dir).get('anna')).note, 'server edit');
});

test('throttle keeps counting under a flood of other keys', () => {
  let now = 0;
  const th = new Throttle(() => now);
  for (let i = 0; i < 10_001; i++) th.fail(`flood${i}`, 5);
  for (let i = 0; i < 5; i++) th.fail('target', 5);
  assert.ok(th.wait('target') > 0); // the target's count wasn't wiped by cleanup
  assert.ok(th.map.size <= 20_001);
});

test('undoing an attempt after a lock ran out leaves no new lock (2FA: right password, then the code)', () => {
  let now = 0;
  const t = new Throttle(() => now);
  for (let i = 0; i < 5; i++) t.fail('k', 5); // five typos: locked for a minute
  assert.ok(t.wait('k') > 0);
  now += 61_000; // the minute is over
  assert.equal(t.wait('k'), 0);
  const c = t.fail('k', 5); // counted before the check: would lock for 2 minutes
  assert.ok(t.wait('k') > 0);
  t.undo(c); // the password was right, the code comes next
  assert.equal(t.wait('k'), 0, 'the code step is not locked out');
  // but a failure counted meanwhile keeps its own lock
  const a = t.fail('k', 5), b = t.fail('k', 5);
  t.undo(a);
  assert.ok(t.wait('k') > 0);
  t.undo(b);
  assert.equal(t.wait('k'), 0);
});

test('logins arriving together right after a start all keep their session', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'papery-sess-'));
  await new Sessions(dir, 30).create('old'); // a sessions.json from before the restart
  const s = new Sessions(dir, 30);
  const tokens = await Promise.all(['a', 'b', 'c', 'd', 'e', 'f'].map(u => s.create(u)));
  for (const t of tokens) assert.ok(await s.get(t));
  const again = new Sessions(dir, 30);
  for (const t of tokens) assert.ok(await again.get(t), 'and on disk too');
});
