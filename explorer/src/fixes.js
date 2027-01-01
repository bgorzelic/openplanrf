// The fix engine: takes a weak room or a failing check and returns changes that were tried on a copy of the design and measured.
// No language model and no guessing here. Every option carries the changed model plus before and after figures from the same heatmap and
// rules the app shows, so a button, a check or the Ask panel can offer it and none of them has to supply a number.
// Pure and DOM-free. Nothing in the input model changes. All figures are modelled; the caller says whether they are calibrated.
import { clientPoint, apTxDbm, AP_GAIN, apLevels, attachWalls, pathGeometry, pathLossDb, pointInRoom, CLIENT_HEIGHT_M, DEFAULT_RF, CCA } from '../../engine/src/rf.mjs';
import { DEFAULTS as PLACE } from '../../engine/src/placement.mjs';
import { heatmap, floorKey, DEFAULT_REQ } from './heatmap.js';
import { assessRooms } from './room-diagnosis.js';
import { rfForModel } from './calibration.js';
import { maxTx, runRules, poeDraw, cableLength, LIMITS } from './rules.js';
import { movedModel } from './apdrag.js';
import { channelPlan, groupsFromPlan, groupName, reuseGroups } from './autoplace.js';

export const scenarioRules = (model, { rf = DEFAULT_RF, req = DEFAULT_REQ, hm = {}, scenario } = {}) => runRules(model, { rf: rfForModel(model, rf), primary: req.primary, clientH: hm.clientH, scenario });

export const GOAL_PCT = 95; // a room counts as fixed when this share of its area meets the requirement being worked on
export const MAX_ADD = 3; // access points one room fix may add
const MIN_GAIN = 5; // percentage points: smaller improvements are not worth offering
const HARM = 2; // percentage points another room may lose on primary signal before a candidate is thrown away
const NEAR_M = 18, STEP_M = 1.5, INSET_M = 0.75, AP_W = 30, MOVERS = 3;
const LARGE = ['gym', 'auditorium', 'cafeteria', 'library']; // the large_room radio profile, as autoplace.js assigns it
const NAMES = { primary: 'primary signal', secondary: 'backup signal', snr: 'SNR', cochannel: 'channel overlap' };
const cm = (v) => Math.round(v * 100) / 100;
const same = (a, b) => a.campus === b.campus && a.building === b.building && a.floor === b.floor;
const isAp = (d) => d.type === 'ap';
const mainCable = (l) => l.kind === 'cable' && l.role !== 'standby';
// Auto-placement never puts an AP in these rooms. A store or plant room someone asks to cover is different: it may hold its own.
const OWN_OK = ['storage', 'mechanical'];
const noAp = (r, target) => PLACE.none.includes(String(r.archetype || '').toLowerCase()) && !(r === target && OWN_OK.includes(String(r.archetype).toLowerCase()));
const outdoors = (r) => PLACE.outdoor.includes(String(r.archetype || '').toLowerCase());
const short = (id) => String(id).replace(/^.*-(AP|SW)-/, '$1-');

