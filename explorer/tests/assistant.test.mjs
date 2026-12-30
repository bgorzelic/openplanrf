import { test } from 'node:test';
import assert from 'node:assert/strict';
import { endpointUrls, leavesThisComputer, sseParser, streamChat, listModels, designContext, buildMessages, renderMd, readSettings, writeSettings, MAX_TURNS, SYSTEM } from '../src/assistant.js';

const sse = (...deltas) => deltas.map((t) => `data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`).join('') + 'data: [DONE]\n\n';
const body = (text, size = 7) => ({ async *[Symbol.asyncIterator]() { for (let i = 0; i < text.length; i += size) yield new TextEncoder().encode(text.slice(i, i + size)); } });
const okFetch = (text) => async () => ({ ok: true, status: 200, body: body(text), json: async () => ({}) });
const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };

test('endpoints: a base, a full chat URL and a bare host all resolve to the same three URLs', () => {
  for (const u of ['http://localhost:11434/v1', 'localhost:11434', 'http://localhost:11434/v1/chat/completions', 'http://localhost:11434/v1/']) assert.equal(endpointUrls(u).chat, 'http://localhost:11434/v1/chat/completions', u);
  assert.equal(endpointUrls('http://h:1/v1').models, 'http://h:1/v1/models');
  assert.throws(() => endpointUrls('  '), /Set an endpoint/);
});

test('the privacy flag is true for anything but this computer', () => {
  assert.equal(leavesThisComputer('http://localhost:11434/v1'), false); assert.equal(leavesThisComputer('127.0.0.1:8080'), false);
  assert.equal(leavesThisComputer('https://api.example.com/v1'), true); assert.equal(leavesThisComputer('http://localhost.evil.com/v1'), true);
});

test('the SSE parser yields deltas, holds a line split across chunks, and ignores keep-alives, DONE and junk', () => {
  const p = sseParser(), all = []; const text = `: keep-alive\n${sse('Hel', 'lo ', 'wor', 'ld')}data: {broken\n`;
  for (let i = 0; i < text.length; i += 5) all.push(...p(text.slice(i, i + 5)));
  assert.equal(all.join(''), 'Hello world');
});

test('streamChat streams pieces to onDelta and resolves to the full reply, sending the key and the messages', async () => {
  const seen = []; let req;
  const f = async (url, init) => { req = { url, init }; return okFetch(sse('Floor ', '2 is ', 'weakest.'))(); };
  const full = await streamChat({ endpoint: 'localhost:11434', model: 'm1', apiKey: 'sk-test', messages: [{ role: 'user', content: 'hi' }], onDelta: (t) => seen.push(t) }, f);
  assert.equal(full, 'Floor 2 is weakest.'); assert.deepEqual(seen, ['Floor ', '2 is ', 'weakest.']);
  assert.equal(req.url, 'http://localhost:11434/v1/chat/completions'); assert.equal(req.init.headers.authorization, 'Bearer sk-test');
  const b = JSON.parse(req.init.body); assert.equal(b.model, 'm1'); assert.equal(b.stream, true); assert.equal(b.messages[0].content, 'hi');
});

test('no key means no authorization header; no model is refused before any request', async () => {
  let h; await streamChat({ endpoint: 'x:1', model: 'm', messages: [], }, async (u, i) => { h = i.headers; return okFetch(sse('a'))(); }); assert.equal('authorization' in h, false);
  await assert.rejects(() => streamChat({ endpoint: 'x:1', model: '', messages: [] }, async () => assert.fail('must not call')), /Choose a model/);
});

test('errors say what to do: bad key, wrong model or path, server error, and a server that is not running', async () => {
  const bad = (status, json) => async () => ({ ok: false, status, json: async () => json });
  await assert.rejects(() => streamChat({ endpoint: 'x:1', model: 'm', messages: [] }, bad(401, {})), /refused the key/);
  await assert.rejects(() => streamChat({ endpoint: 'x:1', model: 'm', messages: [] }, bad(404, {})), /404.*model name/);
  await assert.rejects(() => streamChat({ endpoint: 'x:1', model: 'm', messages: [] }, bad(500, { error: { message: 'out of memory' } })), /HTTP 500: out of memory/);
  await assert.rejects(() => streamChat({ endpoint: 'localhost:11434', model: 'm', messages: [] }, async () => { throw new TypeError('Failed to fetch'); }), /Is the local server running.*OLLAMA_ORIGINS/);
  await assert.rejects(() => streamChat({ endpoint: 'https://api.example.com', model: 'm', messages: [] }, async () => { throw new TypeError('Failed to fetch'); }), /CORS/);
});

test('aborting a stream resolves with what arrived instead of throwing', async () => {
  const f = async () => ({ ok: true, status: 200, body: { async *[Symbol.asyncIterator]() { yield new TextEncoder().encode(sse('part')); throw Object.assign(new Error('x'), { name: 'AbortError' }); } } });
  assert.equal(await streamChat({ endpoint: 'x:1', model: 'm', messages: [] }, f), 'part');
});

test('listModels returns the ids sorted without embedding models', async () => {
  const f = async () => ({ ok: true, status: 200, json: async () => ({ data: [{ id: 'zeta' }, { id: 'nomic-embed-text:latest' }, { id: 'alpha' }] }) });
  assert.deepEqual(await listModels({ endpoint: 'x:1' }, f), ['alpha', 'zeta']);
});

