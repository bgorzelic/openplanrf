// Light or dark, the same way the planner does it (explorer/src/theme.js) and under the same saved setting, so a choice made in either app holds in both.
// The attribute is first set by the small script in template.html's head, so nothing paints in the wrong look.
import { THEME_KEY } from './looks.mjs';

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
  // The planner open in another tab changed the look: follow it without a reload.
  window.addEventListener('storage', (e) => { if (e.key === THEME_KEY && (e.newValue === 'dark' || e.newValue === 'light')) setTheme(e.newValue); });
  paintButtons();
}