// ---------- wiring an access point ----------
const portsUsed = (model, sw) => new Set(model.links.filter((l) => l.kind === 'cable' && l.b === sw.id).map((l) => model.devices.find((d) => d.id === l.a)?.port).filter((p) => p != null));
// The nearest closet in the building that keeps the spare-port, PoE and cable-length rules after one more device, or null.
export function closetFor(model, d, { not = null } = {}) {
  return model.devices.filter((s) => s.type === 'access-switch' && s.campus === d.campus && s.building === d.building && s.id !== not)
    .map((s) => ({ s, len: Math.abs(s.pos[0] - d.pos[0]) + Math.abs(s.pos[1] - d.pos[1]) + Math.abs(s.pos[2] - d.pos[2]) + LIMITS.cableSlack }))
    .sort((a, b) => a.len - b.len)
    .find(({ s, len }) => len <= LIMITS.cableMax && model.links.filter((l) => l.kind === 'cable' && l.b === s.id).length + 1 + (s.extra_poe_ports || 0) <= (s.ports || 0) - LIMITS.spareMin
      && poeDraw(model, s) + (d.watts ?? AP_W) <= (s.watts_budget || 0) * LIMITS.poePct)?.s ?? null;
}
const freePort = (model, sw) => { const used = portsUsed(model, sw); let p = 1; while (used.has(p)) p++; return p; };
// The switch config lists its ports, so it follows every cable change (Config and Push read it).
function syncPorts(model, ids) {
  return { ...model, devices: model.devices.map((w) => {
    if (!ids.includes(w.id) || !w.ztp?.ports) return w;
    const t = w.ztp.ports[0] ?? { profile: 'ap_port', poe: true, native_vlan: 99, allowed_vlans: [10, 20, 30, 33, 40, 99] };
    return { ...w, ztp: { ...w.ztp, ports: model.devices.filter((d) => isAp(d) && d.closet === w.id && d.port != null).sort((a, b) => a.port - b.port).map((a) => ({ ...structuredClone(t), port: a.port, device: a.id })) } };
  }) };
}
export function rewire(model, id, sw) {
  const d = model.devices.find((x) => x.id === id), old = d.closet, port = freePort(model, sw);
  const nd = { ...d, closet: sw.id, port, ...(d.ztp ? { ztp: { ...d.ztp, uplink: { ...d.ztp.uplink, switch: sw.id, port } } } : {}) }; delete nd.unassigned;
  const links = [...model.links.filter((l) => !(l.a === id && mainCable(l))), { a: id, b: sw.id, kind: 'cable' }];
  return syncPorts({ ...model, links, devices: model.devices.map((x) => (x === d ? nd : x)) }, [old, sw.id].filter(Boolean));
}
// A reuse group none of whose members this AP hears above carrier sense; a new letter when every group is taken.
function quietGroup(model, ap) {
  const aps = [...model.devices.filter((d) => isAp(d) && d.id !== ap.id && d.campus === ap.campus), ap], lvl = apLevels(aps, DEFAULT_RF, model), i = aps.length - 1;
  const loud = new Set(aps.slice(0, -1).filter((_, j) => Math.max(lvl[i][j], lvl[j][i]) >= CCA).map((a) => a.group)), all = [...new Set(model.devices.filter(isAp).map((a) => a.group).filter(Boolean))].sort();
  const free = all.find((g) => !loud.has(g)); if (free) return free;
  let k = 0; while (all.includes(groupName(k))) k++; return groupName(k);
}
// One more access point at a plan point, cabled, addressed and grouped as auto-placement would. Throws with the reason when it cannot be wired.
export function addAp(model, { campus, building, floor, x, z, why = 'added to fix coverage' }) {
  const room = model.rooms.find((r) => same(r, { campus, building, floor }) && pointInRoom(r, x, z)); if (!room) throw new Error('that point is outside every room on the floor');
  const prefix = `${campus}-${building}${floor}-AP-`, nn = Math.max(0, ...model.devices.filter((d) => d.id.startsWith(`${campus}-${building}`) && isAp(d)).map((d) => +(/(\d+)$/.exec(d.id)?.[1] ?? 0))) + 1, outdoor = outdoors(room);
  const d = { id: prefix + String(nn).padStart(2, '0'), type: 'ap', model: outdoor ? 'REF-AP-OUTDOOR' : 'REF-AP', campus, building, floor, room: room.name, archetype: room.archetype, outdoor, ...(outdoor ? { mount: 'pole' } : {}),
    pos: [cm(x), cm(outdoor ? room.box[1] + PLACE.poleMountM : room.box[1] + room.box[4] - 0.3), cm(z)], watts: AP_W, state: 'draft', why };
  const sw = closetFor(model, d); if (!sw) throw new Error('no closet in the building has a spare port, PoE budget and a run under 90 m');
  const sub = model.subnets?.find((s) => s.campus === campus && s.building === building && s.vlan === 99), taken = new Set(model.devices.map((q) => q.mgmt_ip)), base = sub?.cidr.split('.').slice(0, 3).join('.');
  d.mgmt_ip = null; if (base) for (let k = 10; k < 255; k++) if (!taken.has(`${base}.${k}`)) { d.mgmt_ip = `${base}.${k}`; break; }
  d.serial = `SN-MOCK-${String(Math.max(0, ...model.devices.map((q) => +(/^SN-MOCK-(\d+)$/.exec(q.serial || '')?.[1] ?? 0))) + 1).padStart(4, '0')}`;
  const prof = outdoor ? 'outdoor' : LARGE.includes(room.archetype) ? 'large_room' : 'classroom';
  d.ztp = { kind: 'access-point', label: d.id, model: d.model, network: model.campuses[campus].name, serial: d.serial, location: { building: model.campuses[campus].buildings[building].name, floor, room: room.name, xyz_m: d.pos.map((v) => Math.round(v * 10) / 10) },
    uplink: { switch: sw.id, port: null, poe: '802.3at' }, radio_profile: prof, radio: structuredClone(model.radio?.[prof] ?? {}), ssids: (model.ssids || []).map((s) => s.name), mgmt_ip: d.mgmt_ip };
  d.group = quietGroup(model, d); d.ztp.reuse_group = d.group;
  const out = rewire({ ...model, devices: [...model.devices, d] }, d.id, sw); return { model: out, device: out.devices.find((q) => q.id === d.id) }; // as wired: with its closet and port
}
// The design without one access point: its cables go too (a standby run included) and the switches they ended on list their ports again.
// The other access points keep their names, ports and reuse groups.
export function removeAp(model, id) {
  const d = model.devices.find((x) => x.id === id); if (!d || !isAp(d)) throw new Error(`${id} is not an access point in this design`);
  const sws = [...new Set([d.closet, ...model.links.filter((l) => l.a === id).map((l) => l.b)].filter(Boolean))];
  return syncPorts({ ...model, devices: model.devices.filter((x) => x !== d), links: model.links.filter((l) => l.a !== id && l.b !== id) }, sws);
}

