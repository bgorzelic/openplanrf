import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createProject, demoProject, emptyStore, readStore, writeStore, renameProject, bootProject, setOpenId, STORE_KEY, DAMAGED_PREFIX } from '../src/projects.js';
import { SIDECARS } from '../src/backup.js';
import { ACCOUNT_PREFIX, accountTag, whoIsHere, scopedStorage, dropOtherSessionKeys, sameAccount, confirmedFetch } from '../src/account.js';
import { syncFeedback } from '../src/feedback.js';

const mem = () => { const m = new Map(); return { map: m, get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } }; };
const put = (st, ...ps) => { const s = emptyStore(); s.projects = ps; writeStore(st, s); return st; };
const mine = (over = {}) => ({ ...createProject({ id: 'p-a', name: 'Alpha', scenario: 'office', floors: 1, now: 1000 }), ...over });
const A = await accountTag('ann@example.com'), B = await accountTag('ben@example.com');
const answer = (status, body) => async () => ({ status, ok: status === 200, json: async () => { if (body === undefined) throw new Error('not JSON'); return body; } });

test('an account is known by a digest that ignores case and spaces', async () => { assert.match(A, /^[0-9a-f]{64}$/); assert.notEqual(A, B); assert.equal(await accountTag(' Ann@Example.com'), A); });
test('who is here in the offline build: a file never asks, a server without sign-in is local, and anything unclear opens nothing', async () => {
  assert.deepEqual(await whoIsHere({ protocol: 'file:', offline: true, fetchImpl: () => { throw new Error('asked'); } }), { state: 'local' });
  const ask = (f) => whoIsHere({ protocol: 'https:', offline: true, fetchImpl: f });
  assert.deepEqual(await ask(answer(404)), { state: 'local' }); assert.deepEqual(await ask(answer(401, { user: null })), { state: 'signed-out' });
  assert.deepEqual(await ask(answer(200, { user: 'ann@example.com' })), { state: 'account', user: 'ann@example.com', tag: A });
  for (const f of [answer(200), answer(200, {}), answer(200, { user: ' ' }), answer(503, {}), async () => { throw new Error('offline'); }]) assert.deepEqual(await ask(f), { state: 'unknown' });
});
test('two accounts and the plain names never see each other, whatever the key', () => {
  const raw = mem(), a = scopedStorage(raw, A), b = scopedStorage(raw, B), plain = scopedStorage(raw, null);
  put(a, mine()); a.setItem('openplan.agent.policy.v1', '{}'); a.setItem(`${DAMAGED_PREFIX}1`, 'x');
  assert.ok([...raw.map.keys()].every((k) => k.startsWith(`${ACCOUNT_PREFIX}${A}.`)));
  for (const other of [b, plain]) { assert.equal(readStore(other).projects.length, 0); assert.equal(other.length, 0); assert.equal(other.key(0), null); }
  put(b, mine({ name: 'Beta' })); plain.setItem('openplan.open', 'x'); b.removeItem('openplan.agent.policy.v1');
  assert.equal(readStore(a).projects[0].name, 'Alpha'); assert.equal(a.getItem('openplan.agent.policy.v1'), '{}'); assert.equal(a.length, 3); assert.equal(a.getItem('openplan.open'), null);
  assert.equal(a.nameOf(`${ACCOUNT_PREFIX}${A}.projects.v1`), STORE_KEY); assert.equal(a.nameOf(`${ACCOUNT_PREFIX}${B}.projects.v1`), null); assert.equal(plain.nameOf(`${ACCOUNT_PREFIX}${A}.open`), null); assert.equal(plain.nameOf(STORE_KEY), STORE_KEY);
});
test('the plain names are today\'s keys, so the offline file keeps its projects', () => { const raw = put(mem(), mine()); assert.equal(readStore(scopedStorage(raw, null)).projects[0].name, 'Alpha'); });
test('a locked page neither reads nor writes', () => {
  const raw = mem(), a = put(scopedStorage(raw, A), mine()), before = JSON.stringify([...raw.map]); a.lock();
  assert.equal(a.getItem(STORE_KEY), null); assert.equal(a.length, 0); assert.throws(() => a.setItem('openplan.open', 'x'), /account changed/); a.removeItem(STORE_KEY); assert.equal(JSON.stringify([...raw.map]), before);
});
test('the assistant key of another account, or of nobody, does not outlive the change', () => {
  const ss = mem(); ss.setItem('openplan.assistant.key', '1'); ss.setItem(`${ACCOUNT_PREFIX}${A}.assistant.key`, '2'); ss.setItem(`${ACCOUNT_PREFIX}${B}.assistant.key`, '3'); ss.setItem('else', '4');
  dropOtherSessionKeys(ss, B); assert.deepEqual([...ss.map.keys()], [`${ACCOUNT_PREFIX}${B}.assistant.key`, 'else']);
});
test('the open project comes from this account only', () => {
  const raw = mem(), a = put(scopedStorage(raw, A), mine()); setOpenId(a, 'p-a'); const base = { rooms: [] };
  assert.equal(bootProject(a, base).__PROJECT__.id, 'p-a'); assert.deepEqual(bootProject(scopedStorage(raw, B), base), { __PROJECT__: null, __MODEL__: base, __RESET_MODEL__: null });
  put(a, demoProject(base, 1)); setOpenId(a, 'demo'); assert.equal(bootProject(a, base).__RESET_MODEL__, base);
});
test('the hosted build never falls back to the shared plain names, whatever the identity check answers or wherever it is opened', async () => {
  for (const f of [answer(404), answer(404, { user: 'ann@example.com' }), answer(500), answer(302), answer(200, {}), async () => { throw new Error('offline'); }]) for (const offline of [false, undefined])
    assert.deepEqual(await whoIsHere({ protocol: 'https:', offline, fetchImpl: f }), { state: 'unknown' });
  assert.deepEqual(await whoIsHere({ protocol: 'file:', offline: false, fetchImpl: async () => { throw new Error('x'); } }), { state: 'unknown' });
  assert.equal((await whoIsHere({ protocol: 'https:', offline: false, fetchImpl: answer(200, { user: 'ann@example.com' }) })).tag, A);
  const site = await readFile(new URL('../../site/build.mjs', import.meta.url), 'utf8'), build = await readFile(new URL('../build.mjs', import.meta.url), 'utf8');
  assert.match(site, /'--hosted'/); assert.match(build, /--hosted/); assert.match(await readFile(new URL('../template.html', import.meta.url), 'utf8'), /<html lang="en" data-build="hosted">/, 'a page built without a mode is hosted, so a mistake closes instead of opening');
});
test('legacy data is quarantined and only an explicit user-supplied backup can populate an account', async () => {
  const raw = put(mem(), mine(), mine({ id: 'p-b', name: 'Beta' }));
  raw.setItem(`${SIDECARS.bomEdits}p-a`, '[{"key":"k","qty":1}]');
  const before = JSON.stringify([...raw.map]);
  for (const tag of [A, B]) {
    const account = scopedStorage(raw, tag);
    assert.equal(readStore(account).projects.length, 0);
    assert.equal(account.getItem(`${SIDECARS.bomEdits}p-a`), null);
  }
  assert.equal(JSON.stringify([...raw.map]), before);
  const src = await readFile(new URL('../src/projects-ui.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /recoverLegacy|hasLegacy|rawStore/);
  const template = await readFile(new URL('../template.html', import.meta.url), 'utf8');
  assert.doesNotMatch(template, /plegacyform|plegacyname/);
});
test('nothing leaves the page unless the account is confirmed at that moment', async () => {
  const sent = [], go = async (...x) => { sent.push(x); return 'ok'; };
  await assert.rejects(confirmedFetch(async () => false, go)('/x', {}), /could not be confirmed.*Nothing was sent/); assert.equal(sent.length, 0);
  assert.equal(await confirmedFetch(async () => true, go)('/x', { a: 1 }), 'ok'); assert.deepEqual(sent, [['/x', { a: 1 }]]);
  const me = { state: 'account', user: 'ann@example.com', tag: A };
  for (const [now, same] of [[{ state: 'account', tag: A }, true], [{ state: 'account', tag: B }, false], [{ state: 'unknown' }, false], [{ state: 'signed-out' }, false], [{ state: 'local' }, false]]) assert.equal(sameAccount(me, now), same, now.state);
  const app = await readFile(new URL('../src/app.js', import.meta.url), 'utf8'), hero = await readFile(new URL('../src/hero-ui.js', import.meta.url), 'utf8'), agent = await readFile(new URL('../src/agent-panel.js', import.meta.url), 'utf8');
  assert.match(agent, /streamChat\(.*, sendFetch\)/); assert.match(agent, /listModels\(read\(\), sendFetch\)/); assert.match(app, /fetchOutdoorElevation\(.*fetchImpl: sendFetch/);
  assert.match(hero, /draftProject\(\{.*fetchImpl: sendFetch/); assert.match(hero, /listModels\(settings, sendFetch\)/); assert.match(agent, /await confirmMe\(\) \? await syncFeedback/);
});
test('feedback names the account whose ledger it is, and is not sent without one', async () => {
  let body = null; const fetchImpl = async (u, o) => { body = JSON.parse(o.body); return { ok: true, status: 200, json: async () => ({ stored: 1 }) }; };
  const none = await syncFeedback([{ intent: 'x', verdict: 'wrong' }], { fetchImpl }); assert.equal(none.ok, false); assert.equal(body, null);
  await syncFeedback([{ intent: 'x', verdict: 'wrong' }], { fetchImpl, expectedUser: 'ann@example.com' }); assert.equal(body.expectedUser, 'ann@example.com');
  const gone = await syncFeedback([{ intent: 'x', verdict: 'wrong' }], { expectedUser: 'ann@example.com', fetchImpl: async () => ({ ok: false, status: 409, json: async () => ({ message: 'The signed-in account changed.' }) }) }); assert.deepEqual([gone.ok, gone.status, gone.message], [false, 409, 'The signed-in account changed.']);
});
test('only the space module touches browser storage, and the app loads after it is settled', async () => {
  const dir = new URL('../src/', import.meta.url), bad = [];
  for (const f of await readdir(dir)) if (f.endsWith('.js') && !['space.js', 'theme.js'].includes(f)) { const code = (await readFile(new URL(f, dir), 'utf8')).replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, ''); if (/\b(localStorage|sessionStorage)\b/.test(code)) bad.push(f); }
  assert.deepEqual(bad, []);
  const t = await readFile(new URL('../template.html', import.meta.url), 'utf8'); assert.deepEqual([...t.matchAll(/(?:local|session)Storage\.\w+\('([^']+)'/g)].map((m) => m[1]), ['openplan.theme']);
  const main = await readFile(new URL('main.js', dir), 'utf8'); assert.doesNotMatch(main, /^import .*app\.js/m); assert.match(main, /return import\('\.\/app\.js'\)/);
  assert.match(await readFile(new URL('../build.mjs', import.meta.url), 'utf8'), /src\/main\.js/);
});
