// Multi-account load against a LOCAL server: N accounts fill one big notebook each, then all push + pull at once
// while /healthz latency and the server's RSS are sampled.
import fs from 'node:fs';
const [, , base, pid, nAcc = '6', fillMB = '120'] = process.argv;
const N = +nAcc, FILL = +fillMB << 20;
const H = { 'X-Papery': '1', 'Content-Type': 'application/json' };
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function login(name) {
  const r = await fetch(base + '/api/login', { method: 'POST', headers: H, body: JSON.stringify({ name, password: 'stresspass-123456' }) });
  if (!r.ok) throw new Error(`login ${name}: ${r.status} ${await r.text()}`);
  return r.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
}
let clock = 0;
const t = c => `${(Date.now() + clock++).toString(36).padStart(9, '0').slice(-9)}.0000.${c}`;
// ~7.5 MB push: 900 ops with an 8 KB stroke-like field each
function batch(c, n0, size = 900, field = 8000) {
  const ops = [];
  for (let i = 0; i < size; i++) ops.push({ c, n: n0 + i, t: t(c), el: `e${n0 + i}`, set: { pts: 'x'.repeat(field), page: 'p1' } });
  return JSON.stringify({ ops });
}
const stats = { push: {}, pull: {}, errors: [] };
const note = (k, s) => { stats[k][s] = (stats[k][s] || 0) + 1; };

async function push(cookie, c, n0, size, field) {
  const body = batch(c, n0, size, field);
  let r;
  try { r = await fetch(`${base}/api/docs/big`, { method: 'POST', headers: { ...H, cookie }, body }); }
  catch (e) { note('push', 'neterr'); stats.errors.push(`push n0=${n0} ${e.cause?.code || e.message}`); return 'neterr'; }
  note('push', r.status);
  const txt = await r.text();
  if (r.status !== 200 && r.status !== 507) stats.errors.push(`push ${r.status} ${txt.slice(0, 120)}`);
  return r.status;
}
async function pull(cookie) {
  let since = 0, bytes = 0;
  for (let i = 0; i < 50; i++) {
    let r;
    try { r = await fetch(`${base}/api/docs/big?since=${since}`, { headers: { cookie } }); }
    catch (e) { note('pull', 'neterr'); stats.errors.push(`pull since=${since} ${e.cause?.code || e.message}`); return bytes; }
    note('pull', r.status);
    if (r.status !== 200) { stats.errors.push(`pull ${r.status} ${(await r.text()).slice(0, 120)}`); return bytes; }
    const txt = await r.text(); bytes += txt.length;
    const j = JSON.parse(txt);
    since = j.seq;
    if (!j.more) break;
  }
  return bytes;
}
const rss = () => { try { return +fs.readFileSync(`/proc/${pid}/status`, 'utf8').match(/VmRSS:\s+(\d+)/)[1] >> 10; } catch { return -1; } };
let maxRss = 0, maxLag = 0, lagSamples = [], sampling = true;
(async () => {
  while (sampling) {
    const s = performance.now();
    try { await fetch(base + '/healthz').then(r => r.text()); } catch (e) { stats.errors.push('healthz ' + e.message); }
    const l = performance.now() - s; lagSamples.push(l); maxLag = Math.max(maxLag, l); maxRss = Math.max(maxRss, rss());
    await sleep(100);
  }
})();

const names = Array.from({ length: N }, (_, i) => `stress${i}`);
const cookies = await Promise.all(names.map(login));
const t0 = Date.now();
// Phase 1: every account fills its notebook at once (each push is serialized per account by the server)
await Promise.all(cookies.map(async (ck, i) => {
  let n = 1;
  for (let sent = 0; sent < FILL; sent += 900 * 8000) { const st = await push(ck, `c${i}`, n, 900, 8000); if ((st) === 507 || st === 'neterr') break; n += 900; }
}));
console.log(`fill: ${((Date.now() - t0) / 1000).toFixed(1)} s, maxRss ${maxRss} MB, max healthz ${maxLag.toFixed(0)} ms`);
const p1 = { maxRss, maxLag }; maxRss = 0; maxLag = 0; lagSamples = [];
// Phase 2: all accounts pull their whole notebook (cold or warm) and push small edits, twice, all at once
const t1 = Date.now();
const pulled = await Promise.all(cookies.map(async (ck, i) => {
  const work = [pull(ck), pull(ck), push(ck, `d${i}`, 1, 50, 200), push(ck, `d${i}`, 51, 50, 200)];
  return (await Promise.all(work))[0];
}));
sampling = false;
const sorted = lagSamples.sort((a, b) => a - b), p99 = sorted[Math.floor(sorted.length * 0.99)] || 0;
console.log(`mixed: ${((Date.now() - t1) / 1000).toFixed(1)} s, pulled MB/account ${pulled.map(b => (b / 2 ** 20).toFixed(0)).join(',')}, maxRss ${maxRss} MB, healthz max ${maxLag.toFixed(0)} p99 ${p99.toFixed(0)} ms`);
console.log(JSON.stringify({ phase1: p1, push: stats.push, pull: stats.pull, errors: stats.errors.slice(0, 10), nErrors: stats.errors.length }));
