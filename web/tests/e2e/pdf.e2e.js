import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { PDFDocument, rgb } from 'pdf-lib';
import { startServer, startBrowser, loggedIn } from './helpers.js';
import { elements } from '../../shared/doc.js';

let srv, browser;
before(async () => { srv = await startServer(); browser = await startBrowser(); });
after(async () => { await browser.close(); srv.close(); });

const els = async id => elements((await srv.store.load('anna', id)).state);
async function until(check, ms = 15_000) { // generous: the test server rebuilds PDFs 0.3 s after every change
  const end = Date.now() + ms;
  for (;;) {
    const v = await check().catch(() => null);
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out');
    await new Promise(r => setTimeout(r, 150));
  }
}
const pagesOf = e => Object.values(e).filter(f => f.type === 'page');

// Lecture slides: three landscape pages with a big dark block, so their pixels are easy to find.
async function slides(n = 3) {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < n; i++) {
    const p = pdf.addPage([720, 405]);
    p.drawRectangle({ x: 40, y: 40, width: 640, height: 325, color: rgb(0.1, 0.2, 0.6) });
    p.drawText(`Slide ${i + 1}`, { x: 60, y: 300, size: 36, color: rgb(1, 1, 1) });
  }
  return Buffer.from(await pdf.save());
}
// Is the PDF page painted under the ink? (looks for the blue block in the middle of the page)
const painted = page => page.evaluate(() => {
  const c = document.querySelector('.page canvas.pdfbg');
  if (!c?.width) return false;
  const [r, g, b] = c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data;
  return b > 100 && r < 60;
});

