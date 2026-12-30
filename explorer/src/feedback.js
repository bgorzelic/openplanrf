// Feedback, integrity diagnosis and local policy tuning.
//
// This is the honest version of "self-heal" and "self-evolve" for a private, offline tool:
//   - feedback is recorded in this browser and can be exported as JSON for a maintainer;
//   - integrity problems are found by deterministic checks and repaired only through an action
//     a person presses;
//   - "evolution" is a local policy built from verdicts and accepted actions. It re-orders
//     suggestions and shows an extra tool link after repeated negative feedback. It does not
//     retrain a model, and nothing here is uploaded.
//
// Pure and DOM-free, so the tests can drive every branch.

export const FEEDBACK_SCHEMA = 'openplan-wlan/feedback';
export const FEEDBACK_VERSION = 1;
export const FEEDBACK_KEY = 'openplan.agent.feedback.v1';
export const POLICY_KEY = 'openplan.agent.policy.v1';
export const MAX_ENTRIES = 200;
export const VERDICTS = ['helpful', 'wrong', 'bug'];

const cleanList = (v, n) => [...new Set((Array.isArray(v) ? v : []).map((x) => String(x).slice(0, 48)))].slice(0, n);

// Append-only ledger. Bounded so localStorage cannot grow without limit.
export function appendFeedback(entries = [], entry = {}, now = Date.now(), max = MAX_ENTRIES) {
  const e = {
    at: Number.isFinite(entry.at) ? entry.at : now,
    intent: String(entry.intent ?? 'unknown').slice(0, 40) || 'unknown',
    verdict: VERDICTS.includes(entry.verdict) ? entry.verdict : 'wrong',
    note: String(entry.note ?? '').slice(0, 500),
    actions: cleanList(entry.actions, 12),
    applied: cleanList(entry.applied, 12),
  };
  const next = [...(Array.isArray(entries) ? entries : []), e];
  return next.length > max ? next.slice(next.length - max) : next;
}

export function summariseFeedback(entries = []) {
  const list = Array.isArray(entries) ? entries : [];
  const byVerdict = { helpful: 0, wrong: 0, bug: 0 };
  const byIntent = {};
  const byAction = {};
  for (const e of list) {
    if (byVerdict[e.verdict] != null) byVerdict[e.verdict]++;
    const i = (byIntent[e.intent] ??= { helpful: 0, wrong: 0, bug: 0, total: 0 });
    i.total++; if (i[e.verdict] != null) i[e.verdict]++;
    for (const a of e.applied ?? []) byAction[a] = (byAction[a] ?? 0) + 1;
    for (const a of e.actions ?? []) byAction[`offered:${a}`] = (byAction[`offered:${a}`] ?? 0) + 1;
  }
  const problems = Object.entries(byIntent)
    .map(([intent, v]) => ({ intent, ...v }))
    .filter((v) => v.wrong + v.bug > 0)
    .sort((a, b) => b.wrong + b.bug - (a.wrong + a.bug) || b.total - a.total);
  return { schema: FEEDBACK_SCHEMA, version: FEEDBACK_VERSION, total: list.length, byVerdict, byIntent, byAction, problems };
}

// A local policy: which intents need an extra "show the raw tool" link, and which actions this
// user actually applies. Two clear negatives with no positive is the threshold for the hint.
export const POLICY_DEFAULTS = Object.freeze({ version: 1, intents: {}, actions: {}, updated: null });

export function tunePolicy(entries = [], base = POLICY_DEFAULTS, now = Date.now()) {
  const s = summariseFeedback(entries);
  const intents = {};
  for (const [intent, v] of Object.entries(s.byIntent)) {
    const negatives = v.wrong + v.bug;
    intents[intent] = {
      total: v.total,
      negative: negatives,
      helpful: v.helpful,
      hint: negatives >= 2 && v.helpful === 0,
    };
  }
  const actions = Object.fromEntries(Object.entries(s.byAction).filter(([k]) => !k.startsWith('offered:')).sort((a, b) => b[1] - a[1]).slice(0, 12));
  return { ...POLICY_DEFAULTS, ...base, version: (base?.version ?? 1) + 1, intents, actions, updated: now };
}

export const policyHint = (policy, intent) => !!policy?.intents?.[intent]?.hint;

