// Microsoft 365 (Entra ID) sign-in gate for the hosted test build. Vercel Routing Middleware, in front of the static pages.
// Flow: authorization code + PKCE with response_mode=query (a GET redirect, so the SameSite=Lax transaction cookie arrives),
// confidential client, single tenant. Fails closed: with any setting missing or an empty allow-list, every page answers 503.
// Env: M365_TENANT_ID (directory GUID), M365_CLIENT_ID, M365_CLIENT_SECRET, SESSION_SECRET (32+ chars),
//      ALLOWED_USERS (comma-separated sign-in names, case-insensitive), PUBLIC_ORIGIN (optional, e.g. https://planner.example.org)
import { SignJWT, jwtVerify, createRemoteJWKSet } from 'jose';

// Same response as next() in @vercel/functions (continue to the static file), without that package's dependency tree.
const next = () => new Response(null, { headers: { 'x-middleware-next': '1' } });

const SESSION = 'op_session', TX = 'op_tx', SESSION_S = 8 * 3600, TX_S = 600;
const enc = new TextEncoder();
let jwks;

function settings(env = process.env) {
  const s = {
    tenant: (env.M365_TENANT_ID || '').toLowerCase(), client: env.M365_CLIENT_ID, secret: env.M365_CLIENT_SECRET, key: env.SESSION_SECRET || '',
    allowed: (env.ALLOWED_USERS || '').split(',').map((u) => u.trim().toLowerCase()).filter(Boolean), origin: env.PUBLIC_ORIGIN,
  };
  return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(s.tenant) && s.client && s.secret && s.key.length >= 32 && s.allowed.length ? s : null;
}

// Supabase Auth: an optional second sign-in provider. Present when SUPABASE_URL and SUPABASE_ANON_KEY are set.
// The anon key is public by design (Supabase serves it to browsers); the service role key, when set, is used
// only inside this middleware for the feedback table and is never sent to the browser.
// Env: SUPABASE_URL (https://<ref>.supabase.co), SUPABASE_ANON_KEY, SUPABASE_SERVICE_KEY (optional),
//      SUPABASE_ALLOWED_USERS (falls back to ALLOWED_USERS only when unset).
function supabase(env = process.env) {
  const url = (env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = env.SUPABASE_ANON_KEY || '';
  const service = env.SUPABASE_SERVICE_KEY || '';
  const allowed = (env.SUPABASE_ALLOWED_USERS ?? env.ALLOWED_USERS ?? '').split(',').map((u) => u.trim().toLowerCase()).filter(Boolean);
  return /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url) && key ? { url, key, service, allowed } : null;
}

const cookies = (req) => Object.fromEntries((req.headers.get('cookie') || '').split(/;\s*/).filter((c) => c.includes('='))
  .map((c) => [c.slice(0, c.indexOf('=')), c.slice(c.indexOf('=') + 1)]));
const cookie = (name, value, path, maxAge) => `${name}=${value}; Path=${path}; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// Only a same-site path survives: browsers drop tabs and newlines and read backslashes as slashes, so "/\t/evil" would become "//evil",
// and dot segments normalise "/.//evil" to "//evil". Leading slashes of the normalised result collapse to one.
function safePath(p) {
  if (!p || !p.startsWith('/') || /[\\\s\u0000-\u001f\u007f]/.test(p)) return '/';
  try {
    const u = new URL(p, 'https://gate.invalid');
    return u.origin === 'https://gate.invalid' ? '/' + (u.pathname + u.search).replace(/^\/+/, '') : '/';
  } catch { return '/'; }
}

// The product mark, brand/openplanrf-mark.svg: also the page's tab icon. A test compares the two.
const MARK = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path fill="#1C1E26" d="M0 0h64v64H0z"/><path fill="#C8372D" d="M8 8h48v48H8z"/><path fill="#EE9B2E" d="M8 8h48v30.39A42.8 42.8 0 0 1 38.39 56H8z"/><path fill="#A9C23F" d="M8 8h39.29A30.8 30.8 0 0 1 8 47.29z"/><path fill="#2FA45A" d="M8 8h26.01A18.8 18.8 0 0 1 8 34.01z"/><path fill="none" stroke="#F5F4EF" stroke-width="4.48" stroke-linecap="square" d="M35.84 56H8V8h48v48h-5.76"/><rect x="13.44" y="13.44" width="9.6" height="9.6" rx="1.12" fill="#F5F4EF"/></svg>';
function page(status, title, html, setCookies = []) {
  const headers = new Headers({ 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  for (const c of setCookies) headers.append('set-cookie', c);
  return new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title><link rel="icon" href="data:image/svg+xml,${encodeURIComponent(MARK)}">
<body style="font:15px/1.5 system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1rem"><div style="display:flex;align-items:center;gap:.6rem;font-weight:700;margin-bottom:1.6rem">${MARK.replace('<svg ', '<svg width="36" height="36" aria-hidden="true" ')} OpenplanRF</div><h1 style="font-size:1.15rem">${title}</h1><p>${html}</p>`, { status, headers });
}
function redirect(location, setCookies = []) {
  const headers = new Headers({ location, 'cache-control': 'no-store' });
  for (const c of setCookies) headers.append('set-cookie', c);
  return new Response(null, { status: 302, headers });
}

