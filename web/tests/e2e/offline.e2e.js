import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { PDFDocument, rgb } from 'pdf-lib';
import { startServer, startBrowser, loggedIn } from './helpers.js';
import { elements } from '../../shared/doc.js';

let srv, browser;
before(async () => { srv = await startServer(); browser = await startBrowser(); });
after(async () => { await browser.close(); srv.close(); });

const els = async id => elements((await srv.store.load('anna', id)).state);
async function until(check, ms = 8000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await check().catch(() => null);
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out');
    await new Promise(r => setTimeout(r, 100));
  }
}
// A plain red picture, w × h px.
function redPng(w = 120, h = 80) {
  const crc = buf => { let c = ~0; for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length); b.write(type, 4); data.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w); ihdr.writeUInt32BE(h, 4); ihdr.set([8, 2, 0, 0, 0], 8);
  const raw = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set([230, 20, 20], y * (1 + w * 3) + 1 + x * 3);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
// (on the page, or on the selection's own canvas while it's selected)
const redShown = page => page.evaluate(() => [...document.querySelectorAll('.page canvas, .float canvas')].some(c => {
  if (!c.width) return false;
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  for (let i = 0; i < d.length; i += 16) if (d[i] > 200 && d[i + 1] < 60 && d[i + 2] < 60 && d[i + 3] > 200) return true;
  return false;
}));
const strokes = e => Object.values(e).filter(f => f.type === 'stroke').length;
async function newNotebook(page, name) {
  await page.click('#newBtn');
  await page.click('[data-act="newNotebook"]');
  await page.fill('.sheet input[name="name"]', name);
  await page.click('.sheet .btn.primary');
  await page.waitForSelector('.page canvas.ink');
  return new URL(page.url()).searchParams.get('doc');
}
async function draw(page, y) {
  const box = await page.locator('.page').first().boundingBox();
  await page.mouse.move(box.x + 80, box.y + y); await page.mouse.down();
  await page.mouse.move(box.x + 380, box.y + y, { steps: 10 }); await page.mouse.up();
}
// Is there ink on the first page's canvas at page-relative height y (screen px)?
const inkAt = (page, y) => page.evaluate(y => {
  const c = document.querySelector('.page canvas.ink');
  if (!c?.width) return false;
  const yy = Math.round((y / c.clientHeight) * c.height);
  return [...c.getContext('2d').getImageData(0, yy - 4, c.width, 8).data].some((v, i) => i % 4 === 3 && v > 0);
}, y);

test('live: another device sees new ink and new folders within a second or two, no reload, no polling', async () => {
  const a = await loggedIn(browser, srv.url);
  const id = await newNotebook(a, 'Live');
  const b = await loggedIn(browser, srv.url);
  await b.goto(`${srv.url}editor.html?doc=${id}`);
  await b.waitForSelector('.page canvas.ink');
  await b.waitForTimeout(500); // its event stream is up
  const t0 = Date.now();
  await draw(a, 150);
  await b.waitForFunction(() => {
    const c = document.querySelector('.page canvas.ink'), x = c.getContext('2d'), y = Math.round((150 / c.clientHeight) * c.height);
    return [...x.getImageData(0, y - 4, c.width, 8).data].some((v, i) => i % 4 === 3 && v > 0);
  }, null, { timeout: 5000 }); // the poll would take 20 s
  assert.ok(Date.now() - t0 < 5000);
  // and the library of a third page
  const c = await loggedIn(browser, srv.url);
  await c.waitForTimeout(500);
  await a.goto(srv.url);
  await a.click('#newBtn'); await a.click('[data-act="newFolder"]');
  await a.fill('.sheet input[name="v"]', 'Arrived live');
  await a.click('.sheet .btn.primary');
  await c.waitForSelector('.folder b:text("Arrived live")', { timeout: 5000 });
  assert.deepEqual([...a.errors, ...b.errors, ...c.errors], []);
  for (const p of [a, b, c]) await p.context().close();
});

test('the server sends changes as events, only to the same account', async () => {
  const page = await loggedIn(browser, srv.url);
  await srv.users.add('berta', 'longenough');
  const other = await browser.newContext();
  const o = await other.newPage();
  await o.goto(`${srv.url}login.html`);
  await o.fill('#name', 'berta'); await o.fill('#password', 'longenough'); await o.click('#go');
  await o.waitForSelector('#side .brand');
  const heard = p => p.evaluate(() => new Promise(ok => {
    const es = new EventSource('api/events'), got = [];
    es.onmessage = e => got.push(JSON.parse(e.data));
    setTimeout(() => { es.close(); ok(got); }, 1500);
  }));
  const [mine, theirs] = await Promise.all([heard(page), heard(o), (async () => {
    await page.waitForTimeout(400);
    await page.evaluate(() => fetch('api/docs/library', { method: 'POST', headers: { 'X-Papery': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ ops: [{ c: 'evt', n: 1, t: '0000000zz.0000.evt', el: 'evtFolder', set: { type: 'folder', name: 'E', parent: '' } }] }) }));
  })()]);
  assert.ok(mine.some(m => m.doc === 'library' && m.seq > 0), JSON.stringify(mine));
  assert.deepEqual(theirs, []);
  assert.equal((await page.request.get(`${srv.url}api/events`, { headers: { Cookie: '' }, maxRedirects: 0 }).catch(() => ({ status: () => 0 }))).status() !== 200, true);
  await page.context().close(); await other.close();
});

