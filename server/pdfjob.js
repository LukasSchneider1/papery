// Runs buildPdf in a child process (pdfworker.js) with a memory cap and a time limit. pdf-lib works on the
// main thread and inflates embedded PDFs fully in memory: a 3 MB upload that inflates to 3 GB, or a huge
// dotted page, used to freeze or kill the whole server. Now the child is killed instead, and the build
// fails with a message.
// The PDF goes to a file, never through this process's memory, so a slow or stalled download only holds
// a file open. Two builds run at once, at most one per user, and the user who was served longest ago goes
// first: a few accounts can't keep everyone else waiting. Background builds (the PDF folder) only ever get
// one of the two, so an export someone is waiting for always has a slot.
import { fork } from 'node:child_process';
import fs from 'node:fs/promises';

const WORKER = new URL('./pdfworker.js', import.meta.url);
// Two builds of 768 MB leave room for the server itself in a 2 GB container.
export const LIMITS = { memMB: 768, timeMs: 120_000, jobs: 2, outMB: 1024, waitingPerUser: 1 };

const running = new Map(); // user -> builds running (0 or 1)
const served = new Map(); // user -> when their last build started
const waiting = []; // { user, background, start } in arrival order
let busy = 0, backgroundBusy = 0;

const fail = (status, message) => Object.assign(new Error(message), { status });
const tooBig = why => fail(422, `this notebook is too big to turn into a PDF (${why})`);

// Starts waiting builds while there are slots: exports before background builds, then the user served
// longest ago, then the oldest.
function next() {
  for (;;) {
    const ready = waiting.filter(w => !running.get(w.user) && busy < LIMITS.jobs && (!w.background || backgroundBusy < Math.max(1, LIMITS.jobs - 1)));
    if (!ready.length) return;
    const w = ready.reduce((a, b) => (a.background - b.background || (served.get(a.user) || 0) - (served.get(b.user) || 0)) <= 0 ? a : b);
    waiting.splice(waiting.indexOf(w), 1);
    busy++;
    if (w.background) backgroundBusy++;
    running.set(w.user, 1);
    served.set(w.user, performance.now());
    w.start();
  }
}
function done(user, background) {
  busy--;
  if (background) backgroundBusy--;
  running.delete(user);
  next();
}

// A turn for `user`; resolves when the build may start. An export is refused when the user already has
// exports waiting (background builds don't count: the PDF folder builds one at a time per user anyway).
function turn(user, background, signal) {
  if (!background && waiting.filter(w => w.user === user && !w.background).length >= LIMITS.waitingPerUser) return Promise.reject(fail(429, 'too many PDFs at once, try again in a moment'));
  return new Promise((resolve, reject) => {
    const w = { user, background, start: resolve };
    waiting.push(w);
    signal?.addEventListener('abort', () => {
      const i = waiting.indexOf(w);
      if (i >= 0) { waiting.splice(i, 1); reject(fail(499, 'cancelled')); }
    }, { once: true });
    next();
  });
}

// Memory of a process in MB from Linux's /proc: resident plus swapped out (swap would otherwise hide it).
// Elsewhere only the V8 heap cap applies.
async function memMB(pid) {
  try {
    const s = await fs.readFile(`/proc/${pid}/status`, 'utf8');
    const kb = k => Number(s.match(new RegExp(`^${k}:\\s+(\\d+)`, 'm'))?.[1] || 0);
    return (kb('VmRSS') + kb('VmSwap')) / 1024;
  } catch { return 0; }
}

// Builds `job` ({ user, docDir (or els), book, title, only: [pageId] | null, paper, assetDir }) into the file `out`.
// `signal` stops it (waiting or running), e.g. when the browser that asked went away. `background`: nobody
// is waiting for it (the PDF folder).
export async function buildPdfIsolated(job, out, { signal, background = false, ...limits } = {}) {
  const { memMB: cap, timeMs, outMB } = { ...LIMITS, ...limits };
  await turn(job.user, background, signal);
  try {
    return await new Promise((resolve, reject) => {
      // The heap cap catches JS objects; the memory check below also catches the inflated buffers, which live outside the heap.
      const child = fork(WORKER, { serialization: 'advanced', execArgv: [`--max-old-space-size=${Math.max(64, cap - 128)}`], stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
      let why = null, answer = null, settled = false;
      const stop = reason => { why ||= reason; child.kill('SIGKILL'); };
      const timer = setTimeout(() => stop(`took longer than ${Math.round(timeMs / 1000)} s`), timeMs);
      const watch = setInterval(async () => { if ((await memMB(child.pid)) > cap) stop(`needs more than ${cap} MB of memory`); }, 50);
      const onAbort = () => stop('cancelled');
      signal?.addEventListener('abort', onAbort, { once: true });
      if (signal?.aborted) onAbort(); // went away between its turn and here
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer); clearInterval(watch);
        signal?.removeEventListener('abort', onAbort);
        if (answer?.ok) return resolve();
        if (answer?.error) return reject(fail(answer.status, answer.error));
        if (why === 'cancelled') return reject(fail(499, 'cancelled'));
        reject(tooBig(why || 'ran out of memory'));
      };
      child.stderr.resume(); // out-of-memory traces from V8 aren't worth logging; the reason is reported instead
      child.on('message', m => { answer = m; });
      child.on('exit', finish);
      // Couldn't even start (no memory for a process, say): there's no exit to wait for.
      child.on('error', e => { why ||= e.message; if (child.pid === undefined) finish(); });
      child.send({ ...job, only: job.only ? [...job.only] : null, out, maxBytes: outMB * 1048576 });
    });
  } catch (e) {
    await fs.rm(out, { force: true });
    throw e;
  } finally { done(job.user, background); }
}