const sign = (claims, key, seconds) => new SignJWT(claims).setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime(`${seconds}s`).sign(enc.encode(key));
async function verify(token, key, use) {
  try {
    const { payload } = await jwtVerify(token, enc.encode(key), { algorithms: ['HS256'] });
    return payload.use === use ? payload : null;
  } catch { return null; }
}

export default async function middleware(request) {
  const s = settings();
  const sb = supabase();
  const key = s?.key || process.env.SESSION_SECRET || '';
  if ((!s && !sb) || key.length < 32) return page(503, 'Sign-in not configured', 'This test build stays closed until a sign-in provider is configured.');
  const url = new URL(request.url), origin = s?.origin || url.origin, jar = cookies(request);
  // The redirect URI is provider-specific: Entra uses /auth/callback, Supabase /auth/supabase/callback.
  if (url.pathname === '/auth/login') {
    const want = url.searchParams.get('provider');
    if (want === 'supabase' && sb) return supabaseLogin(sb, url, origin, key);
    if (want === 'microsoft' && s) return login(s, url, `${origin}/auth/callback`);
    // With both providers configured and none chosen, let the tester pick; with one, go straight to it.
    if (!want && s && sb) return chooser(url);
    if (s) return login(s, url, `${origin}/auth/callback`);
    return supabaseLogin(sb, url, origin, key);
  }
  if (url.pathname === '/auth/callback') return callback(s, url, jar, `${origin}/auth/callback`);
  if (url.pathname === '/auth/supabase/callback') return supabaseCallback(sb, url, jar, `${origin}/auth/supabase/callback`, key);
  if (url.pathname === '/auth/logout') return page(200, 'Signed out', `You are signed out of this test build. <a href="/">Sign in again</a>
<script>try { localStorage.setItem('openplan.signedin', 'signed-out'); } catch {} try { const channel = new BroadcastChannel('openplan-account'); channel.postMessage('signed-out'); channel.close(); } catch {}</script>`, [cookie(SESSION, '', '/', 0)]);
  // The allow-list is re-checked on every request, so removing a tester takes effect without waiting for the session to expire.
  const session = jar[SESSION] && (await verify(jar[SESSION], key, 'session'));
  // A legacy session without a provider cannot prove which allow-list applies. Require a fresh sign-in.
  const allowed = session?.provider === 'microsoft' ? s?.allowed ?? []
    : session?.provider === 'supabase' ? sb?.allowed ?? []
    : [];
  const ok = !!(session && typeof session.user === 'string' && allowed.includes(session.user));
  // Who is signed in, for the apps' account control. Never cached; an anonymous call gets 401 and no redirect.
  if (url.pathname === '/auth/me') return new Response(JSON.stringify({ user: ok ? session.user : null }), { status: ok ? 200 : 401, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  // Opt-in feedback storage. The caller is the signed-in tester; the write uses the server-side service key.
  if (url.pathname === '/api/feedback' && request.method === 'POST') return feedback(request, ok ? session : null, sb, [origin, url.origin]);
  if (ok) return next();
  return redirect(`/auth/login?next=${encodeURIComponent(url.pathname + url.search)}`);
}

function chooser(url) {
  const next = encodeURIComponent(safePath(url.searchParams.get('next')));
  const link = (label, query) => `<a href="/auth/login?${query}&amp;next=${next}" style="display:block;margin:.6rem 0;padding:.65rem 1rem;border:1px solid #1C1E26;color:#1C1E26;text-decoration:none">${label}</a>`;
  return page(200, 'Sign in to OpenplanRF', 'Choose how to sign in. Only people on the tester list get in.'
    + link('Continue with Microsoft 365', 'provider=microsoft') + link('Continue with Google', 'provider=supabase&amp;supabase_provider=google'));
}

async function login(s, url, redirectUri) {
  const state = random(), nonce = random(), verifier = random();
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(verifier))));
  const tx = await sign({ use: 'tx', provider: 'microsoft', state, nonce, verifier, next: safePath(url.searchParams.get('next')) }, s.key, TX_S);
  const auth = new URL(`https://login.microsoftonline.com/${s.tenant}/oauth2/v2.0/authorize`);
  auth.search = new URLSearchParams({
    client_id: s.client, response_type: 'code', response_mode: 'query', redirect_uri: redirectUri, scope: 'openid profile email',
    state, nonce, code_challenge: challenge, code_challenge_method: 'S256',
  });
  return redirect(auth.href, [cookie(TX, tx, '/auth', TX_S)]);
}

