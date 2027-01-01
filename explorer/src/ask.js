// The Ask panel's planner half: recognises a request the design can answer by measuring, and answers it from the same heatmap, rules and
// fix engine the app shows. What it does not recognise returns null, and the panel uses the rule-based answers or the connected model.
// Pure and DOM-free. It returns text and named actions; nothing here changes the design.
import { DEFAULT_RF } from '../../engine/src/rf.mjs';
import { heatmap, floorsOf, floorKey, DEFAULT_REQ } from './heatmap.js';
import { assessRooms, diagnoseRoom, diagnosisText } from './room-diagnosis.js';
import { fixable, needs, openIssues, addAp, checksDelta, checksText, STAMP, GOAL_PCT } from './fixes.js';
import { applyAll, describe } from './actions.js';
import { rfForModel } from './calibration.js';
import { scenarioRules } from './fixes.js';

const FIX = /\b(fix|improve|boost|solve|resolve|strengthen|clear)\b/i;
const WHY = /\b(why|explain|wrong|weak|poor|bad|slow|signal|coverage|wi-?fi|dead)\b/i;
const ADD = /\b(add|put|place|install|hang|mount)\b.*\b(aps?|access points?)\b/i;
const REVIEW = /\b(review|audit|critique)\b.*\b(design|plan|site|network|project|it|this)\b|^(review|audit)$|\b(fix|resolve|solve)\b.*\b(everything|all|failing|failures|checks|design|issues|problems)\b|\bwhat (should|would|do) (i|you|we) (fix|change)\b/i;
const WEAKEST = /\b(weakest|worst|dead (zone|spot)s?|weak (room|area|spot)s?)\b|\bwhere\b.*\b(weak|coverage|signal)\b/i;
// How people name a check, beside its id.
const CHECK_WORDS = { coverage: /\bcoverage\b/i, reuse: /\b(reuse|co-?channel|channel overlap)\b/i, poe: /\bpoe\b|\bpower budget\b/i, ports: /\b(switch )?ports?\b/i, cable: /\bcables?\b|\bcable (length|run)s?\b/i, uplinks: /\buplinks?\b/i, ztp: /\bzero[- ]touch\b|\bztp\b/i, ssid6: /\b6 ?ghz\b/i, isolation: /\bisolation\b/i, widths: /\bchannel widths?\b/i, power: /\b(transmit|tx) power\b/i, casting: /\bcasting\b/i };
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const act = (type, label, params = {}, detail = '') => ({ type, label, detail, params });
const place = (r) => `floor ${r.floor}, building ${r.building}`;
const target = (r) => ({ campus: r.campus, building: r.building, floor: r.floor, name: r.name });
const pct = (v) => `${v > 99 && v < 100 ? 99 : Math.round(v)}%`;
const CHIPS = ['Review this design', 'Where is coverage weakest?', 'What is the next step?', 'Summarise the design'];

// Rooms the text names: the longest matching name wins ("Office 10" is not "Office 101"), narrowed by "floor 2" and "building B" when given.
export function roomsIn(text, model) {
  const names = [...new Set((model.rooms ?? []).map((r) => r.name))].sort((a, b) => b.length - a.length);
  const name = names.find((n) => new RegExp(`(^|[^\\p{L}\\p{N}])${escRe(n)}(?![\\p{L}\\p{N}])`, 'iu').test(text)); if (!name) return [];
  let hits = model.rooms.filter((r) => r.name === name); const fl = /\bfloor\s+(\d+)\b/i.exec(text), b = /\bbuilding\s+([\w-]+)\b/i.exec(text);
  if (fl && hits.some((r) => String(r.floor) === fl[1])) hits = hits.filter((r) => String(r.floor) === fl[1]);
  if (b && hits.some((r) => r.building.toLowerCase() === b[1].toLowerCase())) hits = hits.filter((r) => r.building.toLowerCase() === b[1].toLowerCase());
  return hits;
}

// { kind: 'fix-room' | 'why-room' | 'add-ap', rooms } | { kind: 'fix-check', id } | { kind: 'review' } | { kind: 'weakest' } | null
export function routeAsk(text, { model, results = [] }) {
  const t = String(text ?? '').trim(), rooms = roomsIn(t, model);
  if (rooms.length) { const kind = ADD.test(t) ? 'add-ap' : FIX.test(t) ? 'fix-room' : WHY.test(t) ? 'why-room' : null; if (kind) return { kind, rooms }; }
  if (FIX.test(t)) { const r = results.find((x) => new RegExp(`\\b${escRe(x.id)}\\b`, 'i').test(t) || CHECK_WORDS[x.id]?.test(t)); if (r) return { kind: 'fix-check', id: r.id }; }
  if (REVIEW.test(t)) return { kind: 'review' };
  return WEAKEST.test(t) ? { kind: 'weakest' } : null;
}

