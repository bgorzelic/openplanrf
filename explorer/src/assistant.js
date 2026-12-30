// The design assistant: a chat grounded in the open design, talking to any OpenAI-compatible endpoint (a local server by default).
// Pure and DOM-free so node tests cover it: the context digest, the request and its streamed reply, settings storage, and a small safe renderer.
// Privacy: the digest below is what leaves the page, and only to the endpoint the user set. The API key lives in sessionStorage, never in localStorage or the design.
export const DEFAULTS = { endpoint: 'http://localhost:11434/v1', model: '' };
export const MAX_TURNS = 12; // messages kept in each request, newest last
const KEY = 'openplan.assistant.v1', KEY_SECRET = 'openplan.assistant.key';

// ---------- settings ----------
export function readSettings(ls, ss = ls) {
  let s = {}; try { s = JSON.parse(ls.getItem(KEY) ?? '{}') || {}; } catch { s = {}; }
  let apiKey = ''; try { apiKey = ss.getItem(KEY_SECRET) ?? ''; } catch { apiKey = ''; }
  return { endpoint: typeof s.endpoint === 'string' && s.endpoint ? s.endpoint : DEFAULTS.endpoint, model: typeof s.model === 'string' ? s.model : DEFAULTS.model, apiKey };
}
export function writeSettings(ls, ss, { endpoint, model, apiKey }) {
  try { ls.setItem(KEY, JSON.stringify({ endpoint, model })); } catch { /* storage denied: lasts for the session */ }
  try { apiKey ? ss.setItem(KEY_SECRET, apiKey) : ss.removeItem(KEY_SECRET); } catch { /* same */ }
}

// ---------- endpoint ----------
// Accepts the base ("http://host:11434/v1"), the full chat URL, or a bare host:port. Returns { base, chat, models }.
export function endpointUrls(input) {
  let u = String(input ?? '').trim(); if (!u) throw new Error('Set an endpoint, for example http://localhost:11434/v1');
  if (!/^https?:\/\//i.test(u)) u = `http://${u}`;
  u = u.replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
  if (!/\/v1$/.test(u)) u += '/v1';
  return { base: u, chat: `${u}/chat/completions`, models: `${u}/models` };
}
const isLocal = (url) => /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(url);
export const leavesThisComputer = (endpoint) => { try { return !isLocal(endpointUrls(endpoint).base); } catch { return false; } };

const headers = (apiKey) => ({ 'content-type': 'application/json', ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) });
function explain(err, endpoint) {
  if (err.name === 'AbortError' || err.name === 'NotConfirmed') return err;
  if (err.status === 401 || err.status === 403) return Object.assign(new Error('The endpoint refused the key (HTTP ' + err.status + '). Check the API key.'), { cause: err });
  if (err.status === 404) return Object.assign(new Error('The endpoint answered 404: check the model name and that the URL ends in /v1.'), { cause: err });
  if (err.status) return Object.assign(new Error(`The endpoint answered HTTP ${err.status}${err.detail ? `: ${err.detail}` : ''}.`), { cause: err });
  const local = !leavesThisComputer(endpoint), fromFile = globalThis.location?.protocol === 'file:';
  if (local && fromFile) return Object.assign(new Error(`Could not reach ${endpoint}. If the server is running, the likely cause is that this page was opened as a file, which local model servers such as Ollama refuse by default. Serve it instead with "node serve.mjs" in the explorer folder and open http://localhost:4173 (no server setting needed), or set OLLAMA_ORIGINS="*" and restart the server.`), { cause: err });
  return Object.assign(new Error(`Could not reach ${endpoint}. ${local ? 'Is the local server running? A page opened from a file also needs the server to allow it (for Ollama: set OLLAMA_ORIGINS="*" and restart it).' : 'Check the address, your network, and that the server allows requests from this page (CORS).'}`), { cause: err });
}
async function failIfBad(res) { if (res.ok) return; let detail = ''; try { const j = await res.json(); detail = String(j?.error?.message ?? j?.error ?? '').slice(0, 160); } catch { /* no body */ } throw Object.assign(new Error('http'), { status: res.status, detail }); }