async function callback(s, url, jar, redirectUri) {
  const clearTx = cookie(TX, '', '/auth', 0);
  const fail = (why) => page(400, 'Sign-in failed', `${why} <a href="/auth/login">Try again</a>.`, [clearTx]);
  if (!s) return page(503, 'Sign-in not configured', 'Microsoft 365 sign-in is not configured for this build.', [clearTx]);
  const tx = jar[TX] && (await verify(jar[TX], s.key, 'tx'));
  const q = url.searchParams;
  if (q.get('error')) return fail('Microsoft did not complete the sign-in.');
  if (!tx || (tx.provider && tx.provider !== 'microsoft') || !q.get('code') || q.get('state') !== tx.state) return fail('The sign-in request expired or did not match.');
  const res = await fetch(`https://login.microsoftonline.com/${s.tenant}/oauth2/v2.0/token`, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: s.client, client_secret: s.secret, grant_type: 'authorization_code', code: q.get('code'), redirect_uri: redirectUri, code_verifier: tx.verifier, scope: 'openid profile email' }),
  }).catch(() => null);
  if (!res) return fail('Could not reach Microsoft to complete the sign-in.');
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.id_token) return fail('Microsoft refused the token exchange.');
  jwks ??= createRemoteJWKSet(new URL(`https://login.microsoftonline.com/${s.tenant}/discovery/v2.0/keys`));
  let claims;
  try {
    ({ payload: claims } = await jwtVerify(body.id_token, jwks, { issuer: `https://login.microsoftonline.com/${s.tenant}/v2.0`, audience: s.client, algorithms: ['RS256'] }));
  } catch { return fail('The identity token did not verify.'); }
  if (claims.nonce !== tx.nonce || String(claims.tid).toLowerCase() !== s.tenant) return fail('The identity token did not match this sign-in.');
  const user = String(claims.preferred_username || claims.email || '').toLowerCase();
  if (!s.allowed.includes(user)) return page(403, 'Not on the tester list', `${esc(user)} is signed in but is not on this build's tester list. Ask the owner to add you.`, [clearTx]);
  const session = await sign({ use: 'session', provider: 'microsoft', user, sub: claims.oid }, s.key, SESSION_S);
  return redirect(tx.next, [clearTx, cookie(SESSION, session, '/', SESSION_S)]);
}

// ---------- Supabase Auth (optional second provider) ----------
// The browser never sees the Supabase keys. The middleware holds the PKCE verifier in the same httpOnly
// transaction cookie Entra uses, exchanges the code server-side, checks the allow-list and issues our own
// session JWT. The Supabase access and refresh tokens are discarded; this build only needs the identity.
async function supabaseLogin(sb, url, origin, key) {
  const state = random(), nonce = random(), verifier = random();
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(verifier))));
  const tx = await sign({ use: 'tx', state, nonce, verifier, next: safePath(url.searchParams.get('next')), provider: 'supabase' }, key, TX_S);
  const auth = new URL(`${sb.url}/auth/v1/authorize`);
  auth.search = new URLSearchParams({
    provider: String(url.searchParams.get('supabase_provider') || 'google'),
    redirect_to: `${origin}/auth/supabase/callback`,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  return redirect(auth.href, [cookie(TX, tx, '/auth', TX_S)]);
}

async function supabaseCallback(sb, url, jar, redirectUri, key) {
  const clearTx = cookie(TX, '', '/auth', 0);
  const fail = (why) => page(400, 'Sign-in failed', `${why} <a href="/auth/login?provider=supabase">Try again</a>.`, [clearTx]);
  if (!sb) return page(503, 'Sign-in not configured', 'Supabase sign-in is not configured for this build.', [clearTx]);
  const tx = jar[TX] && (await verify(jar[TX], key, 'tx'));
  if (!tx || tx.provider !== 'supabase') return fail('The sign-in request expired or did not match.');
  if (url.searchParams.get('error')) return fail('The provider did not complete the sign-in.');
  const code = url.searchParams.get('code');
  if (!code) return fail('The provider did not return a code.');
  const res = await fetch(`${sb.url}/auth/v1/token?grant_type=authorization_code`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', apikey: sb.key },
    body: new URLSearchParams({ code, code_verifier: tx.verifier, redirect_uri: redirectUri }),
  }).catch(() => null);
  if (!res) return fail('Could not reach Supabase to complete the sign-in.');
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) return fail('Supabase refused the code exchange.');
  // The user endpoint confirms the account and gives the email the allow-list is keyed on.
  const userRes = await fetch(`${sb.url}/auth/v1/user`, { headers: { apikey: sb.key, authorization: `Bearer ${body.access_token}` } }).catch(() => null);
  const user = userRes && userRes.ok ? await userRes.json().catch(() => ({})) : {};
  const email = String(user.email || '').toLowerCase();
  if (!email) return fail('Supabase did not return an email for this account.');
  if (!sb.allowed.includes(email)) return page(403, 'Not on the tester list', `${esc(email)} is signed in but is not on this build's tester list. Ask the owner to add you.`, [clearTx]);
  const session = await sign({ use: 'session', provider: 'supabase', user: email, sub: user.id }, key, SESSION_S);
  return redirect(tx.next, [clearTx, cookie(SESSION, session, '/', SESSION_S)]);
}