// ---------- the quick search grid: levels only, one floor, one band ----------
// Cell size for one floor: 1 m, or 2 or 3 m where the floor and its APs would make each trial take seconds. Before and after always share it.
export function trialCell(model, f) {
  const area = model.rooms.filter((r) => same(r, f)).reduce((n, r) => n + r.box[3] * r.box[5], 0), n = area * model.devices.filter(isAp).length;
  return [1, 2].find((c) => n / (c * c) <= 200000) ?? 3;
}
function levelGrid(model, f, rf, band, step) {
  attachWalls(model);
  const rooms = model.rooms, mine = rooms.filter((r) => same(r, f)), x0 = Math.min(...mine.map((r) => r.box[0])), z0 = Math.min(...mine.map((r) => r.box[2])), x1 = Math.max(...mine.map((r) => r.box[0] + r.box[3])), z1 = Math.max(...mine.map((r) => r.box[2] + r.box[5]));
  const pts = [];
  for (let z = z0 + step / 2; z < z1; z += step) for (let x = x0 + step / 2; x < x1; x += step) { const ri = mine.findIndex((r) => pointInRoom(r, x, z)); if (ri >= 0) pts.push({ ri, ...clientPoint(model, mine[ri], x, z) }); }
  const eirp = (ap) => apTxDbm(ap, model, band) + (rf.power || 0) + AP_GAIN[band] + rf.rssi - DEFAULT_RF.rssi, loss = (ap) => Float32Array.from(pts, (p) => pathLossDb(pathGeometry(p, ap, rooms, rf.paths), band, rf));
  return { mine, pts, eirp, loss, column: (ap) => { const e = eirp(ap); return loss(ap).map((l) => e - l); } };
}
// Best and second-best level at every cell, so trying one more AP costs one pass over the floor instead of one per AP.
function topTwo(n, cols) {
  const a = new Float32Array(n).fill(-Infinity), b = new Float32Array(n).fill(-Infinity);
  for (const k of cols) for (let c = 0; c < n; c++) { const v = k[c]; if (v > a[c]) { b[c] = a[c]; a[c] = v; } else if (v > b[c]) b[c] = v; }
  return { a, b };
}
// Share of each room meeting primary and backup signal, with one extra AP (path loss column and EIRP) when given.
function shares(G, top, req, loss = null, eirp = 0) {
  const t = G.mine.map(() => [0, 0, 0]);
  for (let c = 0; c < G.pts.length; c++) { let a = top.a[c], b = top.b[c]; if (loss) { const v = eirp - loss[c]; if (v > a) { b = a; a = v; } else if (v > b) b = v; } const r = t[G.pts[c].ri]; r[0]++; if (a >= req.primary) r[1]++; if (b >= req.secondary) r[2]++; }
  return t.map(([n, p, s]) => ({ n, primary: n ? (100 * p) / n : 100, secondary: n ? (100 * s) / n : 100 }));
}
function mountPoints(G, target) {
  const [tx, , tz, tw, , td] = target.box, out = [];
  G.mine.forEach((r) => {
    if (noAp(r, target) || outdoors(r) !== outdoors(target)) return; const [x0, , z0, w, , d] = r.box, nx = Math.max(1, Math.round((w - 2 * INSET_M) / STEP_M)), nz = Math.max(1, Math.round((d - 2 * INSET_M) / STEP_M));
    for (let i = 0; i <= nx; i++) for (let k = 0; k <= nz; k++) {
      const x = w > 2 * INSET_M ? x0 + INSET_M + (i * (w - 2 * INSET_M)) / nx : x0 + w / 2, z = d > 2 * INSET_M ? z0 + INSET_M + (k * (d - 2 * INSET_M)) / nz : z0 + d / 2;
      const gap = Math.hypot(Math.max(tx - x, 0, x - tx - tw), Math.max(tz - z, 0, z - tz - td));
      if (gap <= NEAR_M && pointInRoom(r, x, z)) out.push({ x: cm(x), z: cm(z), room: r, gap, off: Math.hypot(x - x0 - w / 2, z - z0 - d / 2) });
    }
  });
  const every = Math.ceil(out.length / 160); return out.filter((_, i) => i % every === 0); // bounded, evenly thinned
}

