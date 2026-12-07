// Crash test against a LOCAL server: pushes from two accounts, kill -9 at a random moment (mid-append,
// mid-compaction, mid-snapshot-write), restart, then check: the server comes up, every acknowledged op is there,
// a client resending its unacknowledged batch (as the real one does) gets each op stored exactly once.
import { spawn } from 'node:child_process';
const [, , root, dataDir, rounds = '30'] = process.argv;
const PORT = 18091, base = `http://127.0.0.1:${PORT}`;
const H = { 'X-Papery': '1', 'Content-Type': 'application/json' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
let server;
async function start() {
  server = spawn('node', [`${root}/server/main.js`], { env: { ...process.env, PAPERY_DATA: dataDir, PORT, PAPERY_PDF_DELAY: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
  server.log = ''; server.exited = new Promise(r => server.once('exit', r));
  server.stdout.on('data', d => server.log += d); server.stderr.on('data', d => server.log += d);
  for (let i = 0; i < 200; i++) { try { if ((await fetch(base + '/healthz')).ok) return; } catch {} await sleep(50); }
  throw new Error('server did not come up:\n' + server.log);
}
async function login(name) {
  const r = await fetch(base + '/api/login', { method: 'POST', headers: H, body: JSON.stringify({ name, password: 'stresspass-123456' }) });
  if (!r.ok) throw new Error(`login ${name}: ${r.status}`);
  return r.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
}
// Per client: next op number, the acknowledged ops (el -> value), the batch in flight (resent after a crash).
const clients = { stress0: { c: 'k0', n: 1, acked: new Map(), pending: null }, stress1: { c: 'k1', n: 1, acked: new Map(), pending: null } };
let tick = 0;
function nextBatch(cl) {
  if (cl.pending) return cl.pending;
  const size = 20 + Math.floor(Math.random() * 800), field = 100 + Math.floor(Math.random() * 6000);
  const ops = [];
  for (let i = 0; i < size; i++) {
    const n = cl.n++, el = `e${n % 3000}`; // elements get overwritten too, so compaction has work
    ops.push({ c: cl.c, n, t: `${(1e12 + tick++).toString(36).padStart(9, '0').slice(-9)}.0000.${cl.c}`, el, set: { v: `${n}:` + 'z'.repeat(field) } });
  }
  return (cl.pending = ops);
}
async function pushLoop(name, cookie, stop) {
  const cl = clients[name];
  while (!stop.v) {
    const ops = nextBatch(cl);
    let r;
    try { r = await fetch(`${base}/api/docs/nb`, { method: 'POST', headers: { ...H, cookie }, body: JSON.stringify({ ops }) }); } catch { return; }
    if (r.status !== 200) { const t = await r.text().catch(() => ''); if (stop.v) return; throw new Error(`push ${r.status} ${t}`); }
    await r.json();
    for (const op of ops) cl.acked.set(op.el, op.set.v);
    cl.pending = null;
  }
}
async function fullState(cookie) {
  let since = 0; const els = new Map(); let clientsN = {}; let rounds = 0;
  for (;;) {
    const r = await fetch(`${base}/api/docs/nb?since=${since}`, { headers: { cookie } });
    if (r.status !== 200) throw new Error(`pull ${r.status} ${await r.text()}`);
    const j = await r.json();
    if (j.state) { for (const [id, e] of Object.entries(j.state.els)) els.set(id, e.f.v); clientsN = j.state.clients; }
    for (const op of j.ops || []) { els.set(op.el, op.set.v); clientsN[op.c] = Math.max(clientsN[op.c] || 0, op.n); }
    if (j.seq < since) throw new Error(`seq went back: ${j.seq} < ${since}`);
    since = j.seq;
    if (!j.more) return { els, clientsN, seq: since };
    if (++rounds > 100) throw new Error('more never ends');
  }
}
let problems = 0; const seen = { torn: 0, tmp: 0 };
for (let round = 1; round <= +rounds; round++) {
  await start();
  const cookies = { stress0: await login('stress0'), stress1: await login('stress1') };
  // After a restart: everything acknowledged must be there (newest value per element at least as new).
  for (const [name, cl] of Object.entries(clients)) {
    const { els } = await fullState(cookies[name]);
    for (const [el, v] of cl.acked) {
      const got = els.get(el);
      if (!got || +got.split(':')[0] < +v.split(':')[0]) { problems++; console.log(`round ${round} ${name}: ${el} lost (want ${v.slice(0, 12)}, got ${got?.slice(0, 12)})`); }
    }
  }
  const stop = { v: false };
  const loops = Object.keys(clients).map(n => pushLoop(n, cookies[n], stop).catch(e => { problems++; console.log(`round ${round}: ${e.message}`); }));
  await sleep(200 + Math.random() * 2500);
  server.kill('SIGKILL'); stop.v = true;
  await Promise.all(loops);
  await server.exited;
  for (const u of ['stress0', 'stress1']) {
    const d = `${dataDir}/users/${u}/docs/nb`;
    const files = (await import('node:fs')).readdirSync(d);
    const log = (await import('node:fs')).readFileSync(`${d}/log.jsonl`);
    if (log.length && log.at(-1) !== 10) seen.torn++;
    if (files.some(f => f.endsWith('.tmp'))) seen.tmp++;
  }
}
const left = (await import('node:fs')).readdirSync(`${dataDir}/users`, { recursive: true }).filter(n => n.endsWith('.tmp'));
console.log('temp files left after the last start:', left.length);
console.log('kills that left a torn log line:', seen.torn, ' a half-written compaction (.tmp):', seen.tmp);
// Last start: resend what's still pending, then every op of every client must be there exactly once.
await start();
for (const [name, cl] of Object.entries(clients)) {
  const cookie = await login(name);
  if (cl.pending) {
    const r = await fetch(`${base}/api/docs/nb`, { method: 'POST', headers: { ...H, cookie }, body: JSON.stringify({ ops: cl.pending }) });
    if (r.status !== 200) { problems++; console.log(`final resend ${r.status}`); }
    for (const op of cl.pending) cl.acked.set(op.el, op.set.v);
  }
  const { els, clientsN } = await fullState(cookie);
  if (clientsN[cl.c] !== cl.n - 1) { problems++; console.log(`${name}: server has client up to ${clientsN[cl.c]}, sent ${cl.n - 1}`); }
  for (const [el, v] of cl.acked) if (els.get(el) !== v) { problems++; console.log(`${name}: ${el} is ${els.get(el)?.slice(0, 12)}, want ${v.slice(0, 12)}`); }
  console.log(`${name}: ${cl.n - 1} ops sent, ${els.size} elements`);
}
const errors = server.log.split('\n').filter(l => /error|torn|cut/i.test(l));
console.log(`server log lines with error: ${errors.length}`, errors.slice(0, 5));
server.kill();
console.log(problems ? `PROBLEMS: ${problems}` : 'crash test clean');