test('offline: the app opens without a connection, notebooks and imported PDFs included, and writing goes up later', async () => {
  const page = await loggedIn(browser, srv.url);
  // a notebook with ink, and one made from a PDF
  const id = await newNotebook(page, 'Offline notes');
  await draw(page, 150);
  await until(async () => strokes(await els(id)) === 1);
  const pdf = await PDFDocument.create();
  pdf.addPage([720, 405]).drawRectangle({ x: 40, y: 40, width: 640, height: 325, color: rgb(0.1, 0.2, 0.6) });
  await page.goto(srv.url);
  await page.click('#newBtn');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#menu [data-act="importPdf"]')]);
  await chooser.setFiles({ name: 'Slides.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) });
  await page.waitForURL(/editor\.html\?doc=[^&]+$/);
  const pdfId = new URL(page.url()).searchParams.get('doc');
  await page.waitForSelector('.page canvas.pdfbg');

  // the service worker is in charge; the library keeps the recent notebooks (and their files)
  await page.goto(srv.url);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  assert.equal(await page.evaluate(() => !!navigator.serviceWorker.controller), true);
  await page.waitForTimeout(4500);

  await page.context().setOffline(true);
  await page.reload();
  await page.waitForSelector('.doc .name:text("Offline notes")');
  await page.waitForSelector('#saveState[data-s="offline"]');
  await page.goto(`${srv.url}editor.html?doc=${id}`);
  await page.waitForSelector('.page canvas.ink');
  await until(() => inkAt(page, 150));
  await draw(page, 300); // written offline
  // a picture added offline: kept on the device, shown after a reload, uploaded once back online
  await page.setInputFiles('#imgInput', { name: 'red.png', mimeType: 'image/png', buffer: redPng() });
  await until(() => redShown(page));
  await page.waitForTimeout(800); // (its change is queued)
  await page.reload();
  await page.waitForSelector('.page canvas.ink');
  await until(() => redShown(page));
  await page.goto(`${srv.url}editor.html?doc=${pdfId}`);
  await until(() => page.evaluate(() => {
    const c = document.querySelector('.page canvas.pdfbg');
    if (!c?.width) return false;
    const [r, , b] = c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data;
    return b > 100 && r < 60;
  }));

  // a PDF imported offline becomes a notebook at once, and goes up later
  await page.goto(srv.url);
  await page.waitForSelector('.doc .name:text("Offline notes")');
  await page.click('#newBtn');
  const [chooser2] = await Promise.all([page.waitForEvent('filechooser'), page.click('#menu [data-act="importPdf"]')]);
  await chooser2.setFiles({ name: 'Offline slides.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) });
  await page.waitForURL(/editor\.html\?doc=[^&]+$/);
  const offPdf = new URL(page.url()).searchParams.get('doc');
  await until(() => page.evaluate(() => {
    const c = document.querySelector('.page canvas.pdfbg');
    if (!c?.width) return false;
    const [r, , b] = c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data;
    return b > 100 && r < 60;
  }));

  await page.context().setOffline(false);
  const offPage = await until(async () => Object.values(await els(offPdf)).find(f => f.type === 'page' && f.pdf), 15_000);
  assert.ok(fs.existsSync(srv.store.assetPath('anna', offPdf, offPage.pdf)), 'the PDF reached the server');
  await page.goto(`${srv.url}editor.html?doc=${id}`);
  await until(async () => strokes(await els(id)) === 2, 15_000);
  const img = await until(async () => Object.values(await els(id)).find(f => f.type === 'image'));
  assert.ok(fs.existsSync(srv.store.assetPath('anna', id, img.src)), 'the picture reached the server');
  await page.waitForSelector('#pending.status-ok, #saveState[data-s="saved"]', { timeout: 10_000 });
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('logging out removes this account\'s notebooks from the device', async () => {
  const page = await loggedIn(browser, srv.url);
  const id = await newNotebook(page, 'Private');
  await draw(page, 150);
  await until(async () => strokes(await els(id)) === 1);
  await page.goto(`${srv.url}settings.html`);
  assert.ok((await page.evaluate(() => indexedDB.databases())).some(d => d.name === 'papery-anna'));
  // Everything uploaded first (the library's own changes too): otherwise logging out rightly asks first.
  await page.waitForSelector('#pending.status-ok');
  await page.click('#outBtn');
  await page.waitForURL(/login\.html/);
  assert.equal((await page.evaluate(() => indexedDB.databases())).some(d => d.name === 'papery-anna'), false);
  assert.equal(await page.evaluate(async () => (await caches.keys()).includes('papery-assets')), false);
  assert.equal(await page.evaluate(() => localStorage.getItem('papery-user')), null);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('a notebook left right after writing still uploads, from whatever page comes next', async () => {
  const page = await loggedIn(browser, srv.url);
  const id = await newNotebook(page, 'Left quickly');
  await onServerReady(id);
  // the server doesn't take this notebook's change while we're on its page…
  const block = r => (r.request().method() === 'POST' ? r.abort() : r.continue());
  await page.route(`**/api/docs/${id}`, block);
  await draw(page, 150);
  await page.waitForSelector('#saveState[data-s="offline"]');
  await page.unroute(`**/api/docs/${id}`, block);
  // …and we leave it right away, before it retries
  await page.goto(`${srv.url}settings.html`); // a page that doesn't open notebooks itself (the library would pre-load recent ones)
  await until(async () => strokes(await els(id)) === 1, 15_000);
  await page.waitForSelector('#pending.status-ok', { timeout: 10_000 }); // "everything is on the server"
  assert.deepEqual(page.errors, []);
  await page.context().close();
});
async function onServerReady(id) { await until(async () => Object.values(await els(id)).some(f => f.type === 'page')); }