// ---------- measuring a finished candidate ----------
const roomRow = (res, band, index) => { const r = assessRooms(res, band).find((q) => q.index === index), p = (k) => (r ? 100 - (100 * r.miss[k]) / r.cells : 0); return { all: r?.pct ?? 0, primary: p('primary'), secondary: p('secondary'), snr: p('snr'), cochannel: p('cochannel') }; };
const bad = (rs) => new Map(rs.filter((r) => r.status === 'fail' || r.status === 'warn').map((r) => [r.id, r]));
const RANK = { info: 0, pass: 0, warn: 1, fail: 2 };
export function checksDelta(before, after) {
  const B = new Map(before.map((r) => [r.id, r])), fixed = [], better = [], worse = [];
  for (const r of after) { const b = B.get(r.id); if (!b) continue; const d = RANK[r.status] - RANK[b.status], n = r.offenders.length - b.offenders.length, row = { id: r.id, title: r.title, from: b.status, to: r.status, offenders: [b.offenders.length, r.offenders.length] };
    if (d < 0 && RANK[r.status] === 0) fixed.push(row); else if (d < 0 || (d === 0 && RANK[r.status] && n < 0)) better.push(row); else if (d > 0 || (d === 0 && RANK[r.status] && n > 0)) worse.push(row); }
  return { fixed, better, worse };
}

