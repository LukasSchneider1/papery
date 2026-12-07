import { api } from './api.js';
import { t } from './i18n.js';

for (const el of document.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
document.title = `Papery · ${t('login')}`;

const $ = id => document.getElementById(id);
const form = $('form'), msg = $('msg'), go = $('go');

// Already logged in (e.g. back button): straight to the app.
api('me').then(() => location.replace('./'), () => {});

// Two steps: name + password, then the 2FA code. "Back" returns to the first without a reload.
function step(code) {
  $('codeRow').hidden = $('codeNote').hidden = $('back').hidden = !code;
  $('nameRow').hidden = $('pwRow').hidden = code;
  msg.textContent = '';
}
$('back').addEventListener('click', () => { $('code').value = $('password').value = ''; step(false); $('password').focus(); });

form.addEventListener('submit', async e => {
  e.preventDefault();
  msg.textContent = '';
  go.disabled = true;
  try {
    const r = await api('login', { method: 'POST', body: { name: $('name').value, password: $('password').value, code: $('code').value || undefined } });
    if (r.usedRecovery) sessionStorage.setItem('papery-note', '1');
    location.replace('./');
  } catch (err) {
    if (err.data?.needCode) {
      // Password was right; ask for the second factor without making them retype it.
      step(true);
      if ($('code').value) msg.textContent = t('wrongCode');
      $('code').value = '';
      $('code').focus();
    } else {
      // Known answers in the UI language; anything else (e.g. the lockout time) as the server said it.
      msg.textContent = !err.status ? t('cantReach') : err.status === 401 ? t('wrongLogin') : err.message;
    }
  } finally {
    go.disabled = false;
  }
});