// Rank suggestion chips: ones whose action this user applies most come first.
export function rankSuggestions(suggestions = [], policy = POLICY_DEFAULTS) {
  const score = (s) => {
    const t = String(s).toLowerCase();
    let n = 0;
    for (const [a, c] of Object.entries(policy.actions ?? {})) if (t.includes(a.split('-').at(-1))) n += c;
    return n;
  };
  return [...new Set(suggestions)].sort((a, b) => score(b) - score(a));
}

// ---------- integrity diagnosis ----------
// Only structural damage, not design failures. A failing rule is a design decision to review;
// a duplicate device id or a link to a device that does not exist is a broken record.
const dims = (b) => Array.isArray(b) && b.length >= 6 && b.every((x) => Number.isFinite(x));

export function diagnose({ model = {}, rf = {}, projects = [] } = {}) {
  const findings = [];
  const push = (id, severity, title, detail, count = 1, safe = false) =>
    findings.push({ id, severity, title, detail, count, safe });

  const devices = Array.isArray(model.devices) ? model.devices : null;
  const rooms = Array.isArray(model.rooms) ? model.rooms : null;
  const links = Array.isArray(model.links) ? model.links : null;

  if (!devices) push('devices-missing', 'error', 'Device list missing', 'The model has no devices array. Nothing can be checked until it is restored.', 1, false);
  if (!rooms) push('rooms-missing', 'error', 'Room list missing', 'The model has no rooms array, so there is no floor to place APs on.', 1, false);
  if (!Array.isArray(model.ssids)) push('ssids-missing', 'warn', 'SSID list missing', 'The model has no SSIDs array. Config and policy screens will be empty.', 1, true);

  if (devices) {
    const seen = new Map();
    const dups = [];
    for (const d of devices) { if (!d?.id) continue; const n = (seen.get(d.id) ?? 0) + 1; seen.set(d.id, n); if (n === 2) dups.push(d.id); }
    if (dups.length) push('duplicate-device-ids', 'error', 'Duplicate device ids', `${dups.length} id${dups.length > 1 ? 's are' : ' is'} used more than once. Undo stacks and links cannot tell the copies apart.`, dups.length, true);

    const roomKeys = new Set((rooms ?? []).map((r) => `${r.campus}|${r.building}|${r.floor}|${r.name}`));
    const noRoom = devices.filter((d) => d.type === 'ap' && d.room && !roomKeys.has(`${d.campus}|${d.building}|${d.floor}|${d.room}`));
    if (noRoom.length) push('ap-room-missing', 'error', 'APs point at rooms that are gone', `${noRoom.length} AP${noRoom.length > 1 ? 's' : ''} reference a room the model no longer has.`, noRoom.length, false);

    const unassigned = devices.filter((d) => d.type === 'ap' && d.closet === undefined);
    if (unassigned.length) push('ap-unassigned', 'warn', 'APs with no switch port', `${unassigned.length} AP${unassigned.length > 1 ? 's have' : ' has'} no closet assignment. The checks will report it.`, unassigned.length, false);
  }

  if (links && devices) {
    const ids = new Set(devices.map((d) => d?.id).filter(Boolean));
    const orphan = links.filter((l) => (l.a && !ids.has(l.a)) || (l.b && !ids.has(l.b)));
    if (orphan.length) push('orphan-links', 'error', 'Links to devices that do not exist', `${orphan.length} link${orphan.length > 1 ? 's' : ''} point at a missing device.`, orphan.length, true);
  }

  if (rooms) {
    const bad = rooms.filter((r) => !dims(r?.box));
    if (bad.length) push('bad-rooms', 'error', 'Rooms with an unusable box', `${bad.length} room${bad.length > 1 ? 's have' : ' has'} no finite x/z/w/d box and cannot be drawn.`, bad.length, true);
    const floor = rooms.filter((r) => !Number.isFinite(r?.floor));
    if (floor.length) push('rooms-no-floor', 'warn', 'Rooms with no floor number', `${floor.length} room${floor.length > 1 ? 's' : ''} cannot be grouped by floor.`, floor.length, false);
  }

  if (projects.length) {
    const seen = new Set(); const d = [];
    for (const p of projects) { if (!p?.id) continue; if (seen.has(p.id)) d.push(p.id); seen.add(p.id); }
    if (d.length) push('duplicate-projects', 'warn', 'Duplicate project ids', `${d.length} project id${d.length > 1 ? 's are' : ' is'} reused. Opening one may show the wrong design.`, d.length, false);
  }

  // A calibration fitted without its instrument is an unbounded claim. This is a wording
  // problem, and the conservative repair is to withdraw the word "calibrated".
  if (rf?.calInfo?.calibrated && !rf.calInfo.instrument) {
    push('calibration-unbounded', 'warn', 'Calibration without an instrument', 'The fit does not record which instrument took the readings, so "calibrated" cannot be scoped. Withdraw the claim until it is recorded.', 1, true);
  }

  const errors = findings.filter((f) => f.severity === 'error').length;
  return { findings, errors, warnings: findings.length - errors, healthy: findings.length === 0 };
}

