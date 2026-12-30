// The sign-in check on an open page: one failed answer must not close it for good, and a changed account must close it at once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { accountTag, tileLoader, SIGNED_IN_KEY, SIGNED_OUT } from '../src/account.js';

// The account digest runs on a worker thread, so wait for it rather than for a number of turns.
let digests = 0; const digest = crypto.subtle.digest.bind(crypto.subtle);
crypto.subtle.digest = async (...a) => { digests++; try { return await digest(...a); } finally { digests--; } };
const flush = async () => { for (let quiet = 0; quiet < 20; quiet = digests ? 0 : quiet + 1) await new Promise((r) => setImmediate(r)); };
let n = 0;
async function page(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const on = {}, listen = (k, f) => (on[k] ??= []).push(f), map = new Map(), seen = [], s = { status: 200, user: 'ann@example.com', asks: 0 };
  const store = { get length() { return map.size; }, key: (i) => [...map.keys()][i] ?? null, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
  const fakes = { window: { localStorage: store, sessionStorage: store, addEventListener: listen, dispatchEvent() {} }, document: { documentElement: { dataset: { build: 'hosted' } }, hidden: false, addEventListener: listen }, location: { protocol: 'https:' }, BroadcastChannel: undefined,
    fetch: async () => { s.asks++; return { ok: s.status === 200, status: s.status, json: async () => ({ user: s.user }) }; } };
  const old = Object.keys(fakes).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  for (const [k, value] of Object.entries(fakes)) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  t.after(() => { for (const [k, d] of old) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; });
  const space = await import(`../src/space.js?${n++}`); assert.equal((await space.openSpace()).state, 'account'); space.watchAccount((now) => seen.push(now.state));
  return { s, seen, space, fire: async (k, e = {}) => { for (const f of on[k] ?? []) f(e); await flush(); }, wait: async (ms) => { t.mock.timers.tick(ms); await flush(); } };
}

test('one failed check leaves the page open, sends nothing meanwhile, and is over when the next answer is good', async (t) => {
  const p = await page(t); p.s.status = 503; await p.fire('focus'); assert.deepEqual(p.seen, []); assert.equal(p.space.localStore().locked, false);
  assert.equal(await p.space.confirmMe(), false, 'nothing is sent without a clear yes'); await flush(); assert.deepEqual(p.seen, []);
  p.s.status = 200; await p.wait(1000); await p.wait(60000); assert.deepEqual(p.seen, []); assert.equal(await p.space.confirmMe(), true);
});
test('checks that keep failing cover the page, and it comes back by itself once the same account is confirmed', async (t) => {
  const p = await page(t); p.s.status = 503; await p.fire('focus'); await p.wait(1000); assert.deepEqual(p.seen, []); await p.wait(3000); assert.deepEqual(p.seen, ['unknown']); assert.equal(p.space.localStore().locked, true);
  await p.wait(15000); assert.deepEqual(p.seen, ['unknown']); p.s.status = 200; await p.fire('online'); assert.deepEqual(p.seen, ['unknown', 'back']); assert.equal(p.space.localStore().locked, true, 'this page never writes again: it is reloaded');
  const asks = p.s.asks; await p.wait(60000); assert.equal(p.s.asks, asks, 'and stops asking');
});
test('covered after failed checks, then another account or nobody: the page says so and does not come back', async (t) => {
  const p = await page(t); p.s.status = 503; await p.fire('focus'); await p.wait(1000); await p.wait(3000); p.s.status = 200; p.s.user = 'ben@example.com'; await p.wait(15000); assert.deepEqual(p.seen, ['unknown', 'account']);
  p.s.user = 'ann@example.com'; await p.wait(60000); await p.fire('focus'); assert.deepEqual(p.seen, ['unknown', 'account']);
});
test('another account, a sign-out, or a sign-out mark covers the page at once, also in the middle of a retry', async (t) => {
  for (const [go, want] of [[async (p) => { p.s.user = 'ben@example.com'; await p.fire('focus'); }, 'account'], [async (p) => { p.s.status = 401; await p.fire('focus'); }, 'signed-out'], [async (p) => { p.s.status = 503; await p.fire('focus'); await p.fire('storage', { key: SIGNED_IN_KEY, newValue: SIGNED_OUT }); }, 'signed-out']]) await t.test(want, async (u) => {
    const p = await page(u); await go(p); assert.deepEqual(p.seen, [want]); assert.equal(p.space.localStore().locked, true); p.s.status = 200; p.s.user = 'ann@example.com'; await p.wait(1000); await p.wait(3000); await p.wait(60000); assert.deepEqual(p.seen, [want]);
  });
  assert.equal((await accountTag('Ann@Example.com ')), await accountTag('ann@example.com'));
});
test('map tiles get their address only after the account is confirmed, and none do once the page is locked', async () => {
  let ok = true, asked = 0, go; const t = tileLoader({ confirm: () => { asked++; return new Promise((r) => { go = () => r(ok); }); }, make: () => ({ isConnected: true }) }), tick = () => new Promise((r) => setTimeout(r));
  const a = t.get('u/a'), b = t.get('u/b'); const p = t.load(); t.load(); assert.equal(a.src, undefined); assert.equal(asked, 1, 'one question while one is open'); go(); await p; assert.deepEqual([a.src, b.src], ['u/a', 'u/b']);
  assert.equal(t.get('u/a'), a, 'a tile already shown is reused, not asked for again'); await t.load(); assert.equal(asked, 1);
  const c = t.get('u/c'); ok = false; const q = t.load(); go(); await q; assert.equal(c.src, undefined);
  const d = t.get('u/d'); ok = true; const r = t.load(); t.clear(); go(); await r; await tick(); assert.equal(d.src, undefined, 'locked while the answer was on its way'); assert.equal(t.get('u/e'), null); await t.load(); assert.equal(asked, 3);
  const gone = tileLoader({ confirm: async () => true, make: () => ({ isConnected: false }) }), e = gone.get('u/e'); await gone.load(); assert.equal(e.src, undefined, 'a tile panned out of view is not fetched');
  const failing = tileLoader({ confirm: async () => { throw new Error('x'); }, make: () => ({ isConnected: true }) }), f = failing.get('u'); await failing.load(); assert.equal(f.src, undefined);
});