// ---------- a weak room ----------
export const findRoom = (model, { campus, building, floor, name }) => model.rooms.filter((r) => r.name === name && (campus == null || r.campus === campus) && (building == null || r.building === building) && (floor == null || r.floor === floor));
// target: { campus, building, floor, name }. Returns { target, goal, before, options, best, why }. options are smallest change first; best is the
// index to recommend (-1 when nothing helps, and `why` says so).
export function fixRoom(model, target, { rf = DEFAULT_RF, req = DEFAULT_REQ, band = '5', hm = {}, results = null } = {}) {
  rf = { ...DEFAULT_RF, ...rf }; req = { ...DEFAULT_REQ, ...req };
  const hits = findRoom(model, target); if (hits.length !== 1) return { target, goal: null, before: null, options: [], best: -1, why: hits.length ? `More than one room is called ${target.name}. Say which floor.` : `There is no room called ${target.name}.` };
  const room = hits[0], f = { campus: room.campus, building: room.building, floor: room.floor }, cell = trialCell(model, f), view = (m) => heatmap(m, rfForModel(m, rf), f, { ...hm, req, bands: [band], cell });
  const res = view(model), index = res.rooms.indexOf(room), before = roomRow(res, band, index), rules = results ?? scenarioRules(model, { rf, req, hm }), rows0 = new Map(assessRooms(res, band).map((r) => [r.index, r]));
  const out = { target: { ...f, name: room.name, index, key: floorKey(f) }, band, cell, before, options: [], best: -1, why: '' };
  out.goal = ['primary', 'secondary', 'snr', 'cochannel'].find((k) => before[k] < GOAL_PCT) ?? null;
  if (!out.goal) { out.why = `${room.name} already meets every requirement on at least ${GOAL_PCT}% of its area.`; return out; }
  const measure = (o) => {
    const r2 = view(o.model), after = roomRow(r2, band, index), worse = assessRooms(r2, band).filter((r) => r.index !== index && rows0.get(r.index).pct - r.pct > MIN_GAIN).map((r) => ({ name: r.name, from: rows0.get(r.index).pct, to: r.pct }));
    return { ...o, after, reaches: after[out.goal] >= GOAL_PCT, floorBefore: res.bands[band].stats.pct.all, floorAfter: r2.bands[band].stats.pct.all, worse, checks: checksDelta(rules, scenarioRules(o.model, { rf, req, hm })) };
  };
  const keep = (o) => { if (!o) return null; const m = measure(o); if (m.after[out.goal] - before[out.goal] < MIN_GAIN || m.checks.worse.some((c) => c.to === 'fail')) return null; out.options.push(m); return m; };
  let wiring = '';
  if (out.goal === 'cochannel') {
    keep({ title: 'Re-plan the 5 GHz channels', changes: ['Reuse groups follow a new per-AP channel plan. No access point moves.'], model: groupsFromPlan(model, channelPlan(model)), added: [], moved: [], removed: [] });
  } else {
    const key = out.goal === 'secondary' ? 'secondary' : 'primary', G = levelGrid(model, f, rf, band, cell), aps = model.devices.filter((d) => isAp(d)), cols = aps.map(G.column), top0 = topTwo(G.pts.length, cols), base = shares(G, top0, req), ti = G.mine.indexOf(room), pts = mountPoints(G, room);
    const total = (s) => s.reduce((n, r) => n + r.n * r[key], 0), harmed = (s, ref) => s.some((r, i) => i !== ti && ref[i].primary - r.primary > HARM);
    const probe = (p) => ({ id: '?', type: 'ap', ...f, room: p.room.name, archetype: p.room.archetype, outdoor: outdoors(p.room), pos: [p.x, p.room.box[1] + (outdoors(p.room) ? PLACE.poleMountM : p.room.box[4] - 0.3), p.z], ztp: { radio_profile: LARGE.includes(p.room.archetype) ? 'large_room' : 'classroom' } });
    for (const p of pts) { const q = probe(p); p.loss = G.loss(q); p.eirp = G.eirp(q); }
    // Better: more of the target room, then more of the whole floor, then a tidier spot (near the middle of the room it hangs in).
    const pick = (list) => list.sort((a, b) => Math.min(b.hit, GOAL_PCT) - Math.min(a.hit, GOAL_PCT) || Math.round(b.sum - a.sum) || a.p.off - b.p.off)[0];
    // 1. move one AP that already hangs near the room
    const near = aps.map((a, j) => ({ a, j })).filter(({ a }) => same(a, f) && a.antenna?.type !== 'directional').map((q) => ({ ...q, d: Math.hypot(q.a.pos[0] - room.box[0] - room.box[3] / 2, q.a.pos[2] - room.box[2] - room.box[5] / 2) })).sort((x, y) => x.d - y.d).slice(0, MOVERS), moves = [];
    for (const { a, j } of near) { const rest = topTwo(G.pts.length, cols.filter((_, i) => i !== j)), e = G.eirp(a); for (const p of pts) { const s = shares(G, rest, req, p.loss, e); if (s[ti][key] - base[ti][key] >= MIN_GAIN && !harmed(s, base)) moves.push({ a, p, hit: s[ti][key], sum: total(s) }); } }
    const mv = pick(moves);
    if (mv) { let m = movedModel(model, mv.a.id, mv.p.x, mv.p.z).model; const g = quietGroup(m, m.devices.find((d) => d.id === mv.a.id)); if (scenarioRules(m, { rf, req, hm }).find((r) => r.id === 'reuse')?.status === 'fail') m = setGroup(m, mv.a.id, g);
      keep({ title: `Move ${short(mv.a.id)}`, changes: [`Move ${short(mv.a.id)} ${Math.hypot(mv.p.x - mv.a.pos[0], mv.p.z - mv.a.pos[2]).toFixed(1)} m${mv.p.room.name === mv.a.room ? ` within ${mv.a.room}` : ` from ${mv.a.room} to ${mv.p.room.name}`}`], model: m, added: [], moved: [{ id: mv.a.id, from: [mv.a.pos[0], mv.a.pos[2]], to: [mv.p.x, mv.p.z] }], removed: [] }); }
    // 2. add one, then a second and third only while the room still falls short
    let m = model, C = cols, top = top0, S = base; const added = [];
    for (let k = 0; k < MAX_ADD && !out.options.some((o) => o.added.length && o.reaches); k++) {
      const all = pts.filter((p) => !added.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 3)).map((p) => { const s = shares(G, top, req, p.loss, p.eirp); return { p, s, hit: s[ti][key], sum: total(s) }; }), b = pick(all); if (!b || total(b.s) - total(S) <= 0) break;
      try { const r = addAp(m, { ...f, x: b.p.x, z: b.p.z }); m = r.model; added.push({ id: r.device.id, x: b.p.x, z: b.p.z, room: b.p.room.name, closet: m.devices.find((d) => d.id === r.device.id).closet }); } catch (e) { wiring = e.message; break; }
      C = [...C, b.p.loss.map((l) => b.p.eirp - l)]; top = topTwo(G.pts.length, C); S = b.s; keep({ title: added.length === 1 ? 'Add an access point' : `Add ${added.length} access points`, changes: added.map((q) => `Add ${short(q.id)} in ${q.room}, cabled to ${short(q.closet)}`), model: m, added: [...added], moved: [], removed: [] });
    }
  }
  if (out.options.some((o) => o.reaches && !o.worse.length)) out.options = out.options.filter((o) => o.reaches); // partial measures only when nothing does the job
  out.best = out.options.findIndex((o) => o.reaches && !o.worse.length); if (out.best < 0) out.best = out.options.findIndex((o) => o.reaches);
  if (out.best < 0 && out.options.length) out.best = out.options.reduce((b, o, i) => (o.after[out.goal] > out.options[b].after[out.goal] ? i : b), 0);
  if (out.best < 0) out.why = wiring ? `An added access point cannot be wired: ${wiring}.` : `No single move and no added access point near ${room.name} improves its ${NAMES[out.goal]} by ${MIN_GAIN} points without breaking a check.`;
  return out;
}
function setGroup(model, id, group) { return { ...model, devices: model.devices.map((d) => (d.id === id ? { ...d, group, ...(d.ztp ? { ztp: { ...d.ztp, reuse_group: group } } : {}) } : d)) }; }