const answer = (kind, reply, bullets = [], actions = [], run = null) => ({ intent: kind, reply, bullets, actions, suggestions: CHIPS, run });
const fixRoomAct = (r) => act('fix-room', `Fix ${r.name}${r.where ? ` (${r.where})` : ''}`, target(r), 'Tries changes on a copy, measures them and shows the best on the plan.');
// ctx: { model, results, rf, req, band, calibrated, view(floor) }. view returns the heatmap for a floor, so the app's cached one is used.
// `run` is an action the panel starts at once: it only opens a proposal on the plan.
export function askPlanner(text, ctx) {
  const q = routeAsk(text, ctx); if (!q) return null;
  const { model, results = [], rf = DEFAULT_RF, req = DEFAULT_REQ, band = '5', calibrated = false } = ctx, view = ctx.view ?? ((f) => heatmap(model, rf, f, { req, bands: [band] })), stamp = `${STAMP(calibrated && !!rfForModel(model, rf).calInfo?.calibrated)}, ${band} GHz`;
  if (q.rooms?.length > 1) { const type = { 'add-ap': 'add-ap', 'fix-room': 'fix-room', 'why-room': 'why-room' }[q.kind]; return answer(q.kind, `${q.rooms.length} rooms are called ${q.rooms[0].name}. Which one?`, [], q.rooms.slice(0, 8).map((r) => act(type, `${r.name}, ${place(r)}`, target(r)))); }
  if (q.kind === 'fix-room') return answer(q.kind, `Working on ${q.rooms[0].name}. The proposal opens above the plan with before and after figures. Nothing changes until you apply it.`, [], [], fixRoomAct(q.rooms[0]));
  if (q.kind === 'add-ap') return answer(q.kind, `One more access point in ${q.rooms[0].name}, shown on the plan before anything changes.`, [], [], act('add-ap', 'Add an access point', target(q.rooms[0])));
  if (q.kind === 'why-room') return whyRoom(q.rooms[0], { model, view, band, req, stamp });
  if (q.kind === 'fix-check') {
    const r = results.find((x) => x.id === q.id);
    if (r.status !== 'fail' && r.status !== 'warn') return answer(q.kind, `${r.title}: this already passes.`);
    return fixable(r.id) ? answer(q.kind, `${r.title}: ${r.offenders.length} flagged. The proposal opens above the plan. Nothing changes until you apply it.`, [], [], act('fix-check', 'Show fix', { id: r.id })) : answer(q.kind, `${r.title} has no automatic fix.`, [needs(r.id)], [act('navigate', 'Open Checks', { tab: 'chk' })]);
  }
  const weak = floorsOf(model).flatMap((f) => assessRooms(view(f), band).map((r) => ({ ...f, name: r.name, pct: r.pct, idle: r.idle }))).filter((r) => !r.idle && r.pct < GOAL_PCT).sort((a, b) => a.pct - b.pct);
  const line = (r) => `${r.name}, ${place(r)}: ${pct(r.pct)} of the room meets all four requirements.`, twice = (r) => model.rooms.filter((x) => x.name === r.name).length > 1, fixActs = (n) => weak.slice(0, n).map((r) => fixRoomAct({ ...r, where: twice(r) ? `floor ${r.floor}` : '' }));
  if (q.kind === 'weakest') return weak.length ? answer(q.kind, `${weak.length} ${weak.length === 1 ? 'room is' : 'rooms are'} under ${GOAL_PCT}% (${stamp}). Weakest first:`, weak.slice(0, 6).map(line), fixActs(3)) : answer(q.kind, `Every room meets all four requirements on at least ${GOAL_PCT}% of its area (${stamp}).`);
  const open = openIssues(results).sort((a, b) => (a.status === 'fail' ? 0 : 1) - (b.status === 'fail' ? 0 : 1)), can = open.filter((r) => fixable(r.id)), cannot = open.filter((r) => !fixable(r.id)), fails = open.filter((r) => r.status === 'fail').length;
  if (!open.length && !weak.length) return answer(q.kind, `Nothing to fix: all ${results.length} checks pass and every room meets its requirements (${stamp}). A site survey is still the only proof.`);
  return answer(q.kind, `${fails} ${fails === 1 ? 'check fails' : 'checks fail'}, ${open.length - fails} to watch, and ${weak.length} ${weak.length === 1 ? 'room is' : 'rooms are'} under ${GOAL_PCT}% coverage (${stamp}).${can.length ? ' Start at the top.' : ''}`,
    [...can.map((r) => `${r.status === 'fail' ? 'Fails' : 'Watch'}: ${r.title}, ${r.offenders.length} flagged. A fix can be worked out.`), ...cannot.map((r) => `${r.status === 'fail' ? 'Fails' : 'Watch'}: ${r.title}. ${needs(r.id)}`), ...weak.slice(0, 3).map(line)],
    [...can.slice(0, 5).map((r) => act('fix-check', `Fix: ${r.title.replace(/ \(.*\)$/, '')}`, { id: r.id })), ...fixActs(2)]);
}
export function whyRoom(room, { model, view, band, req, stamp }) {
  const f = floorsOf(model).find((x) => x.key === floorKey(room)), res = view(f), index = res.rooms.findIndex((r) => r.name === room.name), d = index < 0 ? null : diagnoseRoom(res, band, index, model);
  if (!d) return answer('why-room', `${room.name} has no coverage figures to explain.`);
  return answer('why-room', `${room.name}, ${place(room)} (${stamp}):`, diagnosisText(d, { ...DEFAULT_REQ, ...req }, (id) => id.replace(/^.*-AP-/, 'AP-')), d.pct < GOAL_PCT ? [fixRoomAct(room)] : []);
}

