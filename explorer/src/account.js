// Who this page works for, settled before anything saved is read. On a host with sign-in each account has its own keys in browser storage,
// `openplan.a.<sha256 of the user>.<name>` for what the code calls `openplan.<name>`. The offline file, and a host with no sign-in, use the
// plain names. Those plain names on a host with sign-in are quarantined: their owner cannot be verified.
// This separates people by accident-proof naming, not by secrecy: whoever can open this browser's developer tools can read all of it.
const ROOT = 'openplan.';
export const ACCOUNT_PREFIX = 'openplan.a.';
export const SIGNED_IN_KEY = 'openplan.signedin'; // digest of the last account that opened this site here; a change tells other tabs to check
export const SIGNED_OUT = 'signed-out';
export async function accountTag(user) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(user).trim().toLowerCase()));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// `offline` is what the build says it is (build.mjs, site/build.mjs). Only an offline build may work without an account; the hosted one opens nothing
// unless the gate names somebody, so a missing or broken /auth/me can never lead to the shared plain names.
// { state: 'local' } no accounts here · { state: 'account', user, tag } · { state: 'signed-out' } · { state: 'unknown' } could not tell, so nothing may be opened
export async function whoIsHere({ protocol, offline = false, fetchImpl }) {
  if (offline && !/^https?:$/.test(protocol)) return { state: 'local' };
  try {
    const r = await fetchImpl('/auth/me', { credentials: 'same-origin', cache: 'no-store' });
    if (offline && r.status === 404) return { state: 'local' }; // the offline build on a plain web server, such as serve.mjs
    if (r.status === 401) return { state: 'signed-out' };
    const user = r.ok ? (await r.json())?.user : null;
    return typeof user === 'string' && user.trim() ? { state: 'account', user, tag: await accountTag(user) } : { state: 'unknown' };
  } catch { return { state: 'unknown' }; }
}

export const sameAccount = (me, now) => me.state === 'account' && now.state === 'account' && now.tag === me.tag;
// fetch for anything that carries a design or an account's data off the page: asks who is signed in first, and sends nothing without a clear yes.
export const confirmedFetch = (confirm, send) => async (...args) => {
  if (!(await confirm())) throw Object.assign(new Error('Your sign-in could not be confirmed. Nothing was sent. Reload the page and try again.'), { name: 'NotConfirmed' });
  return send(...args);
};

// Map tiles are plain images, so confirmedFetch cannot stop them, and a tile's address says where the site is. An image gets its address only after the
// account is confirmed; the ones already shown are reused while the map is dragged. After clear() (the page locked) no image is made or loaded.
export function tileLoader({ confirm, make, keep = 400 }) {
  const tiles = new Map(); let asking = null, closed = false;
  return {
    get(url) { if (closed) return null; let t = tiles.get(url); if (!t) { if (tiles.size >= keep) for (const [u, x] of tiles) if (!x.isConnected) tiles.delete(u); tiles.set(url, t = make()); } return t; },
    load() {
      if (closed || ![...tiles.values()].some((t) => !t.src && t.isConnected !== false)) return asking ?? Promise.resolve();
      return asking ??= (async () => {
        let ok = false; try { ok = await confirm(); } catch { /* not confirmed */ }
        asking = null; if (ok && !closed) for (const [url, t] of tiles) if (!t.src && t.isConnected !== false) t.src = url;
      })();
    },
    clear() { closed = true; tiles.clear(); },
  };
}

// A view of browser storage for one account (or the plain names when tag is null). Code on top of it keeps using the plain names.
export function scopedStorage(raw, tag) {
  const pre = tag ? `${ACCOUNT_PREFIX}${tag}.` : ROOT, full = (k) => (k.startsWith(ROOT) ? pre + k.slice(ROOT.length) : pre + k);
  const nameOf = (k) => (k?.startsWith(pre) && (tag || !k.startsWith(ACCOUNT_PREFIX)) ? ROOT + k.slice(pre.length) : null); // the plain name of one of this view's keys
  const names = () => { const out = []; for (let i = 0; i < (raw?.length ?? 0); i++) { const n = nameOf(raw.key(i)); if (n) out.push(n); } return out; };
  let locked = false;
  return {
    available: !!raw, nameOf, get locked() { return locked; }, lock() { locked = true; },
    get length() { return locked ? 0 : names().length; }, key: (i) => (locked ? null : names()[i] ?? null),
    getItem: (k) => (locked || !raw ? null : raw.getItem(full(k))),
    setItem: (k, v) => { if (locked) throw new Error('The signed-in account changed, so this page no longer saves.'); if (!raw) throw new Error('Browser storage is unavailable.'); raw.setItem(full(k), v); },
    removeItem: (k) => { if (!locked) raw?.removeItem(full(k)); },
  };
}
// The assistant's key lasts for the tab's session; another account's, or one from before accounts were separated, goes as soon as this account opens the page.
export function dropOtherSessionKeys(raw, tag) {
  const mine = `${ACCOUNT_PREFIX}${tag}.`, out = []; for (let i = 0; i < raw.length; i++) { const k = raw.key(i); if (k?.startsWith(ROOT) && !k.startsWith(mine)) out.push(k); }
  for (const k of out) raw.removeItem(k);
}
