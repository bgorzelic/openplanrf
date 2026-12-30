// Light or dark, for the page and for the maps on it. The choice lives in this browser; until one is made the page follows the system setting.
// The attribute is first set by the small script in template.html's head, so nothing paints in the wrong theme.
export const THEME_KEY = 'openplan.theme';
export const theme = () => (globalThis.document?.documentElement?.dataset?.theme === 'dark' ? 'dark' : 'light');
const listeners = new Set();
export const onTheme = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export function setTheme(next, storage) {
  document.documentElement.dataset.theme = next;
  if (storage) try { storage.setItem(THEME_KEY, next); } catch { /* storage denied: the choice lasts until reload */ }
  paintButtons(); for (const fn of listeners) fn(next);
}
function paintButtons() {
  const other = theme() === 'dark' ? 'light' : 'dark';
  for (const b of document.querySelectorAll('[data-theme-switch]')) { b.setAttribute('aria-label', `Switch to ${other} theme`); b.title = `Switch to ${other} theme`; b.querySelector('use')?.setAttribute('href', other === 'dark' ? '#i-moon' : '#i-sun'); }
}
export function initTheme() {
  let storage = null; try { storage = window.localStorage; } catch { /* private mode */ }
  for (const b of document.querySelectorAll('[data-theme-switch]')) b.addEventListener('click', () => setTheme(theme() === 'dark' ? 'light' : 'dark', storage));
  let chosen = null; try { chosen = storage?.getItem(THEME_KEY); } catch { /* denied */ }
  const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
  if (!chosen) mq?.addEventListener?.('change', (e) => { let c = null; try { c = storage?.getItem(THEME_KEY); } catch { /* denied */ } if (!c) setTheme(e.matches ? 'dark' : 'light'); });
  paintButtons();
}
