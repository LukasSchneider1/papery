// PDF bomb against a LOCAL server: upload, put on pages, export (and let the background PDF folder build it),
// while sampling the RSS of the server and all its children, and /healthz latency.
import fs from 'node:fs';
import { execSync } from 'node:child_process';
const [, , base, pid, dir] = process.argv;
const H = { 'X-Papery': '1', 'Content-Type': 'application/json' };
const r0 = await fetch(base + '/api/login', { method: 'POST', headers: H, body: JSON.stringify({ name: 'stress0', password: 'stresspass-123456' }) });
const cookie = r0.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
let tick = 0; const t = () => `${(Date.now() + tick++).toString(36).padStart(9, "0")}.0000.z`;
const push = (id, ops) => fetch(`${base}/api/docs/${id}`, { method: 'POST', headers: { ...H, cookie }, body: JSON.stringify({ ops }) }).then(r => r.json());
let n = 1;
const tree = () => { try { return execSync(`ps -o rss= --ppid ${pid}; ps -o rss= -p ${pid}`).toString().split('\n').filter(Boolean).reduce((a, b) => a + +b, 0) >> 10; } catch { return 0; } };
let peak = 0, lag = 0, on = true;
(async () => { while (on) { peak = Math.max(peak, tree()); const s = performance.now(); await fetch(base + '/healthz').catch(() => {}); lag = Math.max(lag, performance.now() - s); await new Promise(r => setTimeout(r, 25)); } })();
for (const [file, pages] of (process.argv[5] ? [[process.argv[5], 1]] : [['bombA.pdf', 20], ['bombB.pdf', 1]])) {
  peak = 0; lag = 0;
  const id = file.replace('.pdf', '');
  await push('library', [{ c: 'z', n: n++, t: t(), el: id, set: { type: 'notebook', name: id } }]);
  const up = await fetch(`${base}/api/docs/${id}/assets`, { method: 'POST', headers: { 'X-Papery': '1', 'Content-Type': 'application/pdf', cookie }, body: fs.readFileSync(`${dir}/${file}`) }).then(r => r.json());
  const ops = Array.from({ length: pages }, (_, i) => ({ c: 'z', n: n++, t: t(), el: `pg${i}`, set: { type: 'page', pos: `i${String(i).padStart(3, '0')}`, w: 210, h: 297, pdf: up.name, pdfPage: i } }));
  console.log(JSON.stringify(await push(id, ops)), up);
  const s = Date.now();
  const r = await fetch(`${base}/api/docs/${id}/pdf`, { headers: { cookie } });
  const body = await r.text();
  console.log(`${file}: export ${r.status} ${body.slice(0, 100).replace(/\s+/g, ' ')} in ${((Date.now() - s) / 1000).toFixed(1)} s; peak RSS server+workers ${peak} MB, max healthz ${lag.toFixed(0)} ms`);
  // The background PDF folder builds it too (PAPERY_PDF_DELAY=1): wait for that and watch memory
  peak = 0; lag = 0;
  await new Promise(r => setTimeout(r, 25_000));
  console.log(`${file}: background build window: peak RSS ${peak} MB, max healthz ${lag.toFixed(0)} ms`);
}
on = false;