// Model ids the endpoint offers (GET /v1/models), sorted; embedding models are left out by name.
export async function listModels({ endpoint, apiKey }, fetchImpl = fetch, signal) {
  try { const res = await fetchImpl(endpointUrls(endpoint).models, { headers: headers(apiKey), signal }); await failIfBad(res); const j = await res.json();
    return (j.data ?? []).map((m) => m.id).filter((id) => id && !/embed/i.test(id)).sort(); } catch (e) { throw explain(e, endpoint); }
}

// ---------- streaming reply ----------
// Feeds text chunks in, returns the deltas completed so far; a line split across chunks is held until its newline arrives.
export function sseParser() {
  let buf = '';
  return (chunk) => {
    buf += chunk; const lines = buf.split(/\r?\n/); buf = lines.pop(); const out = [];
    for (const l of lines) {
      if (!l.startsWith('data:')) continue; const d = l.slice(5).trim(); if (!d || d === '[DONE]') continue;
      try { const t = JSON.parse(d).choices?.[0]?.delta?.content; if (typeof t === 'string' && t) out.push(t); } catch { /* a keep-alive or a partial: skip */ }
    }
    return out;
  };
}
// Sends the conversation and calls onDelta with each piece of the reply; resolves to the full text. signal aborts it.
export async function streamChat({ endpoint, model, apiKey, messages, signal, onDelta }, fetchImpl = fetch) {
  if (!model) throw new Error('Choose a model first (the Check connection button lists what the endpoint offers).');
  let res; try { res = await fetchImpl(endpointUrls(endpoint).chat, { method: 'POST', headers: headers(apiKey), signal, body: JSON.stringify({ model, messages, stream: true, temperature: 0.2 }) }); await failIfBad(res); } catch (e) { throw explain(e, endpoint); }
  const parse = sseParser(), dec = new TextDecoder(); let full = '';
  try { for await (const chunk of res.body) for (const t of parse(dec.decode(chunk, { stream: true }))) { full += t; onDelta?.(t, full); } } catch (e) { if (e.name === 'AbortError') return full; throw explain(e, endpoint); }
  for (const t of parse('\n')) { full += t; onDelta?.(t, full); }
  return full;
}

// ---------- what the assistant is told about the design ----------
export const SYSTEM = `You are the design assistant inside a vendor-agnostic wireless LAN design tool. Answer from the DESIGN DIGEST below and general WLAN engineering knowledge.
Rules: every signal figure is modelled and uncalibrated unless the digest says it is calibrated, so say "modelled" when you quote a dBm or a coverage percentage. Never invent a product specification, price or datasheet figure; if a model has no profile, say so. If the digest does not contain what the question needs, say what is missing instead of guessing. Be concise; name rooms, floors and device ids exactly as the digest does; suggest changes the tool can make (fix a weak room or a failing check, move or add an AP, change the requirement) and why.`;

