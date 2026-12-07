// Starts a real Papery server on a temp data dir and a headless Chromium for end-to-end tests.
// PAPERY_CHROMIUM can point at a local Chromium build; otherwise Playwright's own download is used.
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { createApp } from '../../../server/app.js';
import { readConfig } from '../../../server/config.js';
import { Users, Sessions, Throttle, KnownDevices } from '../../../server/auth.js';
import { Store } from '../../../server/store.js';
import { PdfTree } from '../../../server/pdftree.js';

export async function startServer() {
  const data = await fs.mkdtemp(path.join(os.tmpdir(), 'papery-e2e-'));
  const config = readConfig({ PAPERY_DATA: data });
  const users = new Users(data), store = new Store(data);
  await users.add('anna', 'longenough');
  const pdfs = new PdfTree(store, data, 300); // PDFs 0.3 s after a change instead of 30 s
  const server = http.createServer(createApp({ config, users, sessions: new Sessions(data, 30), store, throttle: new Throttle(), devices: new KnownDevices(data), pdfs }));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}/`, store, users, data, pdfs, close: () => { pdfs.close(); store.close(); server.close(); server.closeAllConnections(); } };
}

export async function startBrowser() {
  return chromium.launch({ executablePath: process.env.PAPERY_CHROMIUM || undefined });
}

// A logged-in page; collects page errors so tests can assert there were none.
export async function loggedIn(browser, url, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, ...opts });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', e => page.errors.push(e.message));
  await page.goto(url + 'login.html');
  await page.fill('#name', 'anna');
  await page.fill('#password', 'longenough');
  await page.click('#go');
  await page.waitForSelector('#side .brand');
  return page;
}
