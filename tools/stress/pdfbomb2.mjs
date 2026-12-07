// 4 accounts each export bomb A twice at once, while the background builds may run too: peak memory of the whole tree.
import fs from 'node:fs';
import { execSync } from 'node:child_process';
const [, , base, pid, dir] = process.argv;
const H = { 'X-Papery': '1', 'Content-Type': 'application/json' };
let tick = 0; const t = () => `${(Date.now() + tick++).toString(36).padStart(9, '0')}.0000.z`;
const tree = () => { try { return execSync(`ps -o rss= --ppid ${pid}; ps -o rss= -p ${pid}`).toString().split('\n').filter(Boolean).reduce((a, b) => a + +b, 0) >> 10; } catch { return 0; } };
let peak = 0, lag = 0, on = true;
(async () => { while (on) { peak = Math.max(peak, tree()); const s = performance.now(); await fetch(base + '/healthz').catch(() => {}); lag = Math.max(lag, performance.now() - s); await new Promise(r => setTimeout(r, 25)); } })();
const results = await Promise.all([1, 2, 3, 4].map(async i => {
  const r0 = await fetch(base + '/api/login', { method: 'POST', headers: H, body: JSON.stringify({ name: `stress${i}`, password: 'stresspass-123456' }) });
  const cookie = r0.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  const push = (id, ops) => fetch(`${base}/api/docs/${id}`, { method: 'POST', headers: { ...H, cookie }, body: JSON.stringify({ ops }) });
  await push('library', [{ c: 'z', n: 1, t: t(), el: 'bomb', set: { type: 'notebook', name: 'bomb' } }]);
  const up = await fetch(`${base}/api/docs/bomb/assets`, { method: 'POST', headers: { 'X-Papery': '1', 'Content-Type': 'application/pdf', cookie }, body: fs.readFileSync(`${dir}/bombA.pdf`) }).then(r => r.json());
  await push('bomb', Array.from({ length: 20 }, (_, k) => ({ c: 'z', n: k + 1, t: t(), el: `pg${k}`, set: { type: 'page', pos: `i${String(k).padStart(3, '0')}`, w: 210, h: 297, pdf: up.name, pdfPage: k } })));
  return Promise.all([1, 2].map(() => fetch(`${base}/api/docs/bomb/pdf`, { headers: { cookie } }).then(async r => `${r.status} ${(await r.text()).slice(0, 60)}`)));
}));
await new Promise(r => setTimeout(r, 20_000));
on = false;
console.log(results.flat().join('\n'));
console.log(`peak RSS server+workers ${peak} MB, max healthz ${lag.toFixed(0)} ms`);
