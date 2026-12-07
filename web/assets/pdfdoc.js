// Imported PDFs in the browser, through the vendored pdf.js (loaded only when a PDF is around).
const BASE = new URL('../vendor/pdfjs-4.10.38/', import.meta.url).href;
const MM = 25.4 / 72;

let lib = null;
function pdfjs() {
  lib ||= import(`${BASE}pdf.min.mjs`).then(m => {
    m.GlobalWorkerOptions.workerSrc = `${BASE}pdf.worker.min.mjs`;
    return m;
  });
  return lib;
}

// `source` is a URL or the file's bytes. cmaps and standard fonts cover PDFs whose fonts aren't embedded;
// no eval, so the app's Content-Security-Policy can stay strict.
export async function openPdf(source) {
  const { getDocument } = await pdfjs();
  const src = typeof source === 'string' ? { url: source } : { data: source };
  return getDocument({ ...src, cMapUrl: `${BASE}cmaps/`, cMapPacked: true, standardFontDataUrl: `${BASE}standard_fonts/`, isEvalSupported: false }).promise;
}

// Page sizes in mm, as shown (rotation included).
export async function pageSizes(pdf) {
  const out = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const vp = (await pdf.getPage(i)).getViewport({ scale: 1 });
    out.push({ w: Math.round(vp.width * MM * 100) / 100, h: Math.round(vp.height * MM * 100) / 100 });
  }
  return out;
}

// Draws page `index` (0-based) to fill `canvas`, or only the part `region` of it ({ fx, fy, fw }: left, top
// and width as fractions of the page), turned `turn` degrees clockwise more than the PDF itself shows it.
// Returns the render task (cancel() it when outdated).
export async function drawPage(pdf, index, canvas, region = null, turn = 0) {
  const page = await pdf.getPage(index + 1), rotation = (page.rotate + turn) % 360, one = page.getViewport({ scale: 1, rotation });
  const r = region || { fx: 0, fy: 0, fw: 1 }, scale = canvas.width / (r.fw * one.width);
  const vp = page.getViewport({ scale, rotation, offsetX: -r.fx * one.width * scale, offsetY: -r.fy * one.height * scale });
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return page.render({ canvasContext: ctx, viewport: vp, background: 'white' });
}

// The PDF's own table of contents, flattened: [{ title, index (0-based page), depth }]. Entries that
// don't point at a page of this file are left out; three levels are plenty for a sidebar.
export async function pdfOutline(pdf) {
  const out = [];
  async function walk(items, depth) {
    for (const it of items || []) {
      let index = null;
      try {
        const dest = typeof it.dest === 'string' ? await pdf.getDestination(it.dest) : it.dest;
        if (dest?.[0] != null) index = typeof dest[0] === 'object' ? await pdf.getPageIndex(dest[0]) : dest[0];
      } catch { /* a broken entry: skip it */ }
      const title = String(it.title || '').replace(/\s+/g, ' ').trim().slice(0, 200);
      if (Number.isInteger(index) && title) out.push({ title, index, depth });
      if (depth < 2) await walk(it.items, depth + 1);
    }
  }
  await walk(await pdf.getOutline().catch(() => null), 0);
  return out;
}
