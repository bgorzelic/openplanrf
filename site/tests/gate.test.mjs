// The sign-in gate without the network: fail-closed, redirects, PKCE parameters, cookie scoping and session checks.
// The Microsoft token exchange itself is verified in the browser against the real tenant.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SignJWT, jwtVerify } from 'jose';

const TENANT = '00000000-1111-2222-3333-444444444444', KEY = 'k'.repeat(40), enc = new TextEncoder();
const env = { M365_TENANT_ID: TENANT, M365_CLIENT_ID: 'client-id', M365_CLIENT_SECRET: 'not-a-real-secret', SESSION_SECRET: KEY, ALLOWED_USERS: 'Tester@Example.com, other@example.org' };
const { default: gate } = await import('../../middleware.js');
const req = (path, cookie) => new Request(`https://op.example.com${path}`, { headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) } });
const sign = (claims, seconds = 60) => new SignJWT(claims).setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime(`${seconds}s`).sign(enc.encode(KEY));
const passes = (res) => res.headers.get('x-middleware-next') === '1';
const withEnv = (vars, fn) => async () => { const saved = { ...process.env }; Object.assign(process.env, vars); try { await fn(); } finally { process.env = saved; } };

test('closed with 503 until every setting is present', withEnv({ ...env, ALLOWED_USERS: '' }, async () => {
  assert.equal((await gate(req('/'))).status, 503);
  process.env.ALLOWED_USERS = env.ALLOWED_USERS; process.env.M365_TENANT_ID = 'common';
  assert.equal((await gate(req('/'))).status, 503, 'multi-tenant endpoints are refused');
}));

test('an anonymous page request goes to login and keeps the path', withEnv(env, async () => {
  const res = await gate(req('/import?x=1'));
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), '/auth/login?next=%2Fimport%3Fx%3D1');
}));

test('login sends PKCE S256 to the tenant authorize endpoint and scopes the transaction cookie to /auth', withEnv(env, async () => {
  const res = await gate(req('/auth/login?next=//evil.example'));
  const loc = new URL(res.headers.get('location'));
  assert.equal(loc.origin + loc.pathname, `https://login.microsoftonline.com/${TENANT}/oauth2/v2.0/authorize`);
  const p = loc.searchParams;
  assert.equal(p.get('code_challenge_method'), 'S256');
  assert.equal(p.get('response_mode'), 'query');
  assert.equal(p.get('redirect_uri'), 'https://op.example.com/auth/callback');
  const set = res.headers.get('set-cookie');
  assert.match(set, /^op_tx=[^;]+; Path=\/auth; Max-Age=600; HttpOnly; Secure; SameSite=Lax$/);
  const { payload } = await jwtVerify(set.slice(6, set.indexOf(';')), enc.encode(KEY));
  assert.equal(payload.state, p.get('state'));
  assert.equal(payload.next, '/', 'protocol-relative next is replaced');
}));

test('the after-login path never leaves the site', withEnv(env, async () => {
  const nextOf = async (n) => {
    const set = (await gate(req(`/auth/login?next=${encodeURIComponent(n)}`))).headers.get('set-cookie');
    return (await jwtVerify(set.slice(6, set.indexOf(';')), enc.encode(KEY))).payload.next;
  };
  for (const bad of ['//evil.example', '/\t/evil.example', '/\n/evil.example', '/\\evil.example', '/%0a', 'https://evil.example', '/ /evil.example', '/.//evil.example', '/..//evil.example', '/a/..//evil.example', '/%2e//evil.example']) {
    const n = await nextOf(bad);
    assert.ok(n === '/' || (!n.startsWith('//') && new URL(n, 'https://op.example.com').origin === 'https://op.example.com'), `${JSON.stringify(bad)} -> ${n}`);
  }
  assert.equal(await nextOf('/import?floor=2'), '/import?floor=2');
}));

test('a callback with a missing or mismatched state is refused before any token request', withEnv(env, async () => {
  assert.equal((await gate(req('/auth/callback?code=c&state=s'))).status, 400);
  const tx = await sign({ use: 'tx', state: 'right', nonce: 'n', verifier: 'v', next: '/' });
  assert.equal((await gate(req('/auth/callback?code=c&state=wrong', `op_tx=${tx}`))).status, 400);
}));

test('a valid session for an allowed user passes; removed users and transaction tokens do not', withEnv(env, async () => {
  assert.ok(passes(await gate(req('/', `op_session=${await sign({ use: 'session', provider: 'microsoft', user: 'tester@example.com' })}`))));
  assert.equal((await gate(req('/', `op_session=${await sign({ use: 'session', provider: 'microsoft', user: 'gone@example.com' })}`))).status, 302);
  assert.equal((await gate(req('/', `op_session=${await sign({ use: 'tx', user: 'tester@example.com' })}`))).status, 302);
  assert.equal((await gate(req('/', `op_session=${await sign({ use: 'session', provider: 'microsoft', user: 'tester@example.com' }, -10)}`))).status, 302, 'expired');
}));

