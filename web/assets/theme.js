// Runs before first paint: theme and accent from the user's choice, else the system setting.
// Loaded as a file (not inline) because the CSP only allows scripts from 'self'.
(() => {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('papery-look')) || {}; } catch { /* private mode or bad value */ }
  const dark = saved.theme && saved.theme !== 'system' ? saved.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.dataset.accent = saved.accent || 'lime';
  // Touch-first devices hide keyboard hints; mouse/trackpad devices hide touch-only actions (scan, camera).
  document.documentElement.dataset.input = matchMedia('(pointer: coarse)').matches ? 'touch' : 'mouse';
})();
