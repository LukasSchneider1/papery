// Settings: look (per device), account (password, 2FA, log out), storage status, about.
import { Sync } from './sync.js';
import { api } from './api.js';
import { t, lang } from './i18n.js';
import { $, esc, icon, LOGO, toast, sheet, confirmSheet, look, setLook } from './ui.js';

document.title = `${t('settings')} · Papery`;
const sync = await Sync.start();
let me = sync.me;

const SECTIONS = [['general', 'settings', t('general')], ['account', 'lock', t('account')], ['storage', 'storage', t('storage')], ['about', 'info', t('about')]];

$('side').innerHTML = `
  <a class="brand" href="./">${LOGO}papery</a>
  <nav class="nav"><a href="./">${icon('back')}${esc(t('library'))}</a></nav>
  <div class="nav-head"><span class="eyebrow">${esc(t('settings'))}</span></div>
  <nav class="nav" id="secnav">${SECTIONS.map(([id, ic, label], i) => `<a href="#${id}" ${i ? '' : 'aria-current="page"'}>${icon(ic)}${esc(label)}</a>`).join('')}</nav>`;

const seg = (id, opts, cur) => `<div class="seg" data-group id="${id}">${opts.map(([v, label]) => `<button data-v="${v}" aria-pressed="${v === cur}">${esc(label)}</button>`).join('')}</div>`;
const item = (ic, title, desc, right) => `<div class="item"><svg class="i lead"><use href="assets/icons.svg#${ic}"/></svg><div class="txt"><b>${esc(title)}</b>${desc ? `<span class="d">${desc}</span>` : ''}</div>${right}</div>`;

function render() {
  const l = look();
  $('col').innerHTML = `
    <a class="btn quiet sm narrow-back" href="./">${icon('back', 'sm')}${esc(t('library'))}</a>
    <h1>${esc(t('settings'))}</h1>
    <section class="set-section" id="general"><h2 class="eyebrow">${esc(t('general'))}</h2><div class="group">
      ${item('sun', t('appearance'), '', seg('theme', [['system', t('system')], ['light', t('light')], ['dark', t('darkMode')]], l.theme || 'system'))}
      ${item('drop', t('accent'), '', `<div class="wrap-row" data-group id="accent">${[['lime', '#C4F135'], ['cobalt', '#3355FF'], ['fuchsia', '#FF4FA3']].map(([k, c]) =>
        `<button class="swatch" data-v="${k}" style="--c:${c}" title="${k}" aria-pressed="${(l.accent || 'lime') === k}"></button>`).join('')}</div>`)}
      ${item('globe', t('language'), '', seg('lang', [['en', 'English'], ['de', 'Deutsch']], lang))}
    </div></section>
    <section class="set-section" id="account"><h2 class="eyebrow">${esc(t('account'))}</h2><div class="group">
      ${item('lock', t('signedInAs', { name: me.name }), '', `<button class="btn sm" id="pwBtn">${esc(t('changePassword'))}</button>`)}
      ${item('shield', t('twofa'), esc(me.totp ? t('twofaOn', { n: me.recoveryLeft }) : t('twofaOff')),
        `<button class="btn sm" id="tfBtn">${esc(me.totp ? t('twofaTurnOff') : t('twofaSetUp'))}</button>`)}
      ${item('logout', t('logout'), '', `<button class="btn sm" id="outBtn">${esc(t('logout'))}</button>`)}
    </div></section>
    <section class="set-section" id="storage"><h2 class="eyebrow">${esc(t('storage'))}</h2><div class="group">
      ${item('storage', t('storageServer'), esc(t('storageServerText')), '')}
      ${item('check', t('pending'), '', '<span id="pending" class="status-ok"></span>')}
    </div></section>
    <section class="set-section" id="about"><h2 class="eyebrow">${esc(t('about'))}</h2><div class="group">
      <div class="item"><span class="lead" style="width:22px;height:22px;display:block">${LOGO}</span><div class="txt"><b>Papery 1.0.0</b><span class="d">${esc(t('aboutText'))}</span></div></div>
      ${item('info', t('licenses'), esc(t('licensesText')), '')}
    </div></section>`;

  $('theme').addEventListener('pick', e => setLook({ theme: e.detail.dataset.v }));
  $('accent').addEventListener('pick', e => setLook({ accent: e.detail.dataset.v }));
  // Language changes every string on the page; a reload is the simplest way to apply it everywhere.
  $('lang').addEventListener('pick', e => { setLook({ lang: e.detail.dataset.v }); location.reload(); });
  $('pwBtn').addEventListener('click', changePassword);
  $('tfBtn').addEventListener('click', () => (me.totp ? disable2fa() : setup2fa()));
  $('outBtn').addEventListener('click', async () => {
    // Logging out removes this account's copy from the device: changes not uploaded yet would go with it.
    const n = await sync.pending();
    if (n && !(await confirmSheet(t('logoutPendingTitle'), t('logoutPending', { n }), t('logout')))) return;
    // Only leave once the server ended the session; otherwise the cookie would still work.
    try { await api('logout', { method: 'POST' }); }
    catch (e) { return toast(e.status ? e.message : t('logoutOffline')); }
    localStorage.removeItem('papery-user');
    await sync.forget();
    location.replace('login.html');
  });
}

