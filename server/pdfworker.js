// Child process for one PDF build (see pdfjob.js). Gets the job over IPC, writes the PDF to `out`, exits.
// A notebook can hold uploaded PDFs that inflate to gigabytes, or pages that take minutes to draw;
// here that only ever costs this process, never the server.
import fs from 'node:fs';
import path from 'node:path';
import { buildPdf } from './pdf.js';
import { ASSET_NAME, readFiles } from './store.js';
import { elements } from '../web/shared/doc.js';

// When memory runs out, the kernel should pick this process, not the server.
try { fs.writeFileSync('/proc/self/oom_score_adj', '1000'); } catch { /* not Linux, or not allowed */ }

const reply = m => process.send(m, () => process.exit(0));

process.once('message', async ({ assetDir, out, maxBytes, docDir, ...job }) => {
  try {
    // Read here, not sent over: handing a big notebook to this process would stall the server while it's copied.
    if (docDir) job.els = elements((await readFiles(docDir)).state);
    const readAsset = name => {
      if (!ASSET_NAME.test(name)) throw new Error('bad asset name');
      return fs.promises.readFile(path.join(assetDir, name));
    };
    const bytes = await buildPdf({ ...job, only: job.only && new Set(job.only), readAsset });
    if (bytes.length > maxBytes) return reply({ status: 422, error: `this notebook is too big to turn into a PDF (over ${Math.round(maxBytes / 1048576)} MB)` });
    await fs.promises.writeFile(out, bytes); // exports go to a private folder; the PDF folder is meant to be read by sync tools
    reply({ ok: true });
  } catch (e) {
    reply({ error: e.message, status: e.status });
  }
});
