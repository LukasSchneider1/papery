// Mockup viewer (not part of the app): device frames, theme, accent and a screen picker.
// Loaded blocking in <head> so theme attributes are set before first paint.
(function () {
  const KEY = 'papery-mock';
  const DEVICES = { 'ipad-l': [1194, 834], 'ipad-p': [834, 1194], desktop: [1440, 900] };
  const SCREENS = [
    ['index.html', 'Overview & style'],
    ['library.html', 'Library'],
    ['recents.html', 'Recents'],
    ['search.html', 'Search'],
    ['trash.html', 'Trash'],
    ['favourites.html', 'Favourites'],
    ['empty.html#first', 'Empty · first run'],
    ['empty.html#folder', 'Empty · folder'],
    ['empty.html#search', 'Empty · no results'],
    ['empty.html#favourites', 'Empty · favourites'],
    ['empty.html#recents', 'Empty · recents'],
    ['empty.html#trash', 'Empty · trash'],
    ['new-notebook.html', 'New notebook'],
    ['import-pdf.html', 'PDF import'],
    ['editor.html', 'Editor · notebook'],
    ['editor.html#pdf', 'Editor · PDF'],
    ['editor.html#note', 'Editor · quick note'],
    ['pages.html', 'Page overview'],
    ['export.html', 'Export & share'],
    ['settings.html', 'Settings & backup'],
  ];
  const root = document.documentElement;
  const embed = new URLSearchParams(location.search).has('embed');
  const hub = root.hasAttribute('data-hub');
  const coarse = matchMedia('(pointer: coarse)').matches;

  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* private mode: defaults */ }
  const st = Object.assign({
    device: coarse ? 'fit' : 'ipad-l',
    theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
    accent: 'lime', flow: 'v', bar: true,
  }, saved);
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* ignore */ } };

  function apply() {
    root.dataset.theme = st.theme;
    root.dataset.accent = st.accent;
    root.dataset.device = st.device;
    root.dataset.input = st.device === 'desktop' ? 'mouse' : st.device.startsWith('ipad') ? 'touch' : (coarse ? 'touch' : 'mouse');
    if (!embed && !hub && DEVICES[st.device]) root.dataset.frame = st.device; else delete root.dataset.frame;
    // keep embedded backdrops (iframes) in sync
    document.querySelectorAll('iframe').forEach(f => {
      try { Object.assign(f.contentDocument.documentElement.dataset, { theme: st.theme, accent: st.accent, device: st.device, input: root.dataset.input }); } catch { /* not loaded yet */ }
    });
  }
  apply();

  function layout() {
    const app = document.querySelector('.app');
    if (!app) return;
    const d = DEVICES[root.dataset.frame];
    app.querySelector(':scope > .statusbar')?.remove();
    if (!d) { app.removeAttribute('style'); return; }
    const [w, h] = d;
    const barSpace = st.bar ? 84 : 24;
    const s = Math.min(1, (innerWidth - 48) / w, (innerHeight - barSpace - 28) / h);
    Object.assign(app.style, { width: w + 'px', height: h + 'px', top: `calc(50% - ${(barSpace - 24) / 2}px)`, transform: `translate(-50%, -50%) scale(${s})` });
    if (st.device.startsWith('ipad')) {
      app.style.setProperty('--status-h', '24px');
      app.insertAdjacentHTML('afterbegin', '<div class="statusbar"><span>9:41&nbsp;&nbsp;Thu 19 Nov</span><span>100%<i class="batt"></i></span></div>');
    }
  }

  const css = `
  html[data-frame] body { background: #1C1F1E radial-gradient(circle at 1px 1px, rgba(255,255,255,.06) 1px, transparent 1.5px) 0 0 / 22px 22px; }
  html[data-frame] .app { inset: auto; left: 50%; border-radius: 26px; transform-origin: center;
    box-shadow: 0 0 0 10px #0B0C0C, 0 0 0 11px #3B3F3D, 0 60px 120px -30px rgba(0,0,0,.7); }
  html[data-frame="desktop"] .app { border-radius: 12px; box-shadow: 0 0 0 1px rgba(255,255,255,.1), 0 50px 100px -30px rgba(0,0,0,.7); }
  #mockbar { position: fixed; left: 50%; bottom: 16px; transform: translateX(-50%); z-index: 9999; display: flex; align-items: center; gap: 6px;
    padding: 6px; border-radius: 16px; background: #141615; color: #E6E9E4; font: 500 12px/1 "Spline Sans Mono", monospace;
    box-shadow: 0 0 0 1px rgba(255,255,255,.09), 0 16px 40px rgba(0,0,0,.45); white-space: nowrap; max-width: calc(100vw - 20px); overflow-x: auto; }
  #mockbar a.home { color: inherit; text-decoration: none; font: 760 15px "Schibsted Grotesk", sans-serif; letter-spacing: -.04em; padding: 0 8px 0 10px; }
  #mockbar a.home em { font: 400 11px "Spline Sans Mono", monospace; color: #8A918C; letter-spacing: 0; font-style: normal; margin-left: 4px; }
  #mockbar select { height: 32px; border-radius: 9px; border: 0; background: #262A28; color: inherit; font: inherit; padding: 0 8px; max-width: 190px; }
  #mockbar .g { display: flex; gap: 2px; padding: 2px; background: #222624; border-radius: 10px; }
  #mockbar button { height: 30px; min-width: 32px; padding: 0 9px; border: 0; border-radius: 8px; background: none; color: #A9B0AB; font: inherit; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; }
  #mockbar button:hover { color: #fff; background: #2C302E; }
  #mockbar button[aria-pressed="true"] { background: #E6E9E4; color: #141615; }
  #mockbar button .dot { width: 14px; height: 14px; border-radius: 50%; background: var(--c); }
  #mockbar button[aria-pressed="true"] .dot { box-shadow: 0 0 0 2px #141615; }
  #mockbar .i { width: 16px; height: 16px; }
  #mockpill { position: fixed; right: 14px; bottom: 14px; z-index: 9999; width: 36px; height: 36px; border-radius: 50%; border: 0; background: #141615; color: #E6E9E4; cursor: pointer; box-shadow: 0 6px 20px rgba(0,0,0,.4); font: 700 14px sans-serif; }`;

  function icon(n) { return `<svg class="i"><use href="assets/icons.svg#${n}"/></svg>`; }

  function buildBar() {
    document.getElementById('mockbar')?.remove();
    document.getElementById('mockpill')?.remove();
    if (!st.bar) {
      const p = document.createElement('button');
      p.id = 'mockpill'; p.title = 'Show mockup controls'; p.textContent = '◐';
      p.onclick = () => { st.bar = true; save(); buildBar(); layout(); };
      document.body.append(p);
      return;
    }
    const here = location.pathname.split('/').pop() + location.hash;
    const bar = document.createElement('div');
    bar.id = 'mockbar';
    const dev = (k, ic, t) => `<button data-dev="${k}" title="${t}" aria-pressed="${st.device === k}">${icon(ic)}${t}</button>`;
    const acc = (k, c, t) => `<button data-acc="${k}" title="Accent: ${t}" aria-pressed="${st.accent === k}"><span class="dot" style="--c:${c}"></span></button>`;
    bar.innerHTML = `
      <a class="home" href="index.html">papery<em>mockups</em></a>
      <select aria-label="Screen">${SCREENS.map(([h, t]) => `<option value="${h}" ${h === here || (h === 'index.html' && here === '') ? 'selected' : ''}>${t}</option>`).join('')}</select>
      ${hub ? '' : `<div class="g">${dev('ipad-l', 'tablet-l', 'iPad ↔')}${dev('ipad-p', 'tablet', 'iPad ↕')}${dev('desktop', 'monitor', 'Desktop')}${dev('fit', 'fit', 'Fit')}</div>`}
      <div class="g"><button data-theme="light" aria-pressed="${st.theme === 'light'}" title="Light">${icon('sun')}</button><button data-theme="dark" aria-pressed="${st.theme === 'dark'}" title="Dark">${icon('moon')}</button></div>
      <div class="g">${acc('lime', '#C4F135', 'Highlighter lime')}${acc('cobalt', '#3355FF', 'Cobalt ink')}${acc('fuchsia', '#FF4FA3', 'Fuchsia marker')}</div>
      <button data-hide title="Hide controls">${icon('x')}</button>`;
    bar.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.dev) st.device = b.dataset.dev;
      if (b.dataset.theme) st.theme = b.dataset.theme;
      if (b.dataset.acc) st.accent = b.dataset.acc;
      if ('hide' in b.dataset) st.bar = false;
      save(); apply(); buildBar(); layout();
      dispatchEvent(new Event('mockchange'));
    });
    bar.querySelector('select').onchange = e => {
      const [path, hash] = e.target.value.split('#');
      if (path === location.pathname.split('/').pop() && hash !== undefined) { location.hash = hash; } else location.href = e.target.value;
    };
    document.body.append(bar);
  }

  // Shared with page scripts (editor page flow, settings).
  window.Mock = { st, save, apply };

  if (embed) return;
  document.addEventListener('DOMContentLoaded', () => {
    const s = document.createElement('style'); s.textContent = css; document.head.append(s);
    buildBar(); layout();
    addEventListener('resize', layout);
    addEventListener('hashchange', buildBar);
    document.querySelectorAll('iframe').forEach(f => f.addEventListener('load', apply));
  });
})();