// ---------- a failing check ----------
// Checks with one right answer are edits; the rest need equipment or a decision, and say what is missing instead of inventing it.
const NEEDS = {
  ha: 'This needs a second internet circuit from a different provider. Add it to the design once it is ordered.',
  radius: 'This needs a second RADIUS server. The tool cannot invent one; add its address when it exists.',
  ip: 'Subnets have to match the address plan of the network this joins, so they are not renumbered automatically.',
  names: 'Rename the listed devices to <campus>-<building><floor>-<type>-<nn>.',
  vlans: 'Fewer VLANs is a policy decision. Decide which can be merged.',
  'us-power': 'Pick another channel, a lower power or an antenna with less gain. Each one changes the coverage, so none is chosen for you.',
  failover: 'The standby switches need a larger PoE budget, or fewer devices on standby uplinks.',
};
const radioPatch = (model, patch) => { const radio = Object.fromEntries(Object.entries(model.radio || {}).map(([k, p]) => [k, patch(structuredClone(p))])); return { ...model, radio, devices: model.devices.map((d) => (isAp(d) && d.ztp?.radio?.['5'] ? { ...d, ztp: { ...d.ztp, radio: patch(structuredClone(d.ztp.radio)) } } : d)) }; };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const RECIPES = {
  *coverage(model, rule, o) { // yields its progress, room by room, so a big building does not freeze the page (fixRuleAsync)
    let m = model; const changes = [], added = [], moved = [], left = [];
    const names = rule.offenders.map((x) => /^room:(\S+) (.*)$/.exec(x)).filter(Boolean).map((q) => ({ key: q[1], name: q[2] }));
    for (const [i, n] of names.entries()) {
      yield { done: i, of: names.length, room: n.name };
      if (added.length + moved.length >= (o.maxChanges ?? 12)) { left.push(n.name); continue; }
      const room = m.rooms.find((r) => r.name === n.name && floorKey(r) === n.key), now = scenarioRules(m, o); if (!now.find((r) => r.id === 'coverage').offenders.includes(`room:${n.key} ${n.name}`)) continue; // an earlier change already covered it
      const r = fixRoom(m, room, { ...o, band: '5', results: now }), b = r.options[r.best], open = b && scenarioRules(b.model, o).find((q) => q.id === 'coverage').offenders.includes(`room:${n.key} ${n.name}`); if (!b || open) { left.push(n.name); continue; }
      m = b.model; changes.push(...b.changes.map((c) => `${c} (for ${n.name}, floor ${room.floor})`)); added.push(...b.added); moved.push(...b.moved);
    }
    return { model: m, changes, added, moved, note: left.length ? `Still open: ${left.join(', ')}.` : '' };
  },
  reuse(model, rule, o) {
    let m = model; const changes = [];
    for (const id of rule.offenders) { const lvlBad = scenarioRules(m, o).find((r) => r.id === 'reuse'); if (!lvlBad.offenders.includes(id)) continue; const d = m.devices.find((x) => x.id === id), g = quietGroup(m, d); if (g !== d.group) { m = setGroup(m, id, g); changes.push(`Move ${short(id)} from reuse group ${d.group} to ${g}`); } }
    if (scenarioRules(m, o).find((r) => r.id === 'reuse').status === 'fail') { const aps = model.devices.filter(isAp), gs = reuseGroups(aps, model); m = model; aps.forEach((a, i) => { m = setGroup(m, a.id, gs[i]); }); return { model: m, changes: ['Regroup every access point so no group hears itself'] }; }
    return { model: m, changes };
  },
  poe: (model, rule) => relieve(model, rule),
  ports: (model, rule) => relieve(model, rule),
  portclash(model, rule) {
    let m = model; const changes = [], left = [];
    for (const id of rule.offenders) { const d = m.devices.find((x) => x.id === id), sw = m.devices.find((x) => x.id === (d.closet ?? m.links.find((l) => l.a === id && mainCable(l))?.b)); if (!sw || freePort(m, sw) > (sw.ports || 0)) { left.push(short(id)); continue; } m = rewire(m, id, sw); changes.push(`Move ${short(id)} from port ${d.port} to port ${m.devices.find((x) => x.id === id).port} on ${sw.id}`); }
    return { model: m, changes, note: left.length ? `No free port on the switch for ${left.join(', ')}.` : '' };
  },
  cable(model) {
    let m = model; const changes = [], left = [];
    for (const l of model.links.filter((q) => q.kind === 'cable' && cableLength(model, q) > LIMITS.cableMax)) { const d = m.devices.find((x) => x.id === l.a), sw = l.role === 'standby' ? null : closetFor(m, d, { not: l.b }); if (!sw) { left.push(short(l.a)); continue; } m = rewire(m, l.a, sw); changes.push(`Cable ${short(l.a)} to ${sw.id} instead of ${l.b}`); }
    return { model: m, changes, note: left.length ? `No closet is within 90 m of ${left.join(', ')}. Move it closer or add a closet.` : '' };
  },
  uplinks(model, rule) {
    let links = model.links; const changes = [];
    for (const id of rule.offenders) { const s = model.devices.find((d) => d.id === id), has = new Set(links.filter((l) => l.kind === 'fiber' && l.a === id).map((l) => l.b)), spare = model.devices.filter((d) => d.type === 'core-switch' && d.campus === s.campus && !has.has(d.id)).slice(0, 2 - has.size); if (!spare.length && has.size === 1) spare.push(model.devices.find((d) => d.id === [...has][0])); for (const c of spare) { links = [...links, { a: id, b: c.id, kind: 'fiber' }]; changes.push(`Add a second fibre uplink from ${id} to ${c.id}`); } }
    return { model: { ...model, links }, changes };
  },
  ztp(model, rule) {
    let m = model; const changes = [];
    for (const id of rule.offenders) { const d = m.devices.find((x) => x.id === id); if (!isAp(d) || !d.ztp || !d.serial) continue; const own = m.devices.find((x) => x.id === d.closet), sw = own ?? closetFor(m, d); if (!sw) continue; m = rewire(m, id, sw); changes.push(`Give ${short(id)} port ${m.devices.find((x) => x.id === id).port} on ${sw.id}`); }
    return { model: m, changes };
  },
  ssid6: (model, rule) => ({ model: { ...model, ssids: model.ssids.map((s) => (rule.offenders.includes(`SSID:${s.name}`) ? { ...s, bands: s.bands.filter((b) => b !== '6') } : s)) }, changes: rule.offenders.map((x) => `Take ${x.slice(5)} off 6 GHz`) }),
  isolation: (model, rule) => ({ model: { ...model, ssids: model.ssids.map((s) => (rule.offenders.includes(`SSID:${s.name}`) ? { ...s, isolation: s.vlan_by_group ? 'per-role' : 'ssid-wide' } : s)) }, changes: rule.offenders.map((x) => `Set client isolation on ${x.slice(5)} to ${model.ssids.find((s) => s.name === x.slice(5))?.vlan_by_group ? 'per role' : 'the whole SSID'}`) }),
  widths: (model) => ({ model: radioPatch(model, (p) => { p['2.4'].width = 20; p['5'].width = Math.min(20, p['5'].width); p['6'].width = Math.min(40, p['6'].width); return p; }), changes: ['Set channel widths to 20 MHz on 2.4 and 5 GHz and at most 40 MHz on 6 GHz'] }),
  power: (model) => ({ model: radioPatch(model, (p) => { p['5'].tx = clamp(p['5'].tx, 5, maxTx(p)); p['6'].tx = Math.min(p['6'].tx, 10); p['2.4'].tx = Math.min(p['2.4'].tx, p['5'].tx - 6); return p; }), changes: ['Bring transmit power back to 5 to 10 dBm on 5 and 6 GHz, with 2.4 GHz at least 6 dB lower'] }),
  casting: (model) => ({ model: { ...model, policy: { ...model.policy, casting: { ...model.policy?.casting, gateway: 'per-room', serves: [...new Set([...(model.policy?.casting?.serves ?? []), 'staff'])] } } }, changes: ['Turn on the per-room discovery gateway for staff'] }),
};
// Move access points off an overloaded closet, farthest first, while another closet can take them.
function relieve(model, rule) {
  let m = model; const changes = [], left = [], over = (id) => { const now = runRules(m); return now.some((r) => (r.id === 'poe' || r.id === 'ports') && r.offenders.includes(id)); };
  for (const id of rule.offenders) {
    const s = m.devices.find((d) => d.id === id), n0 = changes.length, mine = m.links.filter((l) => l.b === id && mainCable(l)).map((l) => ({ id: l.a, len: cableLength(m, l) })).sort((a, b) => b.len - a.len);
    for (const a of mine) { if (!over(id)) break; const d = m.devices.find((x) => x.id === a.id), to = closetFor(m, d, { not: id }); if (!to) continue; m = rewire(m, a.id, to); changes.push(`Cable ${short(a.id)} to ${to.id} instead of ${id}`); }
    if (over(id)) left.push(`${s.id}${changes.length > n0 ? ' (partly relieved)' : ''}`);
  }
  return { model: m, changes, note: left.length ? `No other closet can take enough devices from ${left.join(', ')}. It needs a second switch.` : '' };
}
export const fixable = (id) => Object.hasOwn(RECIPES, id);
export const needs = (id) => NEEDS[id] ?? 'This check needs a decision, so there is no automatic fix.';

