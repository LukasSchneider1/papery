import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { startServer, startBrowser, loggedIn } from './helpers.js';
import { elements } from '../../shared/doc.js';
import { decode } from '../../assets/ink.js';

let srv, browser;
before(async () => { srv = await startServer(); browser = await startBrowser(); });
after(async () => { await browser.close(); srv.close(); });

const els = async id => elements((await srv.store.load('anna', id)).state);
// Waits until the server's copy of a document passes `check`.
async function onServer(id, check, ms = 5000) {
  const end = Date.now() + ms;
  for (;;) {
    const e = await els(id);
    if (check(e)) return e;
    if (Date.now() > end) throw new Error(`server never got the change: ${JSON.stringify(e).slice(0, 600)}`);
    await new Promise(r => setTimeout(r, 100));
  }
}
const of = (e, type) => Object.entries(e).filter(([, f]) => f.type === type);

// A fresh notebook, opened in the editor. Returns the page, the notebook id and the first page's box.
async function openNew(name, page) {
  page ||= await loggedIn(browser, srv.url);
  await page.goto(srv.url);
  await page.click('#newBtn');
  await page.click('[data-act="newNotebook"]');
  await page.fill('.sheet input[name="name"]', name);
  await page.click('.sheet .btn.primary');
  await page.waitForSelector('.page canvas.ink');
  const id = new URL(page.url()).searchParams.get('doc');
  await page.waitForTimeout(200);
  return { page, id, box: await page.locator('.page').first().boundingBox() };
}
const line = (x0, y0, x1, y1, n = 20) => Array.from({ length: n + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n]);
async function drag(page, box, pts, hold = 0) {
  await page.mouse.move(box.x + pts[0][0], box.y + pts[0][1]);
  await page.mouse.down();
  for (const [x, y] of pts.slice(1)) await page.mouse.move(box.x + x, box.y + y, { steps: 2 });
  if (hold) await page.waitForTimeout(hold);
  await page.mouse.up();
}