const pwField = (name, label, auto = 'new-password') =>
  `<label class="form-row"><span class="eyebrow">${esc(label)}</span><input class="field" type="password" name="${name}" autocomplete="${auto}" required></label>`;

function changePassword() {
  return sheet({
    title: t('changePassword'), ok: t('save'),
    body: `<input type="text" name="username" value="${esc(me.name)}" autocomplete="username" hidden>${pwField('current', t('currentPassword'), 'current-password')}${pwField('next', t('newPassword'))}${pwField('again', t('repeatPassword'))}`,
    async value({ form }) {
      if (form.next.value !== form.again.value) throw new Error(t('pwMismatch'));
      await api('password', { method: 'POST', body: { current: form.current.value, next: form.next.value } });
      return true;
    },
  }).then(ok => ok && toast(t('pwChanged')));
}

// QR as an SVG path, drawn from the vendored qrcode-generator's module grid.
function qrSVG(text) {
  const qr = self.qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
  return `<svg class="qr" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img" aria-label="${esc(t('qrLabel'))}"><path d="${d}" fill="#000"/></svg>`;
}

async function setup2fa() {
  // Step 1: confirm the password, get a fresh secret.
  const setup = await sheet({
    title: t('twofa'), ok: t('twofaSetUp'),
    body: `<input type="text" name="username" value="${esc(me.name)}" autocomplete="username" hidden>${pwField('password', t('password'), 'current-password')}`,
    value: ({ form }) => api('2fa/setup', { method: 'POST', body: { password: form.password.value } }),
  });
  if (!setup) return;
  // Step 2: scan, then prove it works with one code.
  const codes = await sheet({
    title: t('twofa'), ok: t('twofaConfirm'), width: 460,
    body: `<p class="sheet-text">${esc(t('twofaStep1'))}</p>${qrSVG(setup.uri)}
      <div class="form-row"><span class="eyebrow">${esc(t('twofaKey'))}</span><div class="secret">${esc(setup.secret.match(/.{1,4}/g).join(' '))}</div></div>
      <label class="form-row"><span class="eyebrow">${esc(t('twofaCode'))}</span><input class="field" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required></label>`,
    value: ({ form }) => api('2fa/enable', { method: 'POST', body: { code: form.code.value.trim() } }).then(r => r.recovery),
  });
  if (!codes) return;
  // Step 3: recovery codes, shown once.
  await sheet({
    title: t('twofaDone'), ok: t('twofaSaved'), width: 460,
    body: `<p class="sheet-text">${esc(t('twofaCodes'))}</p><div class="codes">${codes.map(c => `<span>${esc(c)}</span>`).join('')}</div>
      <button type="button" class="btn sm" id="copyCodes" style="margin-top:12px">${icon('duplicate')}${esc(t('twofaCopy'))}</button>`,
    onOpen({ form }) {
      form.querySelector('#copyCodes').addEventListener('click', async e => {
        try { await navigator.clipboard.writeText(codes.join('\n')); e.target.closest('button').lastChild.textContent = t('twofaCopied'); }
        catch { /* clipboard needs HTTPS; the codes are selectable text anyway */ }
      });
    },
  });
  me = await api('me');
  render();
}

async function disable2fa() {
  const ok = await sheet({
    title: t('twofaTurnOff'), ok: t('twofaTurnOff'), danger: true,
    body: `<p class="sheet-text">${esc(t('twofaOffText'))}</p><input type="text" name="username" value="${esc(me.name)}" autocomplete="username" hidden>${pwField('password', t('password'), 'current-password')}
      <label class="form-row"><span class="eyebrow">${esc(t('twofaCodeOrRecovery'))}</span><input class="field" name="code" autocomplete="one-time-code" spellcheck="false" required></label>`,
    value: ({ form }) => api('2fa/disable', { method: 'POST', body: { password: form.password.value, code: form.code.value.trim() } }),
  });
  if (!ok) return;
  toast(t('twofaOffDone'));
  me = await api('me');
  render();
}

if (me.offline) me = { ...me, totp: false, recoveryLeft: 0 };
render();
sync.onStatus((s, n) => {
  const el = $('pending');
  if (!el) return;
  el.textContent = n ? t('waiting', { n }) : t('nothingPending');
  el.className = n ? 'muted' : 'status-ok';
});


// Section nav follows scroll.
const links = [...document.querySelectorAll('#secnav a')];
$('main').addEventListener('scroll', () => {
  const top = $('main').getBoundingClientRect().top;
  let cur = links[0];
  for (const a of links) { const s = document.querySelector(a.hash); if (s && s.getBoundingClientRect().top - top < 120) cur = a; }
  links.forEach(a => (a === cur ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
}, { passive: true });
