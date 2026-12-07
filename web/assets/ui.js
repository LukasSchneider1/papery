// Small UI helpers shared by the library and settings pages: escaping, icons, menus, sheets, toasts.
import { t } from './i18n.js';

export const $ = id => document.getElementById(id);

// Everything a user typed (names, folder titles) goes through esc() before it touches innerHTML.
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ESC[c]);

export const icon = (n, cls = '') => `<svg class="i ${cls}" aria-hidden="true"><use href="assets/icons.svg#${n}"/></svg>`;

export const LOGO = '<svg viewBox="0 0 26 26" aria-hidden="true"><path d="M6 3h11l6 6v13a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 5 22V4.5A1.5 1.5 0 0 1 6.5 3z" fill="var(--text)"/><path d="M17 3v4.5A1.5 1.5 0 0 0 18.5 9H23z" fill="var(--accent)"/><path d="M8.6 16.4c1.3-2.4 2.4-2.4 3 0s1.8 2.4 3 0 2-2.2 3 0" stroke="var(--bg)" stroke-width="1.7" fill="none" stroke-linecap="round"/></svg>';

// Per-device look: theme, accent, language. theme.js applies it before first paint.
export function look() {
  try { return JSON.parse(localStorage.getItem('papery-look')) || {}; } catch { return {}; }
}
export function setLook(patch) {
  const next = { ...look(), ...patch };
  try { localStorage.setItem('papery-look', JSON.stringify(next)); } catch { /* storage blocked: applies for this visit only */ }
  const dark = next.theme && next.theme !== 'system' ? next.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.dataset.accent = next.accent || 'lime';
}

export function toast(msg, action, onAction) {
  const host = document.querySelector('.screen');
  host.querySelector('.toast')?.remove();
  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.textContent = msg;
  if (action) {
    const b = document.createElement('button');
    b.textContent = action;
    b.addEventListener('click', () => { el.remove(); onAction?.(); });
    el.append(b);
  }
  host.append(el);
  setTimeout(() => el.remove(), action ? 6000 : 3500);
}

// Menus open under their trigger; they're plain elements filled by the caller.
export function openMenu(menu, trigger, align = 'auto') {
  closeMenus();
  menu.classList.add('open');
  const par = menu.offsetParent || document.body, pr = par.getBoundingClientRect(), tr = trigger.getBoundingClientRect();
  let left = tr.left - pr.left, top = tr.bottom - pr.top + 8;
  if (align === 'end' || left + menu.offsetWidth > par.offsetWidth - 10) left = tr.right - pr.left - menu.offsetWidth;
  if (top + menu.offsetHeight > par.offsetHeight - 10) top = tr.top - pr.top - menu.offsetHeight - 8;
  menu.style.left = Math.max(10, left) + 'px';
  menu.style.top = Math.max(10, top) + 'px';
}
export const closeMenus = () => document.querySelectorAll('.menu.open').forEach(m => m.classList.remove('open'));

document.addEventListener('click', e => {
  if (!e.target.closest('.menu, [data-menu]') || e.target.closest('.menu > button, .menu > a')) closeMenus();
  // single-choice groups: <div data-group><button aria-pressed>
  const g = e.target.closest('[data-group] > button');
  if (g && !g.disabled) {
    g.parentElement.querySelectorAll(':scope > [aria-pressed]').forEach(b => b.setAttribute('aria-pressed', b === g));
    g.parentElement.dispatchEvent(new CustomEvent('pick', { detail: g }));
  }
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  closeMenus();
  const open = [...document.querySelectorAll('[data-dialog]:not([hidden])')].pop();
  if (open) open.hidden = true;
});