// ---------- Feedback storage ----------
// The explorer's local feedback ledger can be copied to the server, opt-in. The caller is the signed-in
// tester (our own session JWT); the write uses the Supabase service role key, which never leaves the server.
// The payload is whatever the ledger holds: intent, verdict, note and action names. No design data, no
// coordinates and no room names are included.
async function feedback(request, session, sb, origins) {
  const json = (status, message, extra = {}) => new Response(JSON.stringify({ ok: status >= 200 && status < 300, message, ...extra }), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  if (!session) return json(401, 'Not signed in.');
  // Another site's page may neither name its own Origin nor send the plain-text body a browser lets through unasked.
  const from = request.headers.get('origin');
  if (from != null && !origins.includes(from)) return json(403, 'Feedback is only accepted from this site.');
  if (!/^application\/json\s*(;|$)/i.test(request.headers.get('content-type') || '')) return json(415, 'Feedback must be sent as JSON.');
  if (!sb?.service) return json(503, 'Feedback storage is not configured.');
  const maxBytes = 1024 * 1024;
  let body;
  try {
    const reader = request.body?.getReader();
    if (!reader) return json(400, 'Invalid JSON.');
    let size = 0, text = '';
    const decoder = new TextDecoder();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        return json(413, 'Feedback payload is too large.');
      }
      text += decoder.decode(value, { stream: true });
    }
    body = JSON.parse(text + decoder.decode());
  } catch { return json(400, 'Invalid JSON.'); }
  if (!body || !Array.isArray(body.entries) || body.entries.length > 200
      || (body.client != null && typeof body.client !== 'string')) {
    return json(400, 'Invalid feedback payload.');
  }
  // The browser ledger belongs to the account that loaded it. Compare that identity to this request's
  // signed session so signing into a different account in another tab cannot misattribute older feedback.
  if (typeof body.expectedUser !== 'string' || body.expectedUser.trim().toLowerCase() !== session.user) {
    return json(409, 'The signed-in account changed or could not be verified. Reload before syncing feedback.');
  }
  const entries = body.entries;
  const validText = (value) => value == null || typeof value === 'string';
  const validActions = (value) => value == null || (Array.isArray(value) && value.length <= 200
    && value.every((item) => typeof item === 'string'));
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)
        || !['intent', 'verdict', 'note'].every((key) => validText(entry[key]))
        || !validActions(entry.actions) || !validActions(entry.applied)
        || (entry.at != null && (!['string', 'number'].includes(typeof entry.at)
          || !Number.isFinite(new Date(entry.at).getTime())))) {
      return json(400, 'Invalid feedback entry.');
    }
  }
  if (!entries.length) return json(200, 'Nothing to store.', { stored: 0 });
  const rows = entries.map((e) => ({
    user_email: session.user,
    intent: String(e?.intent || '').slice(0, 60),
    verdict: String(e?.verdict || '').slice(0, 20),
    note: String(e?.note || '').slice(0, 2000),
    actions: Array.isArray(e?.actions) ? e.actions.map((a) => String(a).slice(0, 60)) : [],
    applied: Array.isArray(e?.applied) ? e.applied.map((a) => String(a).slice(0, 60)) : [],
    client: String(body?.client || '').slice(0, 200),
    at: new Date(e?.at ?? Date.now()).toISOString(),
  }));
  const res = await fetch(`${sb.url}/rest/v1/feedback`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: sb.service, authorization: `Bearer ${sb.service}`, prefer: 'return=minimal' },
    body: JSON.stringify(rows),
  }).catch(() => null);
  if (!res || !res.ok) return json(502, 'Could not store the feedback.');
  return json(200, 'Stored.', { stored: rows.length });
}