test('import a PDF as a new notebook, write on it, export it; the PDF folder follows', async () => {
  const page = await loggedIn(browser, srv.url);
  // not a PDF: refused before anything is created
  await page.click('#newBtn');
  const [wrong] = await Promise.all([page.waitForEvent('filechooser'), page.click('#menu [data-act="importPdf"]')]);
  await wrong.setFiles({ name: 'notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from('just text') });
  await page.waitForSelector('.toast');
  assert.equal(Object.values(await els('library')).filter(f => f.type === 'notebook').length, 0);
  await page.click('#newBtn');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#menu [data-act="importPdf"]')]);
  await chooser.setFiles({ name: 'Lecture 05.pdf', mimeType: 'application/pdf', buffer: await slides() });
  await page.waitForURL(/editor\.html\?doc=[^&]+$/); // the import parameter is gone once the pages exist
  const id = new URL(page.url()).searchParams.get('doc');
  await page.waitForFunction(() => document.querySelectorAll('.page').length === 3);
  await until(() => painted(page));
  const e = await until(async () => { const x = await els(id); return pagesOf(x).length === 3 && x; });
  const p = pagesOf(e).sort((a, b) => (a.pos < b.pos ? -1 : 1));
  assert.deepEqual(p.map(x => x.pdfPage), [0, 1, 2]);
  assert.equal(Math.round(p[0].w), 254); // 720 pt
  assert.equal((await els('library'))[id].name, 'Lecture 05');

  // ink on the slide
  const box = await page.locator('.page').first().boundingBox();
  await page.mouse.move(box.x + 100, box.y + 100); await page.mouse.down();
  await page.mouse.move(box.x + 300, box.y + 150, { steps: 10 }); await page.mouse.up();
  await until(async () => Object.values(await els(id)).some(f => f.type === 'stroke'));

  // export: the whole notebook as a PDF, from the server
  await page.click('#shareBtn');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('.sheet .btn.primary')]);
  assert.equal(dl.suggestedFilename(), 'Lecture 05.pdf');
  const out = await PDFDocument.load(await fs.readFile(await dl.path()));
  assert.equal(out.getPageCount(), 3);
  // this page as a PNG
  await page.click('#shareBtn');
  await page.click('.sheet #exWhat [data-v="cur"]');
  await page.click('.sheet #exFmt [data-v="png"]');
  const [png] = await Promise.all([page.waitForEvent('download'), page.click('.sheet .btn.primary')]);
  assert.equal(png.suggestedFilename(), 'Lecture 05 - page 1.png');
  assert.equal((await fs.readFile(await png.path())).subarray(1, 4).toString(), 'PNG');

  // the PDF folder: written soon after the changes, renamed with the notebook
  const root = path.join(srv.data, 'users/anna/PDF');
  await until(() => fs.stat(path.join(root, 'Lecture 05.pdf')));
  await page.goto(srv.url);
  await page.click(`[data-more="${id}"]`);
  await page.click('#menu [data-act="rename"]');
  await page.fill('.sheet input[name="v"]', 'OS 05');
  await page.click('.sheet .btn.primary');
  await until(async () => (await fs.readdir(root)).join() === 'OS 05.pdf');
  assert.equal((await PDFDocument.load(await fs.readFile(path.join(root, 'OS 05.pdf')))).getPageCount(), 3);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('import a page range into an existing notebook, after the current page', async () => {
  const page = await loggedIn(browser, srv.url);
  await page.click('#newBtn');
  await page.click('[data-act="newNotebook"]');
  await page.fill('.sheet input[name="name"]', 'Mixed');
  await page.click('.sheet .btn.primary');
  await page.waitForSelector('.page canvas.ink');
  const id = new URL(page.url()).searchParams.get('doc');
  await page.click('#moreBtn');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#menu [data-act="importPdf"]')]);
  await chooser.setFiles({ name: 'slides.pdf', mimeType: 'application/pdf', buffer: await slides(5) });
  await page.click('.sheet #pdfRange [data-v="some"]');
  await page.fill('.sheet input[name="from"]', '2');
  await page.fill('.sheet input[name="to"]', '3');
  await page.click('.sheet .btn.primary');
  const e = await until(async () => { const x = await els(id); return pagesOf(x).length === 3 && x; });
  const order = pagesOf(e).sort((a, b) => (a.pos < b.pos ? -1 : 1)).map(p => p.pdfPage ?? 'paper');
  assert.deepEqual(order, ['paper', 1, 2]);
  // duplicating a slide keeps the slide
  await page.locator('.page').nth(1).scrollIntoViewIfNeeded();
  await page.evaluate(() => document.querySelectorAll('.page')[1].scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(300);
  await page.click('#moreBtn');
  await page.click('#menu [data-act="dupPage"]');
  const e2 = await until(async () => { const x = await els(id); return pagesOf(x).length === 4 && x; });
  assert.deepEqual(pagesOf(e2).sort((a, b) => (a.pos < b.pos ? -1 : 1)).map(p => p.pdfPage ?? 'paper'), ['paper', 1, 1, 2]);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('pinch zoom on slide 5 of 8 stays on slide 5, and only the pages zoom', async () => {
  const page = await loggedIn(browser, srv.url, { hasTouch: true });
  await page.click('#newBtn');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#menu [data-act="importPdf"]')]);
  await chooser.setFiles({ name: 'Long.pdf', mimeType: 'application/pdf', buffer: await slides(8) });
  await page.waitForFunction(() => document.querySelectorAll('.page').length === 8);
  await page.evaluate(() => document.querySelectorAll('.page')[4].scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(300);
  const fifth = () => page.evaluate(() => { const r = document.querySelectorAll('.page')[4].getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width }; });
  const before = await fifth();
  const toolbar = await page.locator('.ed-top').boundingBox();
  // two fingers on the middle of slide 5, moving apart: 200 px → 400 px
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, d) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: before.x - d / 2, y: before.y, id: 1 }, { x: before.x + d / 2, y: before.y, id: 2 }] });
  await touch('touchStart', 200);
  for (let d = 220; d <= 400; d += 20) await touch('touchMove', d);
  await touch('touchEnd');
  await page.waitForTimeout(400);
  assert.equal(await page.textContent('#zoomLbl'), '200%');
  const after = await fifth();
  assert.ok(Math.abs(after.w / before.w - 2) < 0.05, `slide 5 is twice as wide: ${after.w / before.w}`);
  assert.ok(Math.abs(after.x - before.x) < 3 && Math.abs(after.y - before.y) < 3, `the spot under the fingers stayed: ${JSON.stringify({ before, after })}`);
  assert.match(await page.textContent('#pgLbl'), /^5 \//);
  assert.deepEqual(await page.locator('.ed-top').boundingBox(), toolbar); // the app itself didn't zoom
  // back to 100 % (⌘0 / Ctrl+0; the zoom pill is hidden on touch screens) around the middle: still slide 5
  await page.keyboard.press('Control+0');
  assert.equal(await page.textContent('#zoomLbl'), '100%');
  assert.match(await page.textContent('#pgLbl'), /^5 \//);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('horizontal flow: one page at a time, swipe to turn, pinch zooms in only', async () => {
  const page = await loggedIn(browser, srv.url, { hasTouch: true });
  await page.click('#newBtn');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#menu [data-act="importPdf"]')]);
  await chooser.setFiles({ name: 'Swipe.pdf', mimeType: 'application/pdf', buffer: await slides(4) });
  await page.waitForFunction(() => document.querySelectorAll('.page').length === 4);
  await page.click('#moreBtn');
  await page.click('#flowSeg [data-v="h"]');
  await page.keyboard.press('Escape');
  // pages on screen (the neighbours wait just outside the view, ready to slide in)
  const shown = () => page.evaluate(() => [...document.querySelectorAll('.page')].filter(p => { const r = p.getBoundingClientRect(); return r.width > 0 && r.right > 1 && r.left < innerWidth - 1; }).length);
  await page.waitForFunction(() => document.querySelector('.page.cur')?.getBoundingClientRect().width > 0);
  assert.equal(await shown(), 1);
  assert.match(await page.textContent('#pgLbl'), /^1 \/ 4/);
  const cdp = await page.context().newCDPSession(page);
  const vp = page.viewportSize();
  const touchAt = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i + 1 })) });
  // one finger, right to left: next page
  await touchAt('touchStart', [[vp.width * 0.8, vp.height / 2]]);
  for (let x = 0.75; x >= 0.3; x -= 0.05) await touchAt('touchMove', [[vp.width * x, vp.height / 2]]);
  await touchAt('touchEnd', []);
  await page.waitForTimeout(600); // the slide to the next page takes up to 0.4 s
  assert.match(await page.textContent('#pgLbl'), /^2 \/ 4/);
  assert.equal(await shown(), 1);
  // pinching out at 100 % stays at 100 %: the page fits, nothing smaller
  const box = await page.locator('.page.cur').boundingBox(), c = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await touchAt('touchStart', [[c.x - 150, c.y], [c.x + 150, c.y]]);
  for (let d = 140; d >= 60; d -= 20) await touchAt('touchMove', [[c.x - d, c.y], [c.x + d, c.y]]);
  await touchAt('touchEnd', []);
  await page.waitForTimeout(300);
  assert.equal(await page.textContent('#zoomLbl'), '100%');
  // pinching in on a spot keeps that spot under the fingers
  const spot = { x: box.x + box.width * 0.3, y: box.y + box.height * 0.4 };
  await touchAt('touchStart', [[spot.x - 50, spot.y], [spot.x + 50, spot.y]]);
  for (let d = 60; d <= 150; d += 10) await touchAt('touchMove', [[spot.x - d, spot.y], [spot.x + d, spot.y]]);
  await touchAt('touchEnd', []);
  await page.waitForTimeout(300);
  assert.equal(await page.textContent('#zoomLbl'), '300%');
  const after = await page.locator('.page.cur').boundingBox();
  const fx = (spot.x - after.x) / after.width, fy = (spot.y - after.y) / after.height;
  assert.ok(Math.abs(fx - 0.3) < 0.01 && Math.abs(fy - 0.4) < 0.01, `same spot under the fingers: ${fx} ${fy}`);
  assert.match(await page.textContent('#pgLbl'), /^2 \/ 4/);
  assert.equal(await shown(), 1);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

