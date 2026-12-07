import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { sha256js } from '../assets/sha256.js';

test('sha256js names files like the server does (every padding edge, and big files)', () => {
  for (const n of [0, 1, 55, 56, 57, 63, 64, 65, 119, 120, 1000, 300_000]) {
    const b = crypto.randomBytes(n);
    assert.equal(sha256js(b), crypto.createHash('sha256').update(b).digest('hex'), `${n} bytes`);
  }
  assert.equal(sha256js(new TextEncoder().encode('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});