// Safe, deterministic repairs. Each returns a new model; the caller commits it with undo.
export function repairModel(model = {}, fix) {
  const next = structuredClone(model);
  if (!Array.isArray(next.devices)) next.devices = [];
  if (!Array.isArray(next.rooms)) next.rooms = [];
  if (!Array.isArray(next.links)) next.links = [];
  switch (fix) {
    case 'add-ssids': if (!Array.isArray(next.ssids)) next.ssids = []; break;
    case 'orphan-links': {
      const ids = new Set(next.devices.map((d) => d?.id).filter(Boolean));
      next.links = next.links.filter((l) => (!l.a || ids.has(l.a)) && (!l.b || ids.has(l.b)));
      break;
    }
    case 'bad-rooms': next.rooms = next.rooms.filter((r) => dims(r?.box)); break;
    case 'duplicate-device-ids': {
      const seen = new Set();
      next.devices = next.devices.map((d) => {
        if (!d?.id) return d;
        if (!seen.has(d.id)) { seen.add(d.id); return d; }
        let i = 2, id = `${d.id}-${i}`;
        while (seen.has(id)) { i++; id = `${d.id}-${i}`; }
        seen.add(id);
        return { ...d, id };
      });
      // Links cannot be mapped to the renamed copy with certainty; drop links to the old id only
      // when the old id no longer exists, which is the same rule as orphan repair.
      const ids = new Set(next.devices.map((d) => d?.id).filter(Boolean));
      next.links = next.links.filter((l) => (!l.a || ids.has(l.a)) && (!l.b || ids.has(l.b)));
      break;
    }
    default: throw new Error(`Unknown repair: ${fix}`);
  }
  return next;
}

// The repairs the panel is allowed to offer, keyed by finding id.
export const REPAIRS = Object.freeze({
  'ssids-missing': { label: 'Add an empty SSID list', fix: 'add-ssids', safe: true },
  'orphan-links': { label: 'Remove the orphan links', fix: 'orphan-links', safe: true },
  'bad-rooms': { label: 'Remove the unusable rooms', fix: 'bad-rooms', safe: true },
  'duplicate-device-ids': { label: 'Rename the duplicate ids', fix: 'duplicate-device-ids', safe: true },
});

export const repairFor = (findingId) => REPAIRS[findingId] ?? null;

// Opt-in server sync. Nothing is sent unless the tester turns it on. The payload is the ledger only:
// intent, verdict, note and action names. No design data, coordinates or room names.
export async function syncFeedback(entries, { endpoint = '/api/feedback', client = '', expectedUser = '', fetchImpl } = {}) {
  const list = Array.isArray(entries) ? entries : [];
  if (!list.length) return { ok: true, stored: 0, skipped: true, message: 'Nothing to sync.' };
  // The server files entries under the signed-in session and refuses them (409) when that is not the account this ledger was loaded for.
  if (!expectedUser) return { ok: false, message: 'Feedback can only be sent from a signed-in page.' };
  const res = await (fetchImpl ?? fetch)(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ entries: list, client, expectedUser }),
  }).catch(() => null);
  if (!res) return { ok: false, message: 'Could not reach the server.' };
  let body = null;
  try { body = await res.json(); } catch { /* a non-JSON response still has a status */ }
  return { ok: res.ok, status: res.status, stored: body?.stored ?? 0, message: body?.message ?? (res.ok ? 'Stored.' : `Server responded ${res.status}.`) };
}