// Returns { rule, option, why }. option: { title, changes, model, added, moved, removed, reaches, checks, coverage, note } or null.
const drain = (it) => { let s = it.next(); while (!s.done) s = it.next(); return s.value; };
export const fixRule = (model, id, o = {}) => drain(fixRuleSteps(model, id, o));
// The same answer with a pause after each step: onStep({ done, of, room }) for a progress line, stopped() to give up (resolves to null).
export async function fixRuleAsync(model, id, o = {}, { onStep, stopped = () => false, pause = () => new Promise((r) => setTimeout(r, 0)) } = {}) {
  const it = fixRuleSteps(model, id, o); let s = it.next();
  while (!s.done) { onStep?.(s.value); await pause(); if (stopped()) return null; s = it.next(); }
  return s.value;
}
function* fixRuleSteps(model, id, o) {
  const before = o.results ?? scenarioRules(model, o), rule = before.find((r) => r.id === id);
  if (!rule) return { rule: null, option: null, why: `There is no check called ${id}.` };
  if (rule.status !== 'fail' && rule.status !== 'warn') return { rule, option: null, why: `${rule.title}: this already passes.` };
  if (!fixable(id)) return { rule, option: null, why: needs(id) };
  const run = RECIPES[id](model, rule, o), r = typeof run.next === 'function' ? yield* run : run; if (!r.changes.length) return { rule, option: null, why: r.note || 'No change to this design clears the check on its own.' };
  const after = scenarioRules(r.model, o), now = after.find((x) => x.id === id), checks = checksDelta(before, after);
  if (checks.worse.some((c) => c.to === 'fail')) return { rule, option: null, why: `The change that would clear this makes another check fail (${checks.worse.filter((c) => c.to === 'fail').map((c) => c.title).join('; ')}), so it is not offered.` };
  return { rule, why: '', option: { title: rule.title, added: [], moved: [], removed: [], note: '', ...r, reaches: now.status === 'pass' || now.status === 'info', checks, offenders: [rule.offenders.length, now.offenders.length] } };
}
export const openIssues = (results) => [...bad(results).values()];