test('/auth/me names the signed-in tester and refuses anyone else without a redirect', withEnv(env, async () => {
  const good = await sign({ use: 'session', provider: 'microsoft', user: 'tester@example.com', sub: 'oid' });
  const me = await gate(req('/auth/me', `op_session=${good}`));
  assert.equal(me.status, 200);
  assert.deepEqual(await me.json(), { user: 'tester@example.com' });
  assert.equal(me.headers.get('cache-control'), 'no-store');
  const anon = await gate(req('/auth/me'));
  assert.equal(anon.status, 401);
  assert.deepEqual(await anon.json(), { user: null });
  assert.equal(anon.headers.get('location'), null);
}));

test('/auth/logout clears the session cookie and does not redirect', withEnv(env, async () => {
  const res = await gate(req('/auth/logout'));
  assert.equal(res.status, 200);
  assert.match(res.headers.get('set-cookie'), /op_session=;.*Max-Age=0/);
  const html = await res.text();
  assert.match(html, /localStorage\.setItem\('openplan\.signedin', 'signed-out'\)/);
  assert.match(html, /BroadcastChannel\('openplan-account'\)/);
}));

// ---------- Supabase Auth (optional second provider) ----------
const SB = { ...env, SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co', SUPABASE_ANON_KEY: 'anon-key', SUPABASE_SERVICE_KEY: 'service-key', SUPABASE_ALLOWED_USERS: 'sb@example.com' };
const withFetch = (impl, fn) => async () => { const saved = globalThis.fetch; globalThis.fetch = impl; try { await fn(); } finally { globalThis.fetch = saved; } };
const sessionCookie = (res) => res.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith('op_session='));

test('supabase login redirects to the authorize endpoint with PKCE and scopes the transaction cookie to /auth', withEnv(SB, async () => {
  const res = await gate(req('/auth/login?provider=supabase&supabase_provider=github'));
  const loc = new URL(res.headers.get('location'));
  assert.equal(loc.origin + loc.pathname, 'https://abcdefghijklmnopqrst.supabase.co/auth/v1/authorize');
  const p = loc.searchParams;
  assert.equal(p.get('provider'), 'github');
  assert.equal(p.get('redirect_to'), 'https://op.example.com/auth/supabase/callback');
  assert.equal(p.get('code_challenge_method'), 'S256');
  assert.ok(p.get('code_challenge'));
  const set = res.headers.get('set-cookie');
  assert.match(set, /^op_tx=[^;]+; Path=\/auth;/);
  const { payload } = await jwtVerify(set.slice(6, set.indexOf(';')), enc.encode(KEY));
  assert.equal(payload.provider, 'supabase');
  assert.ok(payload.verifier);
}));

test('supabase callback with a missing or mismatched transaction is refused before any token request', withEnv(SB, async () => {
  assert.equal((await gate(req('/auth/supabase/callback?code=c&state=s'))).status, 400);
  const tx = await sign({ use: 'tx', state: 'right', nonce: 'n', verifier: 'v', next: '/', provider: 'entra' });
  assert.equal((await gate(req('/auth/supabase/callback?code=c&state=wrong', `op_tx=${tx}`))).status, 400);
}));

test('supabase callback exchanges the code, checks the allow-list and issues the same session JWT', withEnv(SB, withFetch(async (url, init) => {
  if (String(url).includes('/auth/v1/token')) {
    const body = new URLSearchParams(init.body);
    assert.equal(body.get('code'), 'c1');
    assert.equal(body.get('code_verifier'), 'v1');
    assert.equal(body.get('redirect_uri'), 'https://op.example.com/auth/supabase/callback');
    assert.equal(init.headers.apikey, 'anon-key');
    return { ok: true, json: async () => ({ access_token: 'at', refresh_token: 'rt' }) };
  }
  if (String(url).includes('/auth/v1/user')) {
    assert.equal(init.headers.authorization, 'Bearer at');
    return { ok: true, json: async () => ({ id: 'u1', email: 'sb@example.com' }) };
  }
  throw new Error(`unexpected fetch ${url}`);
}, async () => {
  const tx = await sign({ use: 'tx', state: 's', nonce: 'n', verifier: 'v1', next: '/import', provider: 'supabase' });
  const res = await gate(req('/auth/supabase/callback?code=c1&state=s', `op_tx=${tx}`));
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), '/import');
  const { payload } = await jwtVerify(sessionCookie(res).slice('op_session='.length), enc.encode(KEY));
  assert.equal(payload.use, 'session');
  assert.equal(payload.user, 'sb@example.com');
})));