test('pen, marker, shapes and hold-to-shape land on the server; undo and redo', async () => {
  const { page, id, box } = await openNew('Strokes');
  await drag(page, box, line(60, 120, 400, 140));
  await page.keyboard.press('h');
  await drag(page, box, line(60, 200, 400, 200));
  await page.keyboard.press('s');
  await drag(page, box, line(100, 300, 300, 400));
  await page.keyboard.press('p');
  // a rough box, then the pen rests: it becomes a clean, closed outline
  await drag(page, box, [...line(80, 450, 300, 455), ...line(300, 455, 305, 600), ...line(305, 600, 82, 598), ...line(82, 598, 80, 450)], 800);
  let e = await onServer(id, x => of(x, 'stroke').length === 4);
  const strokes = of(e, 'stroke').map(([, f]) => f).sort((a, b) => (a.z < b.z ? -1 : 1));
  assert.deepEqual(strokes.map(f => f.tool), ['pen', 'marker', 'shape', 'pen']);
  assert.equal(strokes[0].style, 'fountain');
  assert.equal(strokes[3].closed, true);
  const pts = decode(strokes[0].pts);
  assert.ok(pts[0].x > 5 && pts[0].x < 15, 'points are page millimetres'); // 60 px of an 820 px wide A5 page ≈ 10.8 mm
  assert.equal(of(e, 'page').length, 1);

  await page.click('#undo');
  await page.click('#undo');
  e = await onServer(id, x => of(x, 'stroke').length === 2);
  await page.keyboard.press('Control+Shift+z');
  e = await onServer(id, x => of(x, 'stroke').length === 3);
  assert.equal(await page.isDisabled('#redo'), false);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('erasers: area cuts a stroke in two, stroke removes it whole, one undo brings it back', async () => {
  const { page, id, box } = await openNew('Erasing');
  await drag(page, box, line(60, 120, 500, 120));
  await drag(page, box, line(60, 300, 500, 300));
  await onServer(id, x => of(x, 'stroke').length === 2);
  await page.keyboard.press('e');
  await page.click('[data-erase="area"]');
  await drag(page, box, line(280, 60, 280, 180));
  let e = await onServer(id, x => of(x, 'stroke').length === 3);
  const pieces = of(e, 'stroke').map(([, f]) => decode(f.pts)).filter(p => p[0].y < 30);
  assert.equal(pieces.length, 2);
  await page.click('[data-erase="stroke"]');
  await drag(page, box, line(200, 280, 200, 320));
  e = await onServer(id, x => of(x, 'stroke').length === 2);
  await page.click('#undo');
  await onServer(id, x => of(x, 'stroke').length === 3);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('quick eraser: E and the eraser button go to the eraser and back to the tool before', async () => {
  const { page } = await openNew('Quick eraser');
  const tool = () => page.$eval('#ed', el => el.dataset.tool);
  await page.keyboard.press('h');
  await page.keyboard.press('e');
  assert.equal(await tool(), 'eraser');
  await page.keyboard.press('e');
  assert.equal(await tool(), 'marker');
  await page.keyboard.press('l');
  await page.click('#tools [data-tool="eraser"]');
  assert.equal(await tool(), 'eraser');
  await page.click('#tools [data-tool="eraser"]');
  assert.equal(await tool(), 'lasso');
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('pen side button erases whatever the tool; two fingers tap to undo, three to redo, a pinch does neither', async () => {
  const page = await loggedIn(browser, srv.url, { hasTouch: true });
  const { id, box } = await openNew('Pen and taps', page);
  const cdp = await page.context().newCDPSession(page);
  await drag(page, box, line(60, 120, 500, 120));
  await drag(page, box, line(60, 300, 500, 300));
  await onServer(id, x => of(x, 'stroke').length === 2);
  await page.click('#tools [data-tool="eraser"]');
  await page.click('[data-erase="stroke"]');
  await page.keyboard.press('p');

  // The pen with its side button held: erases, and the pen stays the tool.
  const pen = (type, [x, y], button = 'right', buttons = 2) =>
    cdp.send('Input.dispatchMouseEvent', { type, x: box.x + x, y: box.y + y, button, buttons, pointerType: 'pen', force: 0.5, clickCount: 1 });
  const pts = line(200, 280, 200, 320);
  await pen('mousePressed', pts[0]);
  for (const p of pts.slice(1)) await pen('mouseMoved', p, 'none');
  await pen('mouseReleased', pts.at(-1), 'right', 0);
  await onServer(id, x => of(x, 'stroke').length === 1);
  assert.equal(await page.$eval('#ed', el => el.dataset.tool), 'pen');

  const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], i) => ({ x: box.x + x, y: box.y + y, id: i })) });
  const tap = async n => {
    const at = Array.from({ length: n }, (_, i) => [300 + i * 60, 450]);
    await touch('touchStart', at);
    await touch('touchEnd', []);
  };
  await tap(2);
  await onServer(id, x => of(x, 'stroke').length === 2);
  await tap(3);
  await onServer(id, x => of(x, 'stroke').length === 1);
  await tap(2);
  await onServer(id, x => of(x, 'stroke').length === 2);
  // A pinch: the fingers move apart; nothing is undone.
  await touch('touchStart', [[300, 450], [360, 450]]);
  for (let d = 70; d <= 200; d += 10) await touch('touchMove', [[330 - d / 2, 450], [330 + d / 2, 450]]);
  await touch('touchEnd', []);
  await page.waitForTimeout(600);
  assert.equal(of(await els(id), 'stroke').length, 2);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('lasso: select, move, copy and paste, delete', async () => {
  const { page, id, box } = await openNew('Lasso');
  await drag(page, box, line(100, 150, 250, 150));
  await drag(page, box, line(100, 500, 250, 500)); // stays out of the loop
  await page.keyboard.press('l');
  await drag(page, box, [...line(60, 100, 300, 100), ...line(300, 100, 300, 200), ...line(300, 200, 60, 200), ...line(60, 200, 60, 100)]);
  await page.waitForSelector('.float');
  const before = JSON.stringify(await els(id)); // the server's state objects change in place: compare text
  const fl = await page.locator('.float').boundingBox();
  await page.mouse.move(fl.x + fl.width / 2, fl.y + fl.height / 2);
  await page.mouse.down();
  await page.mouse.move(fl.x + fl.width / 2 + 82, fl.y + fl.height / 2 + 164, { steps: 6 }); // 82 px ≈ 14.8 mm
  await page.mouse.up();
  const e = await onServer(id, x => JSON.stringify(x) !== before && of(x, 'stroke').some(([, f]) => decode(f.pts)[0].y > 50 && decode(f.pts)[0].y < 60));
  const moved = of(e, 'stroke').map(([, f]) => decode(f.pts)[0]).sort((a, b) => a.y - b.y)[0];
  assert.ok(Math.abs(moved.x - (100 + 82) * (148 / box.width)) < 1, `moved right: ${moved.x}`);
  // copy, then tap an empty spot with the lasso: pasted there
  await page.keyboard.press('Control+c');
  await page.mouse.click(box.x + 500, box.y + 400);
  await onServer(id, x => of(x, 'stroke').length === 3);
  await page.keyboard.press('Control+v'); // ⌘V / Ctrl+V pastes it once more, in the middle of the view
  await onServer(id, x => of(x, 'stroke').length === 4);
  await page.waitForTimeout(300);
  assert.equal(of(await els(id), 'stroke').length, 4); // exactly once
  await page.keyboard.press('Delete');
  await onServer(id, x => of(x, 'stroke').length === 3);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('text boxes: type, edit, survive a reload', async () => {
  const { page, id, box } = await openNew('Text');
  await page.keyboard.press('t');
  await page.mouse.click(box.x + 100, box.y + 300);
  await page.keyboard.type('First words');
  await page.mouse.click(box.x + 500, box.y + 600); // tapping elsewhere ends typing
  let e = await onServer(id, x => of(x, 'text').length === 1);
  const [tid, f] = of(e, 'text')[0];
  assert.equal(f.text, 'First words');
  assert.equal(f.font, 'sans');
  // tap to select, tap again to type
  const tb = page.locator(`.tbox[data-id="${tid}"]`);
  await tb.click();
  await tb.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' and more');
  await page.keyboard.press('Escape');
  e = await onServer(id, x => of(x, 'text')[0]?.[1].text === 'First words and more');
  // bigger text from the box's bar
  await tb.click();
  await page.click('.tbox [data-a="bigger"]');
  await onServer(id, x => of(x, 'text')[0][1].pt === 16);
  await page.reload();
  await page.waitForSelector(`.tbox[data-id="${tid}"]`);
  assert.equal(await page.textContent(`.tbox[data-id="${tid}"] .tb-text`), 'First words and more');
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('pages: add with a paper, duplicate, delete with undo; the library tracks edits', async () => {
  const { page, id, box } = await openNew('Pages');
  await drag(page, box, line(60, 120, 300, 120));
  await page.click('#moreBtn');
  await page.click('#menu [data-act="addPage"]');
  await page.click('.sheet .paper-opt[data-v="squared"]');
  await page.click('.sheet .btn.primary');
  let e = await onServer(id, x => of(x, 'page').length === 2);
  assert.deepEqual(of(e, 'page').map(([, p]) => p.paper).sort(), ['lined', 'squared']);
  await page.waitForFunction(() => document.querySelectorAll('.page').length === 2);
  await page.locator('.page').first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.click('#moreBtn');
  await page.click('#menu [data-act="dupPage"]');
  e = await onServer(id, x => of(x, 'page').length === 3 && of(x, 'stroke').length === 2);
  assert.equal(new Set(of(e, 'stroke').map(([, f]) => f.page)).size, 2); // the copy is on the new page
  assert.match(await page.textContent('#pgLbl'), /\/ 3/);
  await page.click('#moreBtn');
  await page.click('#menu [data-act="delPage"]');
  await onServer(id, x => of(x, 'page').length === 2 && of(x, 'stroke').length === 1); // its ink goes with it
  await page.click('.toast button'); // undo
  await onServer(id, x => of(x, 'page').length === 3 && of(x, 'stroke').length === 2);
  const lib = await els('library');
  assert.ok(lib[id].edited > lib[id].created && lib[id].opened > 0);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

// A 2×2 PNG, made here so the test needs no fixture file.
function png() {
  const crc = buf => { let c = ~0; for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length); b.write(type, 4); data.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
  const ihdr = Buffer.from([0, 0, 0, 2, 0, 0, 0, 2, 8, 2, 0, 0, 0]);
  const raw = Buffer.from([0, 255, 0, 0, 0, 255, 0, 0, 0, 0, 255, 255, 255, 0]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

test('images: inserted as an asset of the notebook, selected for moving', async () => {
  const { page, id } = await openNew('Images');
  await page.setInputFiles('#imgInput', { name: 'dot.png', mimeType: 'image/png', buffer: png() });
  const e = await onServer(id, x => of(x, 'image').length === 1);
  const img = of(e, 'image')[0][1];
  assert.match(img.src, /^[0-9a-f]{64}\.png$/);
  assert.ok(img.w > 0 && img.h > 0);
  await page.waitForSelector('.float');
  assert.equal(await page.getAttribute('#ed', 'data-tool'), 'lasso');
  const r = await page.request.get(`${srv.url}api/docs/${id}/assets/${img.src}`);
  assert.equal(r.status(), 200);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('offline strokes reach the server later; a second device sees them; duplicate copies the notebook', async () => {
  const { page: a, id, box } = await openNew('Offline');
  await onServer(id, x => of(x, 'page').length === 1);
  await a.context().setOffline(true);
  await drag(a, box, line(60, 120, 300, 120));
  await a.waitForSelector('#saveState[data-s="offline"]');
  await a.context().setOffline(false);
  await a.evaluate(() => dispatchEvent(new Event('online')));
  await onServer(id, x => of(x, 'stroke').length === 1, 15_000);

  const b = await loggedIn(browser, srv.url);
  await b.goto(`${srv.url}editor.html?doc=${id}`);
  await b.waitForSelector('.page canvas.ink');
  await drag(b, await b.locator('.page').first().boundingBox(), line(60, 300, 300, 300));
  await onServer(id, x => of(x, 'stroke').length === 2);
  // device A picks it up on its next pull and draws it
  await a.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await a.waitForFunction(() => {
    const c = document.querySelector('.page canvas.ink'), x = c.getContext('2d');
    const y = Math.round((300 / c.clientHeight) * c.height);
    return [...x.getImageData(0, y - 3, c.width, 6).data].some((v, i) => i % 4 === 3 && v > 0);
  }, null, { timeout: 10_000 });

  // duplicate from the library: a new notebook with the same strokes
  await b.goto(srv.url);
  await b.click(`[data-more="${id}"]`);
  await b.click('#menu [data-act="duplicate"]');
  const lib = await onServer('library', x => Object.values(x).some(f => f.name === 'Offline (copy)'));
  const copy = Object.entries(lib).find(([, f]) => f.name === 'Offline (copy)')[0];
  assert.equal(of(await els(copy), 'stroke').length, 2);
  assert.deepEqual([...a.errors, ...b.errors], []);
  await a.context().close();
  await b.context().close();
});

test('zoomed in, ink lands exactly under the pointer', async () => {
  const { page, id } = await openNew('Zoomed');
  await page.keyboard.press('Control+=');
  await page.keyboard.press('Control+=');
  await page.waitForTimeout(300);
  assert.equal(await page.textContent('#zoomLbl'), '156%');
  const box = await page.locator('.page').first().boundingBox();
  // a line from (300, 400) to (600, 400) on screen, wherever the page is now
  await page.mouse.move(300, 400); await page.mouse.down();
  await page.mouse.move(600, 400, { steps: 12 }); await page.mouse.up();
  const e = await onServer(id, x => of(x, 'stroke').length === 1);
  const pts = decode(of(e, 'stroke')[0][1].pts);
  const mm = x => ((x - box.x) / box.width) * 148;
  assert.ok(Math.abs(pts[0].x - mm(300)) < 0.5, `starts under the pointer: ${pts[0].x} vs ${mm(300)}`);
  assert.ok(Math.abs(pts.at(-1).x - mm(600)) < 0.5, `ends under the pointer: ${pts.at(-1).x} vs ${mm(600)}`);
  assert.ok(Math.abs(pts[0].y - ((400 - box.y) / box.height) * 210) < 0.5);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('links: a selection links to another page; a tap follows, the lasso removes', async () => {
  const { page, id, box } = await openNew('Links');
  await drag(page, box, line(100, 150, 250, 150));
  await page.click('#moreBtn'); await page.click('#menu [data-act="addPage"]'); await page.click('.sheet .btn.primary');
  await page.waitForFunction(() => document.querySelectorAll('.page').length === 2);
  await page.locator('.page').first().scrollIntoViewIfNeeded();
  await page.evaluate(() => document.getElementById('scroll').scrollTo(0, 0));
  await page.waitForTimeout(300);
  // lasso the stroke, link it to page 2
  await page.keyboard.press('l');
  await drag(page, box, [...line(80, 120, 280, 120), ...line(280, 120, 280, 180), ...line(280, 180, 80, 180), ...line(80, 180, 80, 120)]);
  await page.click('.float .sel-bar [data-a="link"]');
  await page.selectOption('.sheet select[name="page"]', { index: 1 });
  await page.click('.sheet .btn.primary');
  const e = await onServer(id, x => of(x, 'link').length === 1);
  const pages = of(e, 'page').map(([pid, p]) => [pid, p]).sort((a, b) => (a[1].pos < b[1].pos ? -1 : 1));
  assert.equal(of(e, 'link')[0][1].to, `page:${pages[1][0]}`);
  await page.waitForSelector('.plink');
  // a pen tap on it goes to page 2 (and leaves no dot)
  await page.keyboard.press('p');
  await page.mouse.click(box.x + 180, box.y + 150);
  await page.waitForFunction(() => document.getElementById('pgLbl').textContent.startsWith('2 /'), null, { timeout: 4000 });
  await page.waitForTimeout(700);
  assert.equal(of(await els(id), 'stroke').length, 1);
  // back on page 1, a lasso tap on the link offers to remove it
  await page.evaluate(() => document.getElementById('scroll').scrollTo(0, 0));
  await page.waitForTimeout(300);
  await page.keyboard.press('l');
  await page.mouse.click(box.x + 180, box.y + 150); // lasso tap on the link: open or remove
  await page.click('#menu [data-act="removeLink"]');
  await onServer(id, x => of(x, 'link').length === 0);
  // a page that goes takes its links along
  await page.keyboard.press('l');
  await drag(page, box, [...line(80, 120, 280, 120), ...line(280, 120, 280, 180), ...line(280, 180, 80, 180), ...line(80, 180, 80, 120)]);
  await page.click('.float .sel-bar [data-a="link"]');
  await page.selectOption('.sheet select[name="page"]', { index: 1 });
  await page.click('.sheet .btn.primary');
  await onServer(id, x => of(x, 'link').length === 1);
  await page.click('#moreBtn');
  await page.click('#menu [data-act="delPage"]');
  await onServer(id, x => of(x, 'page').length === 1 && of(x, 'link').length === 0);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('elements: save a selection with an image, insert it into another notebook', async () => {
  const { page, id, box } = await openNew('Source');
  await drag(page, box, line(100, 150, 250, 150));
  await page.setInputFiles('#imgInput', { name: 'dot.png', mimeType: 'image/png', buffer: png() });
  await page.waitForSelector('.float');
  await onServer(id, x => of(x, 'image').length === 1);
  // select both, keep them as an element
  await page.keyboard.press('Escape');
  await page.keyboard.press('l');
  await drag(page, box, [...line(20, 60, 700, 60), ...line(700, 60, 700, 600), ...line(700, 600, 20, 600), ...line(20, 600, 20, 60)]);
  await page.click('.float .sel-bar [data-a="elem"]');
  await page.waitForSelector('.toast');
  const saved = await onServer('elements', x => Object.values(x).some(e => e.type === 'element'));
  const el = Object.values(saved).find(e => e.type === 'element');
  assert.deepEqual(el.items.map(f => f.type).sort(), ['image', 'stroke']);
  const fs = await import('node:fs/promises');
  assert.ok(await fs.stat(srv.store.assetPath('anna', 'elements', el.items.find(f => f.type === 'image').src)), 'the image was copied into the elements');
  // another notebook: image button → the element → pasted, image file included
  const other = await openNew('Target', page);
  let picker = false;
  page.once('filechooser', () => { picker = true; });
  await page.click('#tools [data-image]');
  await page.waitForTimeout(500);
  assert.equal(picker, false, 'the image button opens the popover, not the file picker too');
  await page.waitForSelector('#pop-insert.open .el-tile');
  await page.click('#pop-insert .el-tile');
  const e = await onServer(other.id, x => of(x, 'stroke').length === 1 && of(x, 'image').length === 1);
  const src = of(e, 'image')[0][1].src;
  assert.equal((await page.request.get(`${srv.url}api/docs/${other.id}/assets/${src}`)).status(), 200);
  // and it can be removed from the collection
  await page.click('#tools [data-image]');
  await page.click('#pop-insert .el-tile .el-x');
  await onServer('elements', x => !Object.values(x).some(f => f.type === 'element'));
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('tabs: opened notebooks stay as tabs; switch, open a recent one, close', async () => {
  const { page, id: a } = await openNew('Tab A');
  const { id: b } = await openNew('Tab B', page);
  const names = () => page.locator('#tabs .tab .tab-name').allTextContents();
  assert.deepEqual(await names(), ['Tab A', 'Tab B']);
  assert.equal(await page.getAttribute('#tabs .tab[aria-selected="true"] .tab-name', 'id'), 'title');
  // switch to A
  await page.click('#tabs a.tab');
  await page.waitForURL(new RegExp(`doc=${a}`));
  await page.waitForSelector('.page canvas.ink');
  assert.deepEqual(await names(), ['Tab A', 'Tab B']);
  // close B (not the open one): just gone
  await page.click(`#tabs [data-close="${b}"]`);
  assert.deepEqual(await names(), ['Tab A']);
  // + offers it again among the recent ones
  await page.click('#tabAdd');
  await page.click('#menu a:has-text("Tab B")');
  await page.waitForURL(new RegExp(`doc=${b}`));
  await page.waitForSelector('.page canvas.ink');
  assert.deepEqual(await names(), ['Tab A', 'Tab B']);
  // closing the open tab goes to its neighbour
  await page.click(`#tabs [data-close="${b}"]`);
  await page.waitForURL(new RegExp(`doc=${a}`));
  await page.waitForSelector('.page canvas.ink');
  assert.deepEqual(await names(), ['Tab A']);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('split view: a second notebook on the right, driven by the main toolbar', async () => {
  const { id: right } = await (async () => { const r = await openNew('Right side'); await r.page.context().close(); return r; })();
  const { page, id: left } = await openNew('Left side');
  await page.click('#splitBtn');
  await page.click(`#menu [data-act="split"][data-id="${right}"]`);
  const frame = page.frameLocator('#pane2 iframe');
  await frame.locator('.page canvas.ink').first().waitFor();
  assert.equal(await page.locator('#pane2 iframe').count(), 1);
  // the right half has no bar of its own
  assert.equal(await frame.locator('.ed-top').isVisible(), false);
  // marker chosen in the main toolbar: the right half draws with it
  await page.keyboard.press('h');
  await page.waitForTimeout(300);
  const fr = await page.locator('#pane2 iframe').boundingBox(), pb = await frame.locator('.page').first().boundingBox();
  await page.mouse.move(pb.x + 40, pb.y + 120); await page.mouse.down();
  await page.mouse.move(pb.x + 200, pb.y + 120, { steps: 8 }); await page.mouse.up();
  const e = await onServer(right, x => of(x, 'stroke').length === 1);
  assert.equal(of(e, 'stroke')[0][1].tool, 'marker');
  assert.ok(pb.x >= fr.x, 'drawn in the right half');
  // undo in the main toolbar undoes over there
  await page.waitForFunction(() => !document.getElementById('undo').disabled);
  await page.click('#undo');
  await onServer(right, x => of(x, 'stroke').length === 0);
  assert.equal(of(await els(left), 'stroke').length, 0);
  // copied on the left, pasted on the right: both halves share the clipboard
  await page.keyboard.press('p');
  const lp = await page.locator('.page').first().boundingBox();
  await drag(page, lp, line(60, 150, 160, 150));
  await onServer(left, x => of(x, 'stroke').length === 1);
  await page.keyboard.press('l');
  await drag(page, lp, [...line(40, 120, 190, 120), ...line(190, 120, 190, 180), ...line(190, 180, 40, 180), ...line(40, 180, 40, 120)]);
  await page.waitForSelector('.float');
  await page.keyboard.press('Control+c');
  await page.mouse.click(pb.x + 120, pb.y + 300); // a tap with the lasso on an empty spot of the right page
  await onServer(right, x => of(x, 'stroke').length === 1);
  assert.equal(of(await els(left), 'stroke').length, 1);
  await page.keyboard.press('p');
  // the ⋯ menu's page actions go to the half written in last: rotate turns the right page, not the left
  await page.click('#moreBtn');
  assert.ok((await page.locator('#menu .menu-label').allTextContents()).includes('Right side'), 'the menu says which notebook');
  await page.click('#menu [data-act="rotPage"]');
  await onServer(right, x => of(x, 'page')[0]?.[1].rot === 90);
  assert.ok(!of(await els(left), 'page')[0][1].rot);
  // back on the left half: the left page turns
  const lb = await page.locator('.page').first().boundingBox();
  await page.mouse.click(lb.x + 30, lb.y + 30);
  await page.click('#moreBtn');
  await page.click('#menu [data-act="rotPage"]');
  await onServer(left, x => of(x, 'page')[0]?.[1].rot === 90);
  assert.equal(of(await els(right), 'page')[0][1].rot, 90, 'the right one only once');
  // remembered when the editor opens again; closed from the menu
  await page.reload();
  await page.frameLocator('#pane2 iframe').locator('.page canvas.ink').first().waitFor();
  await page.click('#splitBtn');
  await page.click('#menu [data-act="unsplit"]');
  assert.equal(await page.isVisible('#pane2'), false);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

// A w × h PNG: left half red, right half blue.
function bigPng(w, h, px = x => (x < w / 2 ? [220, 30, 30] : [30, 30, 220])) {
  const crc = buf => { let c = ~0; for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length); b.write(type, 4); data.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w); ihdr.writeUInt32BE(h, 4); ihdr.set([8, 2, 0, 0, 0], 8);
  const raw = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(px(x, y), y * (1 + w * 3) + 1 + x * 3);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

test('crop: an image shows only the part kept, can be widened again, and undo brings it back', async () => {
  const { page, id } = await openNew('Crop');
  await page.setInputFiles('#imgInput', { name: 'two.png', mimeType: 'image/png', buffer: bigPng(400, 200) });
  let e = await onServer(id, x => of(x, 'image').length === 1);
  const [imgId, live] = of(e, 'image')[0], img = { ...live }; // (the server's objects change in place)
  await page.click('.float [data-a="crop"]');
  await page.waitForSelector('.float.cropping .crop');
  // the right edge to the middle: only the red half stays
  const h = await page.locator('.crop .ch[data-h="r"]').boundingBox(), fr = await page.locator('.float').boundingBox();
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down();
  await page.mouse.move(fr.x + fr.width / 2, h.y + h.height / 2, { steps: 6 });
  await page.mouse.up();
  await page.click('.float [data-a="cropDone"]');
  e = await onServer(id, x => Array.isArray(x[imgId].crop));
  const c = e[imgId];
  assert.ok(Math.abs(c.crop[2] - 0.5) < 0.03 && c.crop[0] === 0, JSON.stringify(c.crop));
  assert.ok(Math.abs(c.w - img.w / 2) < img.w * 0.03 && Math.abs(c.x - img.x) < 1e-6 && Math.abs(c.h - img.h) < 1e-6, JSON.stringify({ c, img }));
  // the page shows red where the image is, and no blue
  await page.waitForSelector('.float:not(.cropping)');
  const colours = await page.evaluate(([x, y, w, hh]) => {
    const node = document.querySelector('.page'), cv = document.querySelector('.float canvas'), ctx = cv.getContext('2d');
    const d = ctx.getImageData(0, 0, cv.width, cv.height).data; let red = 0, blue = 0;
    for (let i = 0; i < d.length; i += 4) { if (d[i] > 180 && d[i + 2] < 80) red++; if (d[i + 2] > 180 && d[i] < 80) blue++; }
    return { red, blue, node: !!node };
  }, [c.x, c.y, c.w, c.h]);
  assert.ok(colours.red > 0 && colours.blue === 0, JSON.stringify(colours));
  // crop again: the whole picture comes back to choose from
  await page.click('.float [data-a="crop"]');
  const full = await page.locator('.float').boundingBox(), kept = await page.locator('.crop').boundingBox();
  assert.ok(Math.abs(kept.width - full.width / 2) < 4, `${kept.width} of ${full.width}`);
  await page.click('.float [data-a="cropCancel"]');
  await page.click('#undo');
  e = await onServer(id, x => x[imgId].crop == null);
  assert.equal(e[imgId].w, img.w);
  // the server's PDF has it too
  const pdf = await page.request.get(`${srv.url}api/docs/${id}/pdf`);
  assert.equal(pdf.status(), 200);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('circle to select: a pen loop around ink, then a tap inside, selects it; the loop leaves no trace', async () => {
  const { page, id, box } = await openNew('Circle');
  await drag(page, box, line(150, 200, 250, 210));
  await onServer(id, x => of(x, 'stroke').length === 1);
  // a loop around it with the pen
  const loop = Array.from({ length: 41 }, (_, i) => [200 + 110 * Math.cos((i / 40) * 2 * Math.PI), 205 + 60 * Math.sin((i / 40) * 2 * Math.PI)]);
  await drag(page, box, loop);
  await page.waitForSelector('.loop-hint');
  await onServer(id, x => of(x, 'stroke').length === 2);
  await page.mouse.click(box.x + 200, box.y + 240);
  await page.waitForSelector('.float');
  const e = await onServer(id, x => of(x, 'stroke').length === 1);
  assert.equal(of(e, 'stroke').length, 1, 'the loop is gone, the ink stays');
  assert.equal(await page.getAttribute('#ed', 'data-tool'), 'pen', 'still the pen');
  // moving the selection moves the ink
  const f = await page.locator('.float').boundingBox();
  await page.mouse.move(f.x + f.width / 2, f.y + f.height / 2); await page.mouse.down();
  await page.mouse.move(f.x + f.width / 2 + 60, f.y + f.height / 2 + 80, { steps: 6 }); await page.mouse.up();
  const moved = await onServer(id, x => of(x, 'stroke').some(([, s]) => decode(s.pts)[0].y > 50));
  assert.ok(moved);
  // one undo takes the move back, the next one the ink: the loop isn't in the history
  await page.click('#undo');
  await page.click('#undo');
  await onServer(id, x => of(x, 'stroke').length === 0);
  // a loop around nothing is just ink
  await drag(page, box, loop.map(([x, y]) => [x, y + 250]));
  await page.waitForTimeout(400);
  assert.equal(await page.locator('.loop-hint').count(), 0);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('scan: the corners start on the sheet found in the photo', async () => {
  const { page } = await openNew('Find the sheet');
  await page.evaluate(() => { document.documentElement.dataset.input = 'touch'; });
  await page.click('#moreBtn');
  await page.click('#menu [data-act="addPage"]');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.sheet [data-src="scan"]')]);
  // a white sheet from (100, 60) to (300, 260) on a dark desk, 400 × 320 px
  await chooser.setFiles({ name: 'desk.png', mimeType: 'image/png', buffer: bigPng(400, 320, (x, y) => (x >= 100 && x < 300 && y >= 60 && y < 260 ? [235, 235, 230] : [60, 55, 50])) });
  await page.waitForSelector('.sheet.scan .scan-stage canvas');
  const corners = await page.evaluate(() => [...document.querySelectorAll('.scan-stage .sc')].map(h => [parseFloat(h.style.left) * 4, parseFloat(h.style.top) * 3.2]));
  [[100, 60], [300, 60], [300, 260], [100, 260]].forEach(([x, y], i) => assert.ok(Math.hypot(corners[i][0] - x, corners[i][1] - y) < 6, `corner ${i}: ${corners[i]}`));
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('pages from a picture and from a scan: the picture fills the page, under the ink', async () => {
  const { page, id } = await openNew('Scans');
  await page.evaluate(() => { document.documentElement.dataset.input = 'touch'; }); // scan and camera are offered on tablets
  await page.click('#moreBtn');
  await page.click('#menu [data-act="addPage"]');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.sheet [data-src="image"]')]);
  await chooser.setFiles({ name: 'wide.png', mimeType: 'image/png', buffer: bigPng(400, 200) });
  let e = await onServer(id, x => of(x, 'page').some(([, p]) => p.img));
  const pic = of(e, 'page').find(([, p]) => p.img)[1];
  assert.ok(Math.abs(pic.w / pic.h - 2) < 0.01, `${pic.w} × ${pic.h}`);

  // a scan: the corners onto the sheet, then a straight page
  await page.click('#moreBtn');
  await page.click('#menu [data-act="addPage"]');
  const [chooser2] = await Promise.all([page.waitForEvent('filechooser'), page.click('.sheet [data-src="scan"]')]);
  assert.equal(await page.evaluate(() => document.querySelector('input[type=file][capture]')?.getAttribute('capture')), 'environment');
  await chooser2.setFiles({ name: 'photo.png', mimeType: 'image/png', buffer: bigPng(300, 400) });
  await page.waitForSelector('.sheet.scan .scan-stage canvas');
  const st = await page.locator('.scan-stage').boundingBox(), c = await page.locator('.scan-stage .sc[data-i="2"]').boundingBox();
  await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2); await page.mouse.down();
  await page.mouse.move(st.x + st.width, st.y + st.height, { steps: 4 }); await page.mouse.up(); // bottom right corner to the photo's corner
  await page.click('.sheet.scan .btn.primary');
  e = await onServer(id, x => of(x, 'page').filter(([, p]) => p.img).length === 2);
  const scans = of(e, 'page').filter(([, p]) => p.img).map(([, p]) => p);
  assert.ok(scans.every(p => p.paper === 'blank'));
  assert.equal(new Set(scans.map(p => p.img)).size, 2);
  const s2 = scans.find(p => p.h > p.w);
  assert.ok(s2, 'the scan is portrait, like the sheet');
  const asset = await page.request.get(`${srv.url}api/docs/${id}/assets/${s2.img}`);
  assert.equal(asset.headers()['content-type'], 'image/jpeg');
  // it's drawn on the page and in the PDF
  await page.waitForFunction(() => [...document.querySelectorAll('.page canvas.ink')].some(cv => {
    if (!cv.width) return false;
    const d = cv.getContext('2d').getImageData(cv.width / 2, cv.height / 2, 1, 1).data;
    return d[3] > 200;
  }), null, { timeout: 8000 });
  const pdf = await page.request.get(`${srv.url}api/docs/${id}/pdf`);
  assert.equal(pdf.status(), 200);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('rotate page: portrait becomes landscape with its ink and pictures; undo turns it back', async () => {
  const { page, id, box } = await openNew('Turn');
  await drag(page, box, line(40, 60, 200, 60));
  await page.setInputFiles('#imgInput', { name: 'dot.png', mimeType: 'image/png', buffer: png() });
  let e = structuredClone(await onServer(id, x => of(x, 'stroke').length === 1 && of(x, 'image').length === 1)); // (the store's live objects change)
  const [[pid, before]] = of(e, 'page'), [[, stroke]] = of(e, 'stroke'), [[, img]] = of(e, 'image');
  await page.click('#moreBtn');
  await page.click('#menu [data-act="rotPage"]');
  e = await onServer(id, x => x[pid].rot === 90);
  assert.deepEqual([e[pid].w, e[pid].h], [before.h, before.w]);
  const [a, b] = [decode(stroke.pts)[0], decode(of(e, 'stroke')[0][1].pts)[0]];
  assert.ok(Math.abs(b.x - (before.h - a.y)) < 0.02 && Math.abs(b.y - a.x) < 0.02, 'the ink turned with the page');
  const turned = of(e, 'image')[0][1];
  assert.notEqual(turned.src, img.src, 'the picture is a turned copy');
  assert.ok(Math.abs(turned.w - img.h) < 1e-6 && Math.abs(turned.h - img.w) < 1e-6);
  assert.equal((await page.request.get(`${srv.url}api/docs/${id}/assets/${turned.src}`)).status(), 200);
  const shown = await page.locator('.page').first().boundingBox();
  assert.ok(shown.width > shown.height, 'shown in landscape');
  await page.click('#undo');
  e = await onServer(id, x => !x[pid].rot && x[pid].w === before.w);
  assert.equal(of(e, 'image')[0][1].src, img.src);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('drop: a picture from another app lands where it is dropped; a PDF adds its pages after that page', async () => {
  const { page, id, box } = await openNew('Drop');
  const { PDFDocument } = await import('pdf-lib');
  const src = await PDFDocument.create();
  src.addPage([300, 400]); src.addPage([300, 400]);
  const drop = async (name, type, bytes, x, y) => page.evaluate(async ({ name, type, b64, x, y }) => {
    const dt = new DataTransfer();
    dt.items.add(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], name, { type }));
    const at = { clientX: x, clientY: y, dataTransfer: dt, bubbles: true, cancelable: true };
    const el = document.elementFromPoint(x, y);
    el.dispatchEvent(new DragEvent('dragover', at));
    el.dispatchEvent(new DragEvent('drop', at));
  }, { name, type, b64: Buffer.from(bytes).toString('base64'), x, y });
  await drop('dot.png', 'image/png', png(), box.x + box.width * 0.25, box.y + box.height * 0.5);
  let e = await onServer(id, x => of(x, 'image').length === 1);
  const [[, pg]] = of(e, 'page'), img = of(e, 'image')[0][1];
  assert.ok(Math.abs(img.x + img.w / 2 - pg.w * 0.25) < 1 && Math.abs(img.y + img.h / 2 - pg.h * 0.5) < 1, 'centred where it was dropped');
  await drop('two.pdf', 'application/pdf', await src.save(), box.x + 50, box.y + 50);
  await page.click('.sheet .btn.primary');
  e = await onServer(id, x => of(x, 'page').length === 3);
  assert.equal(of(e, 'page').filter(([, p]) => p.pdf).length, 2);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('trashed on another device while open: told so, with a way back', async () => {
  const { page, id } = await openNew('Shared');
  await onServer('library', x => x[id]?.opened > 0);
  const other = await loggedIn(browser, srv.url); // a second device
  await other.click(`[data-more="${id}"]`);
  await other.click('.menu.open [data-act="trash"]');
  await onServer('library', x => x[id].trashed > 0);
  await page.waitForSelector('.toast button', { timeout: 10000 });
  await page.click('.toast button'); // restore
  await onServer('library', x => !x[id].trashed);
  assert.deepEqual(page.errors, []);
  await other.context().close();
  await page.context().close();
});

test('deleted for good on another device while open: a message, and nothing breaks as sync goes on', async () => {
  const { page, id, box } = await openNew('Doomed');
  await drag(page, box, line(80, 80, 220, 120));
  await onServer(id, e => of(e, 'stroke').length === 1);
  const other = await loggedIn(browser, srv.url);
  await other.click(`[data-more="${id}"]`);
  await other.click('.menu.open [data-act="trash"]');
  await other.click('#side a[href="#/trash"]');
  await other.click(`[data-act="purge"][data-id="${id}"]`);
  await other.click('.sheet .btn.danger-fill');
  await page.waitForSelector('.ed-gone', { timeout: 10000 });
  // the save state, the library and the notebook keep reporting: their elements are still there to update
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForTimeout(1500);
  assert.ok(await page.isVisible('.ed-gone h2'));
  assert.equal(await page.isVisible('#pages'), false);
  assert.deepEqual(page.errors, []);
  await other.context().close();
  await page.context().close();
});