// Where the point (x, y) on screen is on the page under it: [page index, fx, fy] (fractions of the page).
const spotOn = (page, x, y) => page.evaluate(([x, y]) => {
  const ps = [...document.querySelectorAll('.page')];
  for (let i = 0; i < ps.length; i++) {
    const r = ps[i].getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return [i, (x - r.left) / r.width, (y - r.top) / r.height, r.width];
  }
  return null;
}, [x, y]);

for (const flow of ['v', 'h']) {
  test(`${flow === 'v' ? 'vertical' : 'horizontal'} flow: the spot under the fingers never moves while pinching, near the edge too, and never below fit`, async () => {
    const page = await loggedIn(browser, srv.url, { hasTouch: true });
    await page.click('#newBtn');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#menu [data-act="importPdf"]')]);
    await chooser.setFiles({ name: 'Zoom.pdf', mimeType: 'application/pdf', buffer: await slides(6) });
    await page.waitForFunction(() => document.querySelectorAll('.page').length === 6);
    if (flow === 'h') { await page.click('#moreBtn'); await page.click('#flowSeg [data-v="h"]'); await page.keyboard.press('Escape'); }
    await page.evaluate(() => document.querySelectorAll('.page')[3].scrollIntoView({ block: 'center' }));
    if (flow === 'h') { await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight'); }
    await page.waitForTimeout(700);
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, c, d) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: c.x - d / 2, y: c.y, id: 1 }, { x: c.x + d / 2, y: c.y, id: 2 }] });
    const box = await page.locator('.page').nth(3).boundingBox();
    const fitW = box.width;
    const c = { x: box.x + box.width * 0.12, y: box.y + box.height * 0.45 }; // near the left edge of slide 4
    const start = await spotOn(page, c.x, c.y);
    assert.equal(start[0], 3);
    // in to about 400 %, a frame at a time: the same spot of slide 4 under the fingers every time
    await touch('touchStart', c, 60);
    for (let d = 70; d <= 240; d += 10) {
      await touch('touchMove', c, d);
      const now = await spotOn(page, c.x, c.y);
      assert.equal(now[0], 3, `still slide 4 at d=${d}`);
      assert.ok(Math.abs(now[1] - start[1]) < 0.004 && Math.abs(now[2] - start[2]) < 0.004, `same spot at d=${d}: ${now} vs ${start}`);
    }
    await touch('touchEnd', c, 0);
    await page.waitForTimeout(300);
    assert.equal(await page.textContent('#zoomLbl'), '400%');
    const after = await spotOn(page, c.x, c.y); // and after the fingers lift (and the canvases sharpened)
    assert.ok(Math.abs(after[1] - start[1]) < 0.004 && Math.abs(after[2] - start[2]) < 0.004, `same spot after: ${after} vs ${start}`);
    // all the way out and past it: never smaller than fit
    await touch('touchStart', c, 300);
    for (let d = 280; d >= 20; d -= 20) {
      await touch('touchMove', c, d);
      const w = (await page.locator('.page').nth(3).boundingBox()).width;
      assert.ok(w >= fitW - 0.5, `never below fit: ${w} < ${fitW}`);
    }
    await touch('touchEnd', c, 0);
    await page.waitForTimeout(300);
    assert.equal(await page.textContent('#zoomLbl'), '100%');
    assert.match(await page.textContent('#pgLbl'), /^4 \//);
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });
}

