// Starts Papery: reads settings, checks the data folder, serves until Docker stops it.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { readConfig } from './config.js';
import { Users, Sessions, Throttle, KnownDevices } from './auth.js';
import { Store, removeLeftovers } from './store.js';
import { createApp, EXPORTS } from './app.js';
import { PdfTree } from './pdftree.js';

let config;
try { config = readConfig(); } catch (e) { console.error(`Papery: ${e.message}`); process.exit(1); }

// Fail early with a fix, instead of on the first save.
try {
  await fs.mkdir(config.data, { recursive: true });
  const probe = path.join(config.data, '.write-test');
  await fs.writeFile(probe, '');
  await fs.rm(probe);
} catch (e) {
  console.error(`Papery: can't write to ${config.data} (${e.code}). Make sure the data folder belongs to PUID/PGID from docker-compose.yml, e.g. "sudo chown -R 1000:1000 ./data".`);
  process.exit(1);
}

const leftovers = await removeLeftovers(config.data);
if (leftovers) console.log(`Papery: removed ${leftovers} temp files an earlier crash left behind`);

const users = new Users(config.data);
const sessions = new Sessions(config.data, config.sessionDays);
const store = new Store(config.data, { quota: config.quotaMB * 1048576 });
// Files and changes for notebooks the library never heard of, on start and then daily.
store.sweepAllOrphans();
setInterval(() => store.sweepAllOrphans(), 864e5).unref();
const pdfs = config.pdfDelay ? new PdfTree(store, config.data, config.pdfDelay * 1000) : null;
await fs.rm(EXPORTS, { recursive: true, force: true }); // exports a crash left behind
const app = createApp({ config, users, sessions, store, throttle: new Throttle(), devices: new KnownDevices(config.data), pdfs });
const server = http.createServer(app);
pdfs?.start();
server.requestTimeout = 5 * 60_000; // large PDF uploads on slow links

server.listen(config.port, async () => {
  console.log(`Papery listening on :${config.port}${config.base || '/'} (data: ${config.data})`);
  if (!(await users.all()).length) {
    console.log('No accounts yet. Create one with:  docker compose exec papery papery user add <name>');
  }
});

// docker stop sends SIGTERM: stop taking requests, let running writes finish, then exit.
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    app.close(); // open event streams would keep the server from closing
    pdfs?.close();
    server.close(async () => { await sessions.saving; store.close(); process.exit(0); });
    setTimeout(() => process.exit(0), 10_000).unref();
  });
}
