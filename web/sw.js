// Papery's service worker: keeps the app itself on the device, so it opens without a connection.
// Notebooks don't come from here: they live in IndexedDB (sync.js). Browsers only run service workers
// over HTTPS (or on localhost), so on a plain-HTTP address the app simply works online only.
//
// - App files: network first (always the newest while online), the stored copy when offline. All of them
//   are stored at install, from the list the server publishes (app-files.json), so pages never opened
//   before work offline too. When that list's version changes, the next visit stores the new set.
// - Notebook assets (PDFs, images): stored when first loaded, then served from the device. Their names
//   are hashes of their content, so a stored copy is never outdated. Logging out deletes them (sync.js).
// - Everything else under api/: never stored.
const APP = 'papery-app-';
const ASSETS = 'papery-assets';
const scope = new URL(self.registration.scope).pathname; // e.g. "/" or "/papery/"

// All or nothing: addAll stores the new set only if every file arrived. Until then (and if it fails, on a
// flaky connection) the previous complete set stays in use.
async function install() {
  const list = await (await fetch('app-files.json', { cache: 'no-store' })).json();
  const name = APP + list.version;
  const cache = await caches.open(name);
  try { await cache.addAll(['./', ...list.files].map(f => new Request(f, { cache: 'no-store' }))); }
  catch (e) { await caches.delete(name); throw e; }
  for (const k of await caches.keys()) if (k.startsWith(APP) && k !== name) await caches.delete(k);
  return list.version;
}

self.addEventListener('install', e => e.waitUntil(install().then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

// Online visits check (at most once a minute) whether the app changed, and store the new set if so.
let checked = 0;
async function refresh() {
  if (Date.now() - checked < 60_000) return;
  checked = Date.now();
  try {
    const { version } = await (await fetch('app-files.json', { cache: 'no-store' })).json();
    if (!(await caches.keys()).includes(APP + version)) await install();
  } catch { /* offline */ }
}

// The newest complete set (a set still being stored has no start page yet).
async function appCache() {
  for (const k of (await caches.keys()).filter(n => n.startsWith(APP)).reverse()) {
    const c = await caches.open(k);
    if (await c.match('./')) return c;
  }
  return null;
}

// Network first, but after a few seconds without an answer the stored copy wins (a server that's gone can
// make requests hang). Without a stored copy, it keeps waiting for the network.
// The stored copy is only ever written whole, by install(): storing single answers here would mix two
// versions of the app (a new editor.js among old files) and keep a copy of each editor.html?doc=… address.
async function networkFirst(req) {
  const cache = await appCache();
  const net = fetch(req);
  net.catch(() => {}); // answered from the cache meanwhile: a late network failure is no error
  const first = await Promise.race([net.catch(() => null), new Promise(ok => setTimeout(ok, 4000, null))]);
  // A 5xx is the reverse proxy saying Papery is down (restarting, say): the stored app is better than its error page.
  if (first && first.status < 500) return first;
  return (cache && (await cache.match(req, { ignoreSearch: true }))) || first || net;
}

async function assetFirst(req) {
  const cache = await caches.open(ASSETS);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone()).catch(() => {});
  return res;
}

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || !url.pathname.startsWith(scope)) return;
  const rel = url.pathname.slice(scope.length);
  if (/^api\/docs\/[^/]+\/assets\/[^/]+$/.test(rel)) return e.respondWith(assetFirst(req));
  if (rel.startsWith('api/') || rel === 'app-files.json') return;
  if (req.mode === 'navigate') e.waitUntil(refresh());
  e.respondWith(networkFirst(req));
});