// ---------- the words, shared by the plan bar, the Checks pane and the Ask panel ----------
const pc = (v) => `${v >= 100 ? 100 : v > 99 ? 99 : Math.round(v)}%`;
export const STAMP = (calibrated) => (calibrated ? 'modelled, calibrated' : 'modelled, uncalibrated');
export function roomFixText(fix, o, calibrated = false) {
  const k = fix.goal, L = [`${fix.target.name}: ${NAMES[k]} met on ${pc(fix.before[k])} of the room now, ${pc(o.after[k])} after. All four requirements: ${pc(fix.before.all)} to ${pc(o.after.all)}. (${STAMP(calibrated)}, ${fix.band} GHz${fix.cell > 1 ? `, ${fix.cell} m grid` : ''})`];
  if (!o.reaches) L.push(`This helps but does not reach ${GOAL_PCT}% of the room.`);
  if (o.worse.length) L.push(`Gets worse: ${o.worse.slice(0, 3).map((r) => `${r.name} ${pc(r.from)} to ${pc(r.to)}`).join(', ')}.`);
  L.push(...checksText(o.checks)); return L;
}
export function checksText(c) {
  const L = [], t = (r) => r.title.replace(/ \(.*\)$/, '');
  if (c.fixed.length) L.push(`Clears: ${c.fixed.map(t).join('; ')}.`);
  if (c.better.length) L.push(`Improves: ${c.better.map((r) => `${t(r)} (${r.offenders[0]} to ${r.offenders[1]} flagged)`).join('; ')}.`);
  if (c.worse.length) L.push(`Watch: ${c.worse.map((r) => `${t(r)} (${r.offenders[0]} to ${r.offenders[1]} flagged)`).join('; ')}.`);
  return L;
}
export const ruleFixText = (fix) => { const o = fix.option; return [o.reaches ? 'This clears the check.' : `This leaves ${o.offenders[1]} of ${o.offenders[0]} flagged.`, ...checksText({ ...o.checks, fixed: o.checks.fixed.filter((c) => c.id !== fix.rule.id), better: o.checks.better.filter((c) => c.id !== fix.rule.id) }), ...(o.note ? [o.note] : [])]; };
