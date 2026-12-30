// The page's one storage space, set by main.js before the app loads. Modules take storage from here, never from window, so nothing can read another account's keys.
import { whoIsHere, scopedStorage, dropOtherSessionKeys, sameAccount, confirmedFetch, SIGNED_IN_KEY, SIGNED_OUT } from './account.js';

let raw = null, local = scopedStorage(null, null), session = local, me = { state: 'local' };
export const localStore = () => local, sessionStore = () => session, account = () => me;
const ask = () => whoIsHere({ protocol: location.protocol, offline: document.documentElement.dataset.build === 'offline', fetchImpl: (...a) => fetch(...a) });

export async function openSpace() {
  const got = await ask();
  if (got.state !== 'local' && got.state !== 'account') return got;
  let ss = null; try { raw = window.localStorage; } catch { /* denied */ } try { ss = window.sessionStorage; } catch { /* denied */ }
  me = got; local = scopedStorage(raw, got.tag ?? null); session = scopedStorage(ss, got.tag ?? null);
  if (got.tag) { try { if (ss) dropOtherSessionKeys(ss, got.tag); if (raw && raw.getItem(SIGNED_IN_KEY) !== got.tag) raw.setItem(SIGNED_IN_KEY, got.tag); } catch { /* full: other tabs still check when they are looked at */ } }
  return got;
}

// A hosted page stays open only while its account can be verified. Wi-Fi on a site drops, so a check without an answer is repeated before the page is
// covered; sending waits for a clear yes either way (confirmMe). A page covered for want of an answer never writes again, but keeps asking and says
// 'back' once the same account is confirmed, so it can be reloaded. Another account or a sign-out covers it at once and for good.
const RETRY = [1000, 3000], RECHECK = 15000;
let onChange = () => {}, retrying = null, recheck = null, lost = false; // lost: covered because nobody answered
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function lockSpace(now) {
  if (local.locked) { if (lost && now.state !== 'unknown') { lost = false; clearInterval(recheck); onChange(now); } return; }
  if (now.state === 'unknown') { lost = true; recheck = setInterval(askBack, RECHECK); }
  local.lock(); session.lock(); window.dispatchEvent(new Event('openplan-account-lock')); onChange(now);
}
async function askBack() {
  const now = await ask(); if (!lost || now.state === 'unknown') return;
  lockSpace(sameAccount(me, now) ? { state: 'back' } : now);
}
function doubt(now) {
  if (now.state !== 'unknown') return lockSpace(now);
  retrying ??= (async () => {
    for (const ms of RETRY) { await sleep(ms); if (local.locked) break; now = await ask(); if (now.state !== 'unknown') break; }
    retrying = null; if (!local.locked && !sameAccount(me, now)) lockSpace(now);
  })();
}
export async function stillMe() {
  if (me.state !== 'account') return true;
  if (local.locked) { if (lost) await askBack(); return false; }
  const now = await ask();
  if (sameAccount(me, now)) return !local.locked;
  doubt(now); return false;
}
// True only when the site confirms, now, that this is still the account the page was opened for. Without accounts (offline build) there is nobody to confuse.
export async function confirmMe() {
  if (me.state === 'local') return true;
  if (local.locked) return false;
  const now = await ask(); if (sameAccount(me, now)) return !local.locked;
  doubt(now);
  return false;
}
export const sendFetch = confirmedFetch(confirmMe, (...a) => fetch(...a));
export function watchAccount(fn) {
  onChange = fn; if (me.state !== 'account') return;
  let channel = null;
  try { if (typeof BroadcastChannel === 'function') channel = new BroadcastChannel('openplan-account'); } catch { /* storage events remain available */ }
  channel?.addEventListener('message', (event) => { if (event.data === SIGNED_OUT) lockSpace({ state: 'signed-out' }); });
  document.addEventListener('click', (event) => {
    const link = event.target.closest?.('a[href="/auth/logout"]');
    if (!link) return;
    try { raw?.setItem(SIGNED_IN_KEY, SIGNED_OUT); } catch { /* broadcast also covers denied storage */ }
    try { channel?.postMessage(SIGNED_OUT); } catch { /* storage event already sent */ }
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) stillMe(); });
  window.addEventListener('online', stillMe); window.addEventListener('focus', stillMe); window.addEventListener('pageshow', (e) => { if (e.persisted) stillMe(); });
  window.addEventListener('storage', (e) => {
    if (e.key === SIGNED_IN_KEY && e.newValue === SIGNED_OUT) lockSpace({ state: 'signed-out' });
    else if (e.key === SIGNED_IN_KEY && e.newValue && e.newValue !== me.tag) lockSpace({ state: 'account', tag: e.newValue });
    else if (e.key === SIGNED_IN_KEY || e.key === null) stillMe();
  });
}
// Another tab changed one of this space's keys: fn gets the plain name, or null when everything was cleared.
export const onOtherTab = (fn) => window.addEventListener('storage', (e) => { if (e.key === null) fn(null); else { const n = local.nameOf(e.key); if (n) fn(n); } });
