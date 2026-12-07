import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Users } from '../auth.js';

const CLI = fileURLToPath(new URL('../cli.js', import.meta.url));

test('papery user add / list / passwd / 2fa-reset / delete', async () => {
  const data = await fs.mkdtemp(path.join(os.tmpdir(), 'papery-cli-'));
  const run = (args, input = '') => spawnSync(process.execPath, [CLI, ...args], { input, env: { ...process.env, PAPERY_DATA: data }, encoding: 'utf8' });

  let r = run(['user', 'add', 'anna', '--password-stdin'], 'longenough\n');
  assert.equal(r.status, 0, r.stderr);
  assert.ok((await new Users(data).verify('anna', 'longenough')).user);

  r = run(['user', 'add', 'anna', '--password-stdin'], 'longenough\n');
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /already exists/);

  assert.match(run(['user', 'list']).stdout, /anna\s+2FA off/);

  assert.equal(run(['user', 'passwd', 'anna', '--password-stdin'], 'differentpw\n').status, 0);
  assert.ok((await new Users(data).verify('anna', 'differentpw')).user);

  // no terminal and no --password-stdin: refuse instead of hanging
  r = run(['user', 'add', 'ben']);
  assert.match(r.stderr, /no terminal/);

  await fs.mkdir(path.join(data, 'users/anna/docs/nb'), { recursive: true });
  assert.match(run(['user', 'delete', 'anna']).stderr, /--yes/);
  assert.equal(run(['user', 'delete', 'anna', '--yes']).status, 0);
  assert.equal(await new Users(data).get('anna'), null);
  await assert.rejects(fs.stat(path.join(data, 'users/anna')));

  assert.match(run([]).stdout, /papery user add/);
});
