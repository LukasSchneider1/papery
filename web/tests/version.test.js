import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

test('the version in Settings › About is the one in package.json', async () => {
  const { version } = JSON.parse(await fs.readFile(new URL('../../package.json', import.meta.url), 'utf8'));
  const settings = await fs.readFile(new URL('../assets/settings.js', import.meta.url), 'utf8');
  assert.match(settings, new RegExp(`<b>Papery ${version.replaceAll('.', '\\.')}</b>`));
});