test('supabase callback refuses an email that is not on the tester list', withEnv(SB, withFetch(async (url) => {
  if (String(url).includes('/auth/v1/token')) return { ok: true, json: async () => ({ access_token: 'at' }) };
  if (String(url).includes('/auth/v1/user')) return { ok: true, json: async () => ({ id: 'u2', email: 'stranger@example.com' }) };
  throw new Error(`unexpected fetch ${url}`);
}, async () => {
  const tx = await sign({ use: 'tx', state: 's', nonce: 'n', verifier: 'v', next: '/', provider: 'supabase' });
  const res = await gate(req('/auth/supabase/callback?code=c&state=s', `op_tx=${tx}`));
  assert.equal(res.status, 403);
  assert.match(await res.text(), /not on this build's tester list/);
})));

test('feedback: 401 without a session, 503 without a service key, and a stored row with both', withEnv(SB, withFetch(async (url, init) => {
  assert.equal(String(url), 'https://abcdefghijklmnopqrst.supabase.co/rest/v1/feedback');
  assert.equal(init.headers.apikey, 'service-key');
  const rows = JSON.parse(init.body);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].user_email, 'sb@example.com');
  assert.equal(rows[0].intent, 'checks');
  assert.equal(init.headers.prefer, 'return=minimal');
  return { ok: true, status: 201, json: async () => ({}) };
}, async () => {
  const post = (body, cookie) => gate(new Request('https://op.example.com/api/feedback', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) } }));
  assert.equal((await post({ entries: [] })).status, 401);

  const saved = process.env.SUPABASE_SERVICE_KEY; process.env.SUPABASE_SERVICE_KEY = '';
  const noKey = await post({ entries: [] }, `op_session=${await sign({ use: 'session', provider: 'supabase', user: 'sb@example.com' })}`);
  assert.equal(noKey.status, 503);
  process.env.SUPABASE_SERVICE_KEY = saved;

  const ok = await post({ entries: [{ intent: 'checks', verdict: 'wrong', at: 1 }], client: 'test', expectedUser: 'sb@example.com' }, `op_session=${await sign({ use: 'session', provider: 'supabase', user: 'sb@example.com' })}`);
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { ok: true, message: 'Stored.', stored: 1 });
})));

// ---------- Provider chooser ----------
test('with both providers and none chosen, login shows a chooser that keeps a safe next path', withEnv(SB, async () => {
  const res = await gate(req('/auth/login?next=%2Fimport'));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('set-cookie'), null, 'no transaction is started before a choice');
  const html = await res.text();
  assert.match(html, /provider=microsoft&amp;next=%2Fimport/);
  assert.match(html, /provider=supabase&amp;supabase_provider=google&amp;next=%2Fimport/);
  const evil = await (await gate(req('/auth/login?next=//evil.example'))).text();
  assert.doesNotMatch(evil, /evil\.example/);
}));

test('provider=microsoft goes straight to Entra when both are configured', withEnv(SB, async () => {
  const res = await gate(req('/auth/login?provider=microsoft'));
  assert.equal(new URL(res.headers.get('location')).origin, 'https://login.microsoftonline.com');
}));

test('with only Supabase configured, login goes straight to Supabase instead of failing', withEnv({ ...SB, M365_TENANT_ID: '', M365_CLIENT_ID: '', M365_CLIENT_SECRET: '' }, async () => {
  const res = await gate(req('/auth/login'));
  assert.equal(res.status, 302);
  assert.match(res.headers.get('location'), /^https:\/\/abcdefghijklmnopqrst\.supabase\.co\/auth\/v1\/authorize/);
}));

test('with only Microsoft configured, login still goes straight to Entra', withEnv(env, async () => {
  const res = await gate(req('/auth/login'));
  assert.equal(new URL(res.headers.get('location')).origin, 'https://login.microsoftonline.com');
}));

test('feedback denies revoked sessions before any backend write', withEnv(SB, withFetch(async () => {
  assert.fail('revoked user reached feedback backend');
}, async () => {
  const cookie = `op_session=${await sign({ use: 'session', provider: 'microsoft', user: 'revoked@example.com' })}`;
  const res = await gate(new Request('https://op.example.com/api/feedback', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ entries: [{ intent: 'checks' }] }) }));
  assert.equal(res.status, 401);
})));

test('provider-specific session policy is consistent on page, identity and feedback', withEnv(SB, withFetch(async () => ({ ok: true, status: 201 }), async () => {
  for (const [provider, user, permitted] of [
    ['microsoft', 'tester@example.com', true],
    ['supabase', 'sb@example.com', true],
    ['microsoft', 'sb@example.com', false],
    ['supabase', 'tester@example.com', false],
  ]) {
    const cookie = `op_session=${await sign({ use: 'session', provider, user })}`;
    assert.equal(passes(await gate(req('/', cookie))), permitted);
    assert.equal((await gate(req('/auth/me', cookie))).status, permitted ? 200 : 401);
    const feedback = await gate(new Request('https://op.example.com/api/feedback', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ expectedUser: user, entries: [{ intent: 'checks' }] }) }));
    assert.equal(feedback.status, permitted ? 200 : 401);
  }
})));