let sheets = 0;
// A sheet (modal dialog) built from HTML. Resolves with the value given to close(), or null on cancel.
export function sheet({ title, sub = '', body, ok = t('save'), danger = false, width = 440, cls = '', bare = false, onOpen, value }) {
  return new Promise(resolve => {
    const scrim = document.createElement('div');
    scrim.className = 'scrim';
    scrim.dataset.dialog = '';
    const hid = `sh${++sheets}`;
    scrim.innerHTML = `<form class="sheet ${cls}" style="width:min(100%,${width}px)" novalidate role="dialog" aria-modal="true" aria-labelledby="${hid}">
      <div class="sheet-head"><div><h2 id="${hid}">${esc(title)}</h2>${sub ? `<p>${esc(sub)}</p>` : ''}</div>
        <button class="icon-btn" type="button" data-x aria-label="${esc(t('close'))}">${icon('x')}</button></div>
      ${bare ? body : `<div class="sheet-body">${body}</div>`}
      <p class="sheet-err" role="alert"></p>
      <div class="sheet-foot"><span class="grow"></span>
        <button class="btn quiet" type="button" data-x>${esc(t('cancel'))}</button>
        ${ok ? `<button class="btn ${danger ? 'danger-fill' : 'primary'}">${esc(ok)}</button>` : ''}</div>
    </form>`;
    const form = scrim.querySelector('form');
    const back = document.activeElement; // focus returns here when the sheet closes
    const close = v => { scrim.remove(); back?.focus?.(); resolve(v); };
    // Keep Tab inside the sheet while it's open.
    form.addEventListener('keydown', e => {
      if (e.key !== 'Tab') return;
      const f = [...form.querySelectorAll('button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])')].filter(x => !x.disabled && !x.hidden && x.offsetParent);
      if (!f.length) return;
      const [first, last] = [f[0], f.at(-1)];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    const ctl = { form, close, error: msg => { scrim.querySelector('.sheet-err').textContent = msg; } };
    scrim.addEventListener('click', e => { if (e.target === scrim || e.target.closest('[data-x]')) close(null); });
    // Escape handler above only hides; watch for that and resolve too.
    new MutationObserver(() => { if (scrim.hidden) close(null); }).observe(scrim, { attributes: true, attributeFilter: ['hidden'] });
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const btn = form.querySelector('.sheet-foot button:last-child');
      btn.disabled = true;
      try { const v = value ? await value(ctl) : true; if (v !== undefined) close(v); }
      catch (err) { ctl.error(err?.message || String(err)); }
      finally { btn.disabled = false; }
    });
    document.querySelector('.screen').append(scrim);
    onOpen?.(ctl);
    form.querySelector('input:not([type=hidden]):not([hidden]), select, textarea')?.focus();
  });
}

export const ask = (title, { label = '', initial = '', ok = t('save'), sub = '' } = {}) => sheet({
  title, sub, ok,
  body: `<input class="field" name="v" value="${esc(initial)}" aria-label="${esc(label || title)}" maxlength="200" autocomplete="off">`,
  onOpen: ({ form }) => form.v.select(),
  value: ({ form }) => form.v.value.trim() || undefined,
});

export const confirmSheet = (title, text, ok, danger = true) => sheet({ title, body: `<p class="sheet-text">${esc(text)}</p>`, ok, danger });

// "2 h ago", "Yesterday", "Mon", "12 Nov" in the UI language.
export function when(ms) {
  if (!ms) return '';
  const lang = document.documentElement.lang || 'en';
  const diff = Date.now() - ms, min = 60_000, day = 864e5;
  const rel = new Intl.RelativeTimeFormat(lang, { numeric: 'auto', style: 'short' });
  if (diff < min) return t('justNow');
  if (diff < 60 * min) return rel.format(-Math.round(diff / min), 'minute');
  const d = new Date(ms), today = new Date(); today.setHours(0, 0, 0, 0);
  if (d >= today) return rel.format(-Math.round(diff / (60 * min)), 'hour');
  if (d >= today - day) return rel.format(-1, 'day');
  if (d >= today - 6 * day) return d.toLocaleDateString(lang, { weekday: 'short' });
  return d.toLocaleDateString(lang, { day: 'numeric', month: 'short', ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) });
}