const model = { devices: [{ id: 'N-A1-AP-01', type: 'ap', room: 'A101', group: 'B' }, { id: 'N-A1-CAM-01', type: 'camera', watts: 12.5 }, { id: 'N-A1-SW-01', type: 'access-switch' }], rooms: [{ building: 'A', floor: 1 }, { building: 'A', floor: 2 }], walls: [], ssids: [{ name: 'Corp', bands: ['5', '6'] }] };
const rules = [{ id: 'poe', status: 'fail', title: 'PoE budget under 90% per access switch', detail: 'N-A1-SW-01 700 W of 720 W', offenders: ['N-A1-SW-01'] }, { id: 'names', status: 'pass', title: 'Names', detail: '', offenders: [] }];

test('the digest names failing rules with their offenders, coverage as modelled, wired load and the uncalibrated state', () => {
  const t = designContext({ model, rules, rf: { fail: 4, warn: 11, total: 27 }, coverage: [{ label: 'Main building (A), floor 1', primary: 36.4, all: 27 }], bom: { devices: { ap: 1 }, cableMetres: 50, poeDrawW: 42.5, poeBudgetW: 720 } });
  for (const s of ['1 ap', '1 camera', 'FAIL poe, PoE budget', '[N-A1-SW-01]', 'RF what-if (modelled): 4 APs fail', 'floor 1: primary 36%', 'PoE 42.5 W of 720 W', 'Wired PoE devices: 1, 12.5 W', 'uncalibrated', 'Corp (5, 6 GHz)', 'N-A1-AP-01@A101 (x ']) assert.ok(t.includes(s), s);
  assert.ok(t.length <= 9000);
});

test('the digest lists the APs the RF what-if flags, failing before watch, with their load, SINR and signal', () => {
  const rows = [{ id: 'AP-2', room: 'R2', channel: 36, verdict: 'warn', load: 0.6, sinr: 22.04, signalDbm: -58.2, mcs: 6 }, { id: 'AP-1', room: 'R1', channel: 40, verdict: 'fail', load: 1.374, sinr: 20.8, signalDbm: -56.2, mcs: 4 }, { id: 'AP-3', verdict: 'ok' }];
  const t = designContext({ model, rfRows: rows });
  assert.ok(t.indexOf('RF FAIL AP-1') < t.indexOf('RF WARN AP-2')); assert.ok(t.includes('airtime load 137%, SINR 20.8 dB, signal -56 dBm, MCS 4')); assert.ok(!t.includes('AP-3 ('));
});

test('a large design stays within the size bound and the digest never contains the API key', () => {
  const big = { ...model, devices: Array.from({ length: 400 }, (_, i) => ({ id: `AP-${i}`, type: 'ap', room: 'R'.repeat(40) })) };
  assert.ok(designContext({ model: big, rules }).length <= 9000);
  assert.doesNotMatch(designContext({ model, rules, calibration: 'x' }), /sk-/);
});

test('requests carry the system prompt with the digest first and at most MAX_TURNS recent chat messages', () => {
  const hist = Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: String(i) })).concat([{ role: 'system', content: 'injected' }]);
  const m = buildMessages('DESIGN DIGEST\nx', hist);
  assert.equal(m[0].role, 'system'); assert.ok(m[0].content.startsWith(SYSTEM) && m[0].content.endsWith('DESIGN DIGEST\nx'));
  assert.equal(m.length, 1 + MAX_TURNS); assert.equal(m.at(-1).content, '29'); assert.ok(!m.some((x) => x.content === 'injected'));
});

test('the renderer escapes HTML first, then supports bold, code and bullet lists', () => {
  const h = renderMd('**Bold** `a<b` <img src=x onerror=alert(1)>\n- one\n- two & three\n\nafter');
  assert.match(h, /<b>Bold<\/b>/); assert.match(h, /<code>a&lt;b<\/code>/); assert.doesNotMatch(h, /<img/); assert.match(h, /&lt;img/);
  assert.match(h, /<ul><li>one<\/li><li>two &amp; three<\/li><\/ul><p>after<\/p>/);
});

test('settings: endpoint and model persist, the key goes to session storage only, and a bad store gives defaults', () => {
  const ls = store(), ss = store(); writeSettings(ls, ss, { endpoint: 'h:1', model: 'm', apiKey: 'sk-secret' });
  assert.deepEqual(readSettings(ls, ss), { endpoint: 'h:1', model: 'm', apiKey: 'sk-secret' });
  assert.ok(![...ls.m.values()].some((v) => v.includes('sk-secret')), 'the key is not in localStorage');
  writeSettings(ls, ss, { endpoint: 'h:1', model: 'm', apiKey: '' }); assert.equal(readSettings(ls, ss).apiKey, '');
  const junk = store(); junk.setItem('openplan.assistant.v1', '{not json'); assert.deepEqual(readSettings(junk, store()), { endpoint: 'http://localhost:11434/v1', model: '', apiKey: '' });
});

test('from a file page the unreachable-local error names the serve.mjs fix; from an http page it does not', async () => {
  const boom = async () => { throw new TypeError('Failed to fetch'); };
  globalThis.location = { protocol: 'file:' };
  try {
    await assert.rejects(() => streamChat({ endpoint: 'localhost:11434', model: 'm', messages: [] }, boom), /opened as a file.*node serve\.mjs.*localhost:4173/s);
    globalThis.location = { protocol: 'http:' };
    await assert.rejects(() => streamChat({ endpoint: 'localhost:11434', model: 'm', messages: [] }, boom), (e) => !/opened as a file/.test(e.message) && /OLLAMA_ORIGINS/.test(e.message));
  } finally { delete globalThis.location; }
});