test('malformed feedback is rejected without a backend write', withEnv(SB, withFetch(async () => {
  assert.fail('malformed input reached feedback backend');
}, async () => {
  const cookie = `op_session=${await sign({ use: 'session', provider: 'supabase', user: 'sb@example.com' })}`;
  for (const body of [
    { entries: [{ at: 'invalid' }] },
    { entries: [{ actions: Array(201).fill('x') }] },
    { entries: [null] },
    { entries: 'invalid' },
    { entries: [{ note: { private: 'unexpected object' } }] },
  ]) {
    assert.equal((await gate(new Request('https://op.example.com/api/feedback', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ ...body, expectedUser: 'sb@example.com' }) }))).status, 400);
  }
})));

test('feedback never attributes a stale browser ledger to a different current session', withEnv(SB, withFetch(async () => {
  assert.fail('stale feedback reached storage');
}, async () => {
  const cookie = `op_session=${await sign({ use: 'session', provider: 'supabase', user: 'sb@example.com' })}`;
  for (const expectedUser of [undefined, null, 'tester@example.com']) {
    const body = JSON.stringify({ expectedUser, entries: [{ intent: 'checks' }] });
    const response = await gate(new Request('https://op.example.com/api/feedback', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body }));
    assert.equal(response.status, 409);
  }
})));

test('legacy sessions require reauthentication regardless of configured providers', withEnv(SB, async () => {
  const legacy = `op_session=${await sign({ use: 'session', user: 'tester@example.com' })}`;
  process.env.SUPABASE_ALLOWED_USERS = 'tester@example.com';
  assert.equal((await gate(req('/auth/me', legacy))).status, 401);
  process.env.M365_TENANT_ID = '';
  assert.equal((await gate(req('/auth/me', legacy))).status, 401);
  process.env.M365_TENANT_ID = TENANT;
  process.env.SUPABASE_URL = '';
  assert.equal((await gate(req('/auth/me', legacy))).status, 401);
}));

test('an explicitly empty Supabase allow-list revokes every Supabase session', withEnv({ ...SB, SUPABASE_ALLOWED_USERS: '' }, withFetch(async () => {
  assert.fail('revoked Supabase session reached feedback backend');
}, async () => {
  const cookie = `op_session=${await sign({ use: 'session', provider: 'supabase', user: 'tester@example.com' })}`;
  assert.equal((await gate(req('/auth/me', cookie))).status, 401);
  assert.equal((await gate(req('/', cookie))).status, 302);
  const feedback = await gate(new Request('https://op.example.com/api/feedback', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ entries: [{ intent: 'checks' }] }) }));
  assert.equal(feedback.status, 401);
  delete process.env.SUPABASE_ALLOWED_USERS;
  assert.equal((await gate(req('/auth/me', cookie))).status, 200, 'unset list retains documented fallback');
})));

test('feedback rejects oversized request bodies before sending data', withEnv(SB, withFetch(async () => {
  assert.fail('oversized request reached backend');
}, async () => {
  const cookie = `op_session=${await sign({ use: 'session', provider: 'supabase', user: 'sb@example.com' })}`;
  const request = new Request('https://op.example.com/api/feedback', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ entries: [{ note: 'x'.repeat(1024 * 1024) }] }) });
  assert.equal((await gate(request)).status, 413);
})));

test('feedback is refused from another site, and unless it is sent as JSON', withEnv(SB, async () => {
  const cookie = `op_session=${await sign({ use: 'session', provider: 'supabase', user: 'sb@example.com' })}`, body = JSON.stringify({ expectedUser: 'sb@example.com', entries: [{ intent: 'checks' }] });
  let writes = 0;
  const post = async (headers) => { let res; await withFetch(async () => { writes++; return { ok: true, status: 201 }; }, async () => { res = await gate(new Request('https://op.example.com/api/feedback', { method: 'POST', headers: { cookie, ...headers }, body })); })(); return res; };
  const json = { 'content-type': 'application/json; charset=utf-8' };
  for (const origin of ['https://evil.test', 'null', 'https://op.example.com.evil.test']) assert.equal((await post({ ...json, origin })).status, 403, origin);
  for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'application/jsonp']) assert.equal((await post({ 'content-type': type })).status, 415, type);
  assert.equal(writes, 0);
  assert.equal((await post({ ...json, origin: 'https://op.example.com' })).status, 200); assert.equal((await post(json)).status, 200); assert.equal(writes, 2);
}));