test('zoomed in, ink and the slide are drawn at full screen resolution', async () => {
  const page = await loggedIn(browser, srv.url, { deviceScaleFactor: 2 });
  await page.click('#newBtn');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#menu [data-act="importPdf"]')]);
  await chooser.setFiles({ name: 'Sharp.pdf', mimeType: 'application/pdf', buffer: await slides(2) });
  await page.waitForFunction(() => document.querySelectorAll('.page').length === 2);
  const box = await page.locator('.page').first().boundingBox();
  await page.mouse.move(box.x + 100, box.y + 100); await page.mouse.down();
  await page.mouse.move(box.x + 400, box.y + 200, { steps: 15 }); await page.mouse.up();
  for (let i = 0; i < 7; i++) await page.keyboard.press('Control+='); // ≈ 477 %
  await page.waitForTimeout(1200);
  const layers = await page.evaluate(() => {
    const p = document.querySelector('.page'), view = document.getElementById('scroll').getBoundingClientRect();
    return [...p.querySelectorAll('canvas.detail')].map(c => { const r = c.getBoundingClientRect(); return { px: c.width / r.width, coversView: r.left <= view.left + 1 && r.right >= view.right - 1 }; });
  });
  assert.equal(layers.length, 2, 'a sharp layer for the ink and one for the slide');
  for (const l of layers) {
    assert.ok(l.px > 1.9, `device pixels per screen pixel: ${l.px}`);
    assert.ok(l.coversView, 'covers what is on screen');
  }
  await page.screenshot({ path: process.env.PAPERY_SHOTS ? `${process.env.PAPERY_SHOTS}/sharp.png` : undefined, clip: { x: 0, y: 160, width: 1180, height: 660 } });
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('pages overview: thumbnails, jump to a page, move one, duplicate and delete a selection', async () => {
  const page = await loggedIn(browser, srv.url);
  await page.click('#newBtn');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#menu [data-act="importPdf"]')]);
  await chooser.setFiles({ name: 'Overview.pdf', mimeType: 'application/pdf', buffer: await slides(5) });
  await page.waitForFunction(() => document.querySelectorAll('.page').length === 5);
  const id = new URL(page.url()).searchParams.get('doc');
  const order = async () => pagesOf(await els(id)).sort((a, b) => (a.pos < b.pos ? -1 : 1)).map(p => p.pdfPage);
  await page.click('#pagesBtn');
  await page.waitForSelector('.overview .thumb[data-id]');
  assert.equal(await page.locator('.overview .thumb[data-id]').count(), 5);
  // thumbnails show the slides
  await until(() => page.evaluate(() => {
    const c = document.querySelectorAll('.overview .thumb canvas')[2];
    if (!c?.width) return false;
    const [r, , b] = c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data;
    return b > 100 && r < 60;
  }));
  // drag page 5 before page 2
  const five = await page.locator('.overview .thumb[data-id]').nth(4).boundingBox(), two = await page.locator('.overview .thumb[data-id]').nth(1).boundingBox();
  await page.mouse.move(five.x + five.width / 2, five.y + five.height / 3); await page.mouse.down();
  await page.mouse.move(two.x + 5, two.y + two.height / 3, { steps: 12 }); await page.mouse.up();
  await until(async () => (await order()).join() === '0,4,1,2,3');
  // select pages 1 and 2, duplicate them, then delete the copies
  await page.click('.overview [data-a="select"]');
  await page.locator('.overview .thumb[data-id]').nth(0).click();
  await page.locator('.overview .thumb[data-id]').nth(1).click();
  assert.match(await page.textContent('.overview .action-bar .count'), /2/);
  await page.click('.overview .action-bar [data-a="dup"]');
  await until(async () => (await order()).join() === '0,4,0,4,1,2,3');
  await page.locator('.overview .thumb[data-id]').nth(2).click();
  await page.locator('.overview .thumb[data-id]').nth(3).click();
  await page.click('.overview .action-bar [data-a="del"]');
  await until(async () => (await order()).join() === '0,4,1,2,3');
  // deleting ends select mode: a tap on page 4 goes there
  assert.equal(await page.getAttribute('.overview [data-a="select"]', 'aria-pressed'), 'false');
  await page.locator('.overview .thumb[data-id]').nth(3).click();
  await page.waitForSelector('.overview', { state: 'detached' });
  await page.waitForTimeout(400);
  assert.match(await page.textContent('#pgLbl'), /^4 \//);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

// Slides with a table of contents: "Intro" → slide 1, "Scheduling" → slide 3 (built by hand: pdf-lib has no outline API).
async function slidesWithToc() {
  const { PDFName, PDFString } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  for (let i = 0; i < 4; i++) pdf.addPage([720, 405]).drawRectangle({ x: 40, y: 40, width: 640, height: 325, color: rgb(0.1, 0.2, 0.6) });
  const ctx = pdf.context, outlines = ctx.nextRef(), refs = [ctx.nextRef(), ctx.nextRef()];
  const entry = (title, page, prev, next) => ctx.obj({ Title: PDFString.of(title), Parent: outlines, Dest: [pdf.getPage(page).ref, PDFName.of('Fit')], ...(prev ? { Prev: prev } : {}), ...(next ? { Next: next } : {}) });
  ctx.assign(refs[0], entry('Intro', 0, null, refs[1]));
  ctx.assign(refs[1], entry('Scheduling', 2, refs[0], null));
  ctx.assign(outlines, ctx.obj({ Type: 'Outlines', First: refs[0], Last: refs[1], Count: 2 }));
  pdf.catalog.set(PDFName.of('Outlines'), outlines);
  return Buffer.from(await pdf.save());
}

test('outline (from the PDF and your own), bookmarks, read-only', async () => {
  const page = await loggedIn(browser, srv.url);
  await page.click('#newBtn');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#menu [data-act="importPdf"]')]);
  await chooser.setFiles({ name: 'Toc.pdf', mimeType: 'application/pdf', buffer: await slidesWithToc() });
  await page.waitForFunction(() => document.querySelectorAll('.page').length === 4);
  const id = new URL(page.url()).searchParams.get('doc');
  await page.click('#outlineBtn');
  await page.waitForSelector('#side .side-row');
  assert.deepEqual(await page.locator('#side .side-row .side-title').allTextContents(), ['Intro', 'Scheduling']);
  assert.deepEqual(await page.locator('#side .side-row .side-pg').allTextContents(), ['1', '3']);
  await page.click('#side .side-row:nth-child(2) .side-title');
  await page.waitForFunction(() => document.getElementById('pgLbl').textContent.startsWith('3 /'));
  // your own entry for this page, named right away
  await page.click('#sideAdd');
  await page.waitForSelector('#side .side-title:focus'); // ready for typing (a quick test types faster than a person)
  await page.keyboard.type('Round robin');
  await page.keyboard.press('Enter');
  await until(async () => Object.values(await els(id)).some(f => f.type === 'outline' && f.title === 'Round robin'));
  assert.deepEqual(await page.locator('#side .side-row .side-title').allTextContents(), ['Intro', 'Scheduling', 'Round robin']);
  // a bookmark from the ⋯ menu: ribbon on the page, listed under Bookmarks
  await page.click('#moreBtn');
  await page.click('#menu [data-act="bm"]');
  await until(async () => pagesOf(await els(id)).some(p => p.bm));
  await page.click('#sideSeg [data-v="bm"]');
  assert.deepEqual(await page.locator('#side .side-row .side-title').allTextContents(), ['Page 3']);
  assert.equal(await page.locator('.page .bm-ribbon:not([hidden])').count(), 1);
  // read-only: the pen leaves nothing
  await page.click('#readBtn');
  assert.ok(await page.isVisible('#readChip'));
  const box = await page.locator('.page').nth(2).boundingBox();
  await page.mouse.move(box.x + 100, box.y + 100); await page.mouse.down();
  await page.mouse.move(box.x + 300, box.y + 150, { steps: 6 }); await page.mouse.up();
  await page.waitForTimeout(800);
  assert.equal(Object.values(await els(id)).filter(f => f.type === 'stroke').length, 0);
  // nor does pulling past the last page add one
  const count = pagesOf(await els(id)).length;
  await page.locator('#scroll').evaluate(s => { s.scrollTop = s.scrollHeight; });
  await page.mouse.move(box.x + 100, box.y + 100);
  await page.waitForTimeout(400);
  for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, 300); await page.waitForTimeout(30); }
  await page.waitForTimeout(800);
  assert.equal(pagesOf(await els(id)).length, count);
  await page.click('#readChip');
  assert.equal(await page.isVisible('#readChip'), false);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});