const num = (x, d = 0) => (Number.isFinite(x) ? Number(x.toFixed(d)) : null);
// input: { model, rules, rf, rfRows, coverage, bom, calibration, scenario }; every field but model is optional. Bounded to about 9 KB.
export function designContext({ model, rules = [], rf = null, rfRows = [], coverage = [], bom = null, calibration = '', scenario = '' }) {
  const L = [], cnt = {}; for (const d of model.devices) cnt[d.type] = (cnt[d.type] ?? 0) + 1;
  L.push(`Devices: ${Object.entries(cnt).map(([k, v]) => `${v} ${k}`).join(', ') || 'none'}.`);
  const fl = new Map(); for (const r of model.rooms ?? []) { const k = `${r.building}${r.floor}`; fl.set(k, (fl.get(k) ?? 0) + 1); }
  L.push(`Floor plan: ${(model.rooms ?? []).length} rooms across ${fl.size} floors, ${(model.walls ?? []).length} walls drawn.`);
  if (model.ssids?.length) L.push(`SSIDs: ${model.ssids.map((s) => `${s.name} (${s.bands.join(', ')} GHz)`).join('; ')}.`);
  L.push(`Calibration: ${calibration || 'uncalibrated (typical path model values)'}.${scenario ? ` RF scenario: ${scenario}.` : ''}`);
  const bad = rules.filter((r) => r.status === 'fail' || r.status === 'warn');
  L.push(`Design rules: ${rules.filter((r) => r.status === 'pass').length} pass, ${rules.filter((r) => r.status === 'warn').length} warn, ${rules.filter((r) => r.status === 'fail').length} fail.`);
  for (const r of bad.slice(0, 12)) L.push(`- ${r.status.toUpperCase()} ${r.id}, ${r.title}: ${String(r.detail).slice(0, 240)} [${r.offenders.slice(0, 8).join(', ')}${r.offenders.length > 8 ? ', …' : ''}]`);
  if (rf) L.push(`RF what-if (modelled): ${rf.fail} APs fail, ${rf.warn} on watch, of ${rf.total}.`);
  const worst = [...rfRows.filter((r) => r.verdict === 'fail'), ...rfRows.filter((r) => r.verdict === 'warn')].slice(0, 14); // the APs the RF what-if flags, failing first
  for (const r of worst) L.push(`- RF ${String(r.verdict).toUpperCase()} ${r.id} (${r.room ?? '?'}, ch ${r.channel ?? '?'}): airtime load ${num((r.load ?? NaN) * 100)}%, SINR ${num(r.sinr, 1)} dB, signal ${num(r.signalDbm)} dBm, MCS ${r.mcs ?? '?'}`);
  if (coverage.length) { L.push('Coverage, 5 GHz, share of each floor meeting the requirement (modelled):'); for (const c of coverage.slice(0, 20)) L.push(`- ${c.label}: primary ${num(c.primary)}%, all requirements ${num(c.all)}%.`); }
  if (bom) L.push(`Bill of materials: ${bom.devices?.ap ?? 0} access points, ${bom.cableMetres} m copper, PoE ${num(bom.poeDrawW, 1)} W of ${num(bom.poeBudgetW)} W budget.`);
  const wired = model.devices.filter((d) => ['camera', 'nvr', 'sensor'].includes(d.type));
  if (wired.length) L.push(`Wired PoE devices: ${wired.length}, ${num(wired.reduce((s, d) => s + (d.watts ?? 0), 0), 1)} W budgeted (assumed draw unless a profile is loaded).`);
  const aps = model.devices.filter((d) => d.type === 'ap').slice(0, 60).map((d) => `${d.id}@${d.room ?? '?'} (x ${num(d.pos?.[0], 1)}, z ${num(d.pos?.[2], 1)}) grp ${d.group ?? '?'}`);
  if (aps.length) L.push(`Access points (plan metres, x east, z south): ${aps.join('; ')}${cnt.ap > 60 ? '; …' : ''}.`);
  const rooms = (model.rooms ?? []).filter((r) => Array.isArray(r.box)).slice(0, 40).map((r) => `${r.name} floor ${r.floor} bldg ${r.building} x ${num(r.box[0], 1)}..${num(r.box[0] + r.box[3], 1)} z ${num(r.box[2], 1)}..${num(r.box[2] + r.box[5], 1)}`);
  if (rooms.length) L.push(`Room list (plan metres): ${rooms.join('; ')}${(model.rooms ?? []).length > 40 ? '; …' : ''}.`);
  return `DESIGN DIGEST\n${L.join('\n')}`.slice(0, 9000);
}
export const buildMessages = (context, history, extra = '') => [{ role: 'system', content: `${SYSTEM}${extra ? `\n\n${extra}` : ''}\n\n${context}` }, ...history.filter((m) => m.role === 'user' || m.role === 'assistant').slice(-MAX_TURNS)];

// ---------- safe rendering: escape first, then a small markdown subset ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export function renderMd(text) {
  const inline = (s) => esc(s).replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
  const out = []; let list = false;
  for (const line of String(text ?? '').split('\n')) {
    const m = /^\s*[-*]\s+(.*)$/.exec(line);
    if (m) { if (!list) { out.push('<ul>'); list = true; } out.push(`<li>${inline(m[1])}</li>`); continue; }
    if (list) { out.push('</ul>'); list = false; }
    if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  if (list) out.push('</ul>');
  return out.join('');
}

export const QUICK = [
  ['Summarise for a client', 'Write a short, honest summary of this design for a non-technical client: what it contains, what the checks say, and what is still an assumption.'],
  ['What should I verify on site?', 'List what I should verify with a real survey before trusting this design, given what is assumed or uncalibrated.'],
];
