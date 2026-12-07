import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, startBrowser, loggedIn } from './helpers.js';
import { elements } from '../../shared/doc.js';

let srv, browser;
before(async () => { srv = await startServer(); browser = await startBrowser(); });
after(async () => { await browser.close(); srv.close(); });

const serverEls = async () => elements((await srv.store.load('anna', 'library')).state);
const saved = page => page.waitForSelector('#saveState[data-s="saved"]');
// Waits until the server's copy of the library passes `check` (changes reach it ~0.5 s after they're made).
async function onServer(check, ms = 5000) {
  const end = Date.now() + ms;
  for (;;) {
    const e = await serverEls();
    if (check(e)) return e;
    if (Date.now() > end) throw new Error('server never got the change: ' + JSON.stringify(e).slice(0, 400));
    await new Promise(r => setTimeout(r, 100));
  }
}

test('first run shows the empty desk', async () => {
  const page = await loggedIn(browser, srv.url);
  await page.waitForSelector('.empty h2');
  assert.match(await page.textContent('.empty h2'), /desk is clear|Schreibtisch/);
  await page.context().close();
});

test('folders and notebooks: create, rename, move, favourite, trash, restore, delete', async () => {
  const page = await loggedIn(browser, srv.url, { locale: 'en-US' });
  // new folder from the sidebar
  await page.click('[data-act="newFolder"]');
  await page.fill('.sheet input[name="v"]', 'Semester 3');
  await page.click('.sheet .btn.primary');
  await page.waitForSelector('.folder b:text("Semester 3")');
  await page.click('.folder:has(b:text("Semester 3")) .hit');
  await page.waitForSelector('#title:text("Semester 3")');

  // new notebook in that folder, with a custom size
  await page.click('#newBtn');
  await page.click('.menu.open [data-act="newNotebook"]');
  await page.fill('.sheet input[name="name"]', 'Algorithms');
  await page.click('#nbPaper [data-v="squared"]');
  await page.click('#nbSize [data-v="Custom"]');
  await page.fill('.sheet input[name="cw"]', '5000');
  await page.locator('.sheet input[name="cw"]').blur();
  assert.equal(await page.inputValue('.sheet input[name="cw"]'), '2000'); // clamped
  await page.click('.sheet .btn.primary');
  await page.waitForURL(/editor\.html\?doc=/);
  await page.waitForSelector('#title:text("Algorithms")');
  await page.goBack();
  await page.waitForSelector('.doc .name:text("Algorithms")');
  let e = await onServer(x => Object.values(x).some(v => v.name === 'Algorithms' && v.opened));
  const folderId = Object.keys(e).find(k => e[k].name === 'Semester 3');
  const nbId = Object.keys(e).find(k => e[k].name === 'Algorithms');
  assert.equal(e[nbId].parent, folderId);
  assert.equal(e[nbId].paper, 'squared');
  assert.deepEqual(e[nbId].size, [2000, 300]);
  assert.ok(e[nbId].opened > 0);

  // rename, favourite
  await page.click(`[data-more="${nbId}"]`);
  await page.click('.menu.open [data-act="rename"]');
  await page.fill('.sheet input[name="v"]', '<b>Algo</b> & DS');
  await page.click('.sheet .btn.primary');
  await page.waitForSelector('.doc .name:text("<b>Algo</b> & DS")'); // shown as text, not HTML
  await page.click(`[data-more="${nbId}"]`);
  await page.click('.menu.open [data-act="fav"]');
  await page.click('#side a[href="#/favourites"]');
  await page.waitForSelector('.doc .name:text("<b>Algo</b> & DS")');

  // move to the top level
  await page.click(`[data-more="${nbId}"]`);
  await page.click('.menu.open [data-act="move"]');
  await page.click('.mrow[data-id=""]');
  await page.click('.sheet .btn.primary');
  await onServer(x => x[nbId].parent === '');

  // trash the folder, undo, trash again, then restore from the trash view
  await page.click('#side a[href="#/"]');
  await page.click(`[data-more="${folderId}"]`);
  await page.click('.menu.open [data-act="trash"]');
  await page.click('.toast button');
  await page.waitForSelector('.folder b:text("Semester 3")');
  await page.click(`[data-more="${folderId}"]`);
  await page.click('.menu.open [data-act="trash"]');
  await page.click('#side a[href="#/trash"]');
  await page.click(`[data-act="restore"][data-id="${folderId}"]`);
  await page.waitForSelector('.empty h2');

  // search
  await page.fill('#q', 'algo');
  await page.waitForSelector('.row mark:text("Algo")');

  // delete for good
  await page.fill('#q', '');
  await page.click(`[data-more="${nbId}"]`);
  await page.click('.menu.open [data-act="trash"]');
  await page.click('#side a[href="#/trash"]');
  await page.click(`[data-act="purge"][data-id="${nbId}"]`);
  await page.click('.sheet .btn.danger-fill');
  await page.waitForSelector('.empty h2');
  await onServer(x => x[nbId] === undefined);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('a second device sees changes, and offline changes upload when back online', async () => {
  const a = await loggedIn(browser, srv.url);
  const b = await loggedIn(browser, srv.url);
  await a.context().setOffline(true);
  await a.click('[data-act="newFolder"]');
  await a.fill('.sheet input[name="v"]', 'Written offline');
  await a.click('.sheet .btn.primary');
  await a.waitForSelector('#saveState[data-s="offline"]');
  assert.match(await a.textContent('#saveState'), /1/);
  await a.reload().catch(() => {}); // offline reload fails: the change must still be in IndexedDB
  await a.context().setOffline(false);
  await a.goto(srv.url);
  await a.waitForSelector('.folder b:text("Written offline")');
  await saved(a);
  // device B picks it up on its next pull (focus/visibility or the 20 s poll); nudge with a visibility change
  await b.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await b.waitForSelector('.folder b:text("Written offline")', { timeout: 10_000 });
  assert.deepEqual([...a.errors, ...b.errors], []);
  await a.context().close();
  await b.context().close();
});

test('two tabs editing offline never overwrite each other locally', async () => {
  const a = await loggedIn(browser, srv.url);
  const b = await a.context().newPage();
  b.errors = [];
  b.on('pageerror', e => b.errors.push(e.message));
  await b.goto(srv.url);
  await b.waitForSelector('#side .brand');
  await a.context().setOffline(true);
  for (const [p, name] of [[a, 'Tab A offline'], [b, 'Tab B offline'], [a, 'Tab A again']]) {
    await p.click('[data-act="newFolder"]');
    await p.fill('.sheet input[name="v"]', name);
    await p.click('.sheet .btn.primary');
    await p.waitForSelector(`.folder b:text("${name}")`);
  }
  // What a reload would open: the saved copy in IndexedDB must hold all three, once both tabs saved
  // (they save their whole state a few seconds after a change, merging with what the other tab saved).
  const local = await a.evaluate(() => new Promise((ok, fail) => {
    const until = Date.now() + 10_000;
    const look = () => {
      const r = indexedDB.open('papery-anna');
      r.onerror = fail;
      r.onsuccess = () => {
        const g = r.result.transaction('docs').objectStore('docs').get('library');
        g.onsuccess = () => {
          r.result.close();
          const names = Object.values(g.result?.state.els || {}).map(e => e.f.name);
          if (['Tab A offline', 'Tab B offline', 'Tab A again'].every(n => names.includes(n)) || Date.now() > until) ok(names);
          else setTimeout(look, 300);
        };
      };
    };
    look();
  }));
  for (const name of ['Tab A offline', 'Tab B offline', 'Tab A again']) assert.ok(local.includes(name), name);
  await a.context().setOffline(false);
  await onServer(x => ['Tab A offline', 'Tab B offline', 'Tab A again'].every(n => Object.values(x).some(v => v.name === n)), 15_000);
  assert.deepEqual([...a.errors, ...b.errors], []);
  await a.context().close();
});

test('settings: language, theme and 2FA setup', async () => {
  const page = await loggedIn(browser, srv.url);
  await page.goto(srv.url + 'settings.html');
  await page.click('#theme [data-v="dark"]');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
  await page.click('#lang [data-v="de"]');
  await page.waitForSelector('h1:text("Einstellungen")');
  await page.click('#tfBtn');
  await page.fill('.sheet input[name="password"]', 'longenough');
  await page.click('.sheet .btn.primary');
  await page.waitForSelector('.sheet svg.qr');
  const secret = (await page.textContent('.sheet .secret')).replace(/\s/g, '');
  const { totp } = await import('../../../server/auth.js');
  await page.fill('.sheet input[name="code"]', totp(secret, Math.floor(Date.now() / 30000)));
  await page.click('.sheet .btn.primary');
  await page.waitForSelector('.sheet .codes');
  assert.equal(await page.locator('.sheet .codes span').count(), 10);
  const recovery = await page.textContent('.sheet .codes span');
  await page.click('.sheet .btn.primary');
  await page.waitForSelector('#tfBtn:text("Ausschalten")');
  // turning it off needs password + a code; a recovery code works
  await page.click('#tfBtn');
  await page.fill('.sheet input[name="password"]', 'longenough');
  await page.fill('.sheet input[name="code"]', recovery);
  await page.click('.sheet .btn.danger-fill');
  await page.waitForSelector('#tfBtn:text("Einrichten")');
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

// An element's box, measured again if a live update re-rendered the list right then (the old node is gone: null).
async function box(page, selector) {
  for (let i = 0; i < 50; i++) {
    const b = await page.locator(selector).boundingBox().catch(() => null);
    if (b) return b;
    await page.waitForTimeout(50);
  }
  throw new Error(`${selector} never got a box`);
}

test('home goes back to the folder the notebook was opened from; drag notebooks and folders onto folders', async () => {
  const page = await loggedIn(browser, srv.url, { locale: 'en-US' });
  const folder = async name => {
    await page.click('#newBtn'); await page.click('.menu.open [data-act="newFolder"]');
    await page.fill('.sheet input[name="v"]', name); await page.click('.sheet .btn.primary');
    await page.waitForSelector(`.folder b:text("${name}")`);
  };
  await page.goto(srv.url);
  await folder('Physics'); await folder('Maths');
  await page.click('.folder:has(b:text("Physics")) .hit');
  await page.waitForSelector('#title:text("Physics")');
  await page.click('#newBtn'); await page.click('.menu.open [data-act="newNotebook"]');
  await page.fill('.sheet input[name="name"]', 'Optics'); await page.click('.sheet .btn.primary');
  await page.waitForSelector('.page canvas.ink');
  // home: back in Physics, not the top of the library
  await page.click('#home');
  await page.waitForSelector('#title:text("Physics")');
  assert.match(page.url(), /#\/f\//);
  await page.waitForSelector('.doc .name:text("Optics")');

  // drag Optics (mouse: press and move) onto Maths in the sidebar
  const src = await box(page, '.doc:has(.name:text("Optics")) .cover');
  const dst = await box(page, '#side a:has(.nm:text("Maths"))');
  await page.mouse.move(src.x + src.width / 2, src.y + src.height / 2);
  await page.mouse.down();
  await page.mouse.move(src.x + 40, src.y + 40, { steps: 4 });
  await page.waitForSelector('.lib-ghost');
  await page.mouse.move(dst.x + dst.width / 2, dst.y + dst.height / 2, { steps: 8 });
  assert.ok(await page.locator('#side a:has(.nm:text("Maths"))').evaluate(a => a.classList.contains('drop-on')));
  await page.mouse.up();
  assert.match(page.url(), /#\/f\//, 'the drop didn\'t open the notebook');
  let e = await onServer(x => Object.values(x).some(v => v.name === 'Optics' && v.parent && x[v.parent]?.name === 'Maths'));
  await page.waitForSelector('.empty h2'); // Physics is empty now

  // a folder onto another folder card; a folder can't go into itself
  await page.goto(srv.url);
  await page.waitForSelector('.folder b:text("Maths")');
  const f1 = await box(page, '.folder:has(b:text("Physics"))');
  const f2 = await box(page, '.folder:has(b:text("Maths"))');
  await page.mouse.move(f1.x + 20, f1.y + f1.height / 2);
  await page.mouse.down();
  await page.mouse.move(f1.x + 30, f1.y + f1.height / 2 + 10, { steps: 3 });
  await page.mouse.move(f1.x + 25, f1.y + f1.height / 2, { steps: 3 }); // over itself: no drop
  assert.equal(await page.locator('.drop-on').count(), 0);
  await page.mouse.move(f2.x + 30, f2.y + f2.height / 2, { steps: 8 });
  await page.mouse.up();
  e = await onServer(x => Object.values(x).some(v => v.name === 'Physics' && x[v.parent]?.name === 'Maths'));
  // and back to the top level via "Library" in the sidebar
  await page.click('.folder:has(b:text("Maths")) .hit');
  await page.waitForSelector('.folder b:text("Physics")');
  const f3 = await box(page, '.folder:has(b:text("Physics"))');
  const lib = await box(page, '#side [data-drop=""]');
  await page.mouse.move(f3.x + 20, f3.y + f3.height / 2);
  await page.mouse.down();
  await page.mouse.move(lib.x + lib.width / 2, lib.y + lib.height / 2, { steps: 10 });
  await page.mouse.up();
  e = await onServer(x => Object.values(x).some(v => v.name === 'Physics' && v.type === 'folder' && !v.parent));
  assert.ok(e);
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('cover: a colour or an own picture; the card shows it, centred name with its menu, date below', async () => {
  const page = await loggedIn(browser, srv.url, { locale: 'en-US' });
  await page.click('#newBtn');
  await page.click('.menu.open [data-act="newNotebook"]');
  await page.fill('.sheet input[name="name"]', 'Covered');
  await page.click('.sheet .btn.primary');
  await page.waitForURL(/editor\.html/);
  await page.goto(srv.url);
  const id = (await onServer(x => Object.values(x).some(v => v.name === 'Covered'))) && Object.entries(await serverEls()).find(([, v]) => v.name === 'Covered')[0];
  await page.click(`[data-more="${id}"]`);
  await page.click('.menu.open [data-act="cover"]');
  await page.click('.sheet .cov-sw [data-v="fjord"]');
  await page.click('.sheet .btn.primary');
  await onServer(x => x[id].cover === 'fjord');
  // an own picture (a canvas-made PNG)
  const pic = await page.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 60, height: 80 });
    c.getContext('2d').fillStyle = '#c33'; c.getContext('2d').fillRect(0, 0, 60, 80);
    return btoa(String.fromCharCode(...new Uint8Array(await (await new Promise(ok => c.toBlob(ok))).arrayBuffer())));
  });
  await page.click(`[data-more="${id}"]`);
  await page.click('.menu.open [data-act="cover"]');
  await page.setInputFiles('.sheet .cov-in', { name: 'c.png', mimeType: 'image/png', buffer: Buffer.from(pic, 'base64') });
  await page.waitForSelector('.sheet .cover-pv image');
  await page.click('.sheet .btn.primary');
  const e = await onServer(x => x[id].cover?.startsWith('img:'));
  assert.equal((await page.request.get(`${srv.url}api/docs/library/assets/${e[id].cover.slice(4)}`)).status(), 200);
  await page.waitForSelector(`.doc[data-item="${id}"] .cover image`);
  // the card: name and its ⋯ on one centred line, the date under it
  const card = page.locator(`.doc[data-item="${id}"]`);
  const [c, n, m, d] = await Promise.all(['.cover', '.title .name', '.title [data-more]', '.sub'].map(s => card.locator(s).boundingBox()));
  const mid = r => r.x + r.width / 2;
  assert.ok(Math.abs((n.x + m.x + m.width) / 2 - mid(c)) < 2, 'name and button centred under the cover');
  assert.ok(Math.abs(n.y + n.height / 2 - (m.y + m.height / 2)) < 3, 'button beside the name');
  assert.ok(d.y >= n.y + n.height - 1 && Math.abs(mid(d) - mid(c)) < 2, 'date centred below');
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

test('a full account says so, keeps the change, and sends it once there is room', async () => {
  const a = await loggedIn(browser, srv.url);
  let full = true;
  await a.route('**/api/docs/library', r => (full && r.request().method() === 'POST'
    ? r.fulfill({ status: 507, contentType: 'application/json', body: '{"error":"this account’s storage is full"}' }) : r.continue()));
  await a.click('[data-act="newFolder"]');
  await a.fill('.sheet input[name="v"]', 'Waits for room');
  await a.click('.sheet .btn.primary');
  await a.waitForSelector('#saveState[data-s="full"]');
  assert.match(await a.textContent('#saveState'), /Storage full · 1/);
  full = false;
  await a.waitForSelector('#saveState[data-s="saved"]', { timeout: 40_000 });
  assert.ok(Object.values(elements((await srv.store.load('anna', 'library')).state)).some(f => f.name === 'Waits for room'));
  await a.context().close();
});