// ---------- changes worked out from a request or a model's reply, ready for the bar above the plan ----------
// Returns { title, changes, lines, model, added, moved }. Throws with a plain reason. The figures come from the heatmap and the checks, never from the reply.
function measured(model, next, { title, changes, results, rf = DEFAULT_RF, req = DEFAULT_REQ, band = '5', hm = {}, calibrated = false }) {
  const was = new Map(model.devices.map((d) => [d.id, d])), aps = next.devices.filter((d) => d.type === 'ap'), at = (d) => [d.pos[0], d.pos[2]];
  const added = aps.filter((d) => !was.has(d.id)).map((d) => ({ id: d.id, x: d.pos[0], z: d.pos[2], room: d.room })), moved = aps.filter((d) => was.has(d.id) && (was.get(d.id).pos[0] !== d.pos[0] || was.get(d.id).pos[2] !== d.pos[2])).map((d) => ({ id: d.id, from: at(was.get(d.id)), to: at(d) }));
  const touched = new Set([...added, ...moved].map((x) => floorKey(next.devices.find((d) => d.id === x.id)))), lines = [];
  for (const f of floorsOf(next).filter((x) => touched.has(x.key)).slice(0, 4)) { const share = (m) => heatmap(m, rfForModel(m, rf), f, { ...hm, req, bands: [band] }).bands[band].stats.pct; const a = share(model), b = share(next); lines.push(`${f.label}: ${pct(a.primary)} to ${pct(b.primary)} meets the primary signal, ${pct(a.all)} to ${pct(b.all)} meets all four. (${STAMP(calibrated && !!rfForModel(next, rf).calInfo?.calibrated)}, ${band} GHz)`); }
  return { title, changes, lines: [...lines, ...checksText(checksDelta(results ?? scenarioRules(model, { rf, req, hm }), scenarioRules(next, { rf, req, hm })))], model: next, added, moved };
}
export function addApProposal(model, room, o = {}) {
  const r = model.rooms.find((x) => x.name === room.name && floorKey(x) === floorKey(room)); if (!r) throw new Error(`there is no room called ${room.name} any more`);
  const n = addAp(model, { ...target(r), x: room.x ?? r.box[0] + r.box[3] / 2, z: room.z ?? r.box[2] + r.box[5] / 2 }), closet = n.model.devices.find((d) => d.id === n.device.id).closet;
  return measured(model, n.model, { ...o, title: `Add an access point in ${r.name}`, changes: [`Add ${n.device.id.replace(/^.*-AP-/, 'AP-')} in ${r.name}, cabled to ${closet}`] });
}
export function changesProposal(model, actions, o = {}) {
  const r = applyAll(model, actions); if (r.failed) throw new Error(`change ${r.failed.index + 1} cannot be made: ${r.failed.why}`);
  if (r.model === model) throw new Error('nothing in it changes the design');
  return measured(model, r.model, { ...o, title: 'Suggested changes', changes: actions.map(describe) });
}
// Validated items from a reply, as buttons: measured fixes and settings one each, every other change together in one proposal.
export function replyActions(items) {
  const ok = items.filter((x) => x.ok).map((x) => x.action), out = [], rest = [];
  for (const a of ok) {
    if (a.do === 'fix_room') out.push(act('fix-room', `Fix ${a.name}`, target(a)));
    else if (a.do === 'fix_check') out.push(act('fix-check', `Fix check: ${a.title}`, { id: a.id }));
    else if (a.do === 'set_requirement') out.push(act('set-requirement', describe(a), { key: a.key, value: a.value }));
    else rest.push(a);
  }
  if (rest.length) out.unshift(act('show-changes', rest.length === 1 ? 'Show this change on the plan' : `Show these ${rest.length} changes on the plan`, { actions: rest }));
  return { actions: out, changes: rest.map(describe), skipped: items.filter((x) => !x.ok).map((x) => x.why) };
}
