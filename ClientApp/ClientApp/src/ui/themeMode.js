// DARK1 (owner, 27 Dec 2026): light or dark colours, chosen on each device (the counter may be light and the bar dark). The colours are
// in dark.css. Pages for guests, the website and everything that is printed stay light.
const KEY = 'pos-theme';
const ALWAYS_LIGHT = /^\/(?:$|(?:terms|privacy|pricing|print|t|feedback|bill|retail\/display)(?:\/|$))/;

export const isDark = () => {
  try { return localStorage.getItem(KEY) === 'dark'; } catch { return false; }
};

const show = (dark) => {
  if (dark) document.documentElement.dataset.bsTheme = 'dark';
  else delete document.documentElement.dataset.bsTheme;
};

export const applyTheme = (pathname = window.location.pathname) => show(isDark() && !ALWAYS_LIGHT.test(pathname));

export const setDark = (on) => {
  try { localStorage.setItem(KEY, on ? 'dark' : 'light'); } catch { /* only until the page is opened again */ }
  show(on);
};

// Once at the start: before the first picture, when another window of this device changes it, and light while a page is printed.
export function installTheme() {
  applyTheme();
  window.addEventListener('storage', (e) => { if (e.key === KEY) applyTheme(); });
  window.addEventListener('beforeprint', () => show(false));
  window.addEventListener('afterprint', () => applyTheme());
}
