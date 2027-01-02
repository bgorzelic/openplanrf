// What the desktop app serves and where a page may go. Kept apart from Electron so it can be tested with plain Node.
export const HOME = 'openplanrf://app/';

// The same limits the hosted planner has. The importer also runs WebAssembly and workers it carries inside itself (IFC, PDF, text recognition).
const COMMON = "default-src 'none'; style-src 'unsafe-inline'; font-src data: blob:; img-src 'self' data: blob: https:; connect-src 'self' data: blob: https: http://localhost:* http://127.0.0.1:*; frame-src 'self' blob:; base-uri 'none'; form-action 'none'";
const PAGES = {
  'planner.html': { type: 'text/html; charset=utf-8', csp: `${COMMON}; script-src 'unsafe-inline'` },
  'importer.html': { type: 'text/html; charset=utf-8', csp: `${COMMON}; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; worker-src blob:` },
  'LICENSES.txt': { type: 'text/plain; charset=utf-8', csp: "default-src 'none'; style-src 'unsafe-inline'" },
};

export function pageFor(url) {
  let u; try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'openplanrf:' || u.host !== 'app') return null;
  const file = u.pathname.slice(1);
  if (!Object.hasOwn(PAGES, file)) return null;
  return { file, headers: { 'content-type': PAGES[file].type, 'content-security-policy': PAGES[file].csp, 'x-content-type-options': 'nosniff' } };
}
export const isOurs = (url) => pageFor(url) !== null;
export const isWeb = (url) => { try { return ['https:', 'http:'].includes(new URL(url).protocol); } catch { return false; } };
