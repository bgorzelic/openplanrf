// Adapter between the engine and the campus model. Auto-placement (engine/src/placement.mjs) becomes campus AP devices:
// names in the project convention, closets, cabling, reuse groups, zero-touch configs; plus a diff against the current design.
// The multi-floor channel plan (engine/src/channelplan.mjs) becomes per-floor rows, a CSV, a design comparison and reuse groups.
// Pure: runs in the browser and in Node. Placement x,y are plan metres = room box x and z (world frame); device pos is [x, mount height, z].
import { DEFAULTS as PLACE, placeAps, refine } from '../../engine/src/placement.mjs';
import { planAllBands } from '../../engine/src/channelplan.mjs';
import { apLevels, assignChannels, DEFAULT_RF, CCA } from '../../engine/src/rf.mjs';
import { LIMITS, poeDraw } from './rules.js';
import { heatmap, floorsOf } from './heatmap.js';
import { csvCell } from './bom.js';

export const AUTO_DEFAULTS = { clientsPerAp: PLACE.clientsPerAp, corridorSpacingM: 25, stagger: true, refine: false, rounds: 6 };
export const CH_DEFAULTS = { width5: 20, dfs: false, width6: 40, share24: 1 / 3 };
const LARGE = ['gym', 'auditorium', 'cafeteria', 'library']; // the large_room radio profile, as in spec.py
const AP_W = 30; // PoE+ worst case per AP, as rules.js budgets it
const mw = (d) => (Number.isFinite(d) ? 10 ** (d / 10) : 0);
const bkey = (x) => `${x.campus}|${x.building}`;
const fkey = (x) => `${x.campus}-${x.building}-${x.floor}`;
const roomOf = (model, a) => model.rooms.find((r) => r.name === a.room && r.campus === a.campus && r.building === a.building && r.floor === a.floor);
export const groupName = (i) => (i < 26 ? 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[i] : `Z${i}`);
const cable = (a, s) => Math.abs(a.pos[0] - s.pos[0]) + Math.abs(a.pos[1] - s.pos[1]) + Math.abs(a.pos[2] - s.pos[2]) + LIMITS.cableSlack; // rules.js cableLength
const mountY = (model, a) => { const r = roomOf(model, a), b = model.campuses[a.campus].buildings[a.building], fh = b.floor_h ?? 4; return r ? r.box[1] + r.box[4] - 0.3 : (a.floor - 1) * fh + fh - 0.3; }; // ceiling less 0.3 m, as spec.py

// Placement output (one building) -> bare AP devices in the world frame
const toBare = (model, a, campus, building) => {
  const outdoor = Boolean(a.outdoor), d = { type: 'ap', model: outdoor ? 'REF-AP-OUTDOOR' : 'REF-AP', campus, building, floor: a.floor, room: a.room,
    archetype: a.room ? a.archetype : 'gap', outdoor, ...(a.mount ? { mount: a.mount } : {}), ...(a.antenna ? { antenna: structuredClone(a.antenna) } : {}), why: a.why, ...(a.mount === 'stand' && model.radio?.stand ? { ztp: { radio_profile: 'stand' } } : {}) };
  d.pos = outdoor ? [a.x, a.z, a.y] : [a.x, mountY(model, d), a.y];
  return d;
};

// Coverage for refine(): 5 GHz primary signal from the heatmap grid against the requirement, per 1 m cell, on one building's floors.
// The stub report switches every AP on one channel: the primary layer is the best AP's level, which no channel choice changes.
export function coverageFor(model, campus, building, s = DEFAULT_RF, req = -67) {
  const floors = floorsOf(model).filter((f) => f.campus === campus && f.building === building);
  return (aps) => {
    const devs = aps.map((a, i) => ({ ...toBare(model, a, campus, building), id: `C${i}` })), tmp = { ...model, devices: devs }, stub = { rows: devs.map((d) => ({ id: d.id, channel: 36, duty: 0 })) };
    return floors.flatMap((f) => { const r = heatmap(tmp, s, f, { bands: ['5'], report: stub }), P = r.bands['5'].primary, out = [];
      for (let c = 0; c < r.nc; c++) if (r.room[c] >= 0) out.push({ x: r.x0 + ((c % r.nx) + 0.5) * r.cell, y: r.z0 + (Math.floor(c / r.nx) + 0.5) * r.cell, floor: f.floor, ok: P[c] >= req }); return out; });
  };
}

// DSATUR on the RF engine's contention graph: the reuse rule's own test (either AP hears the other at or above carrier sense)
// Antennas aimed down at a stand hardly hear each other, so that rule alone would put them all on one channel while their crowds hear every one of them.
// A design with stands takes its groups from the channel planner instead: it weighs how strongly each pair couples and spreads them over the channels.
export function reuseGroups(aps, model) {
  if (aps.some((a) => a.mount === 'stand')) { const ch = planAllBands({ ...model, devices: aps }, CH_DEFAULTS).aps.map((a) => a.ch5), used = [...new Set(ch)].sort((x, y) => x - y); return ch.map((c) => groupName(used.indexOf(c))); }
  const lvl = apLevels(aps, DEFAULT_RF, model), adj = aps.map((a, i) => new Set(aps.map((_, j) => j).filter((j) => j !== i && a.campus === aps[j].campus && Math.max(lvl[i][j], lvl[j][i]) >= CCA))), col = new Array(aps.length).fill(-1);
  for (let n = 0; n < aps.length; n++) { let p = -1, ps = -1, pd = -1; aps.forEach((_, i) => { if (col[i] >= 0) return; const sat = new Set([...adj[i]].filter((j) => col[j] >= 0).map((j) => col[j])).size; if (sat > ps || (sat === ps && adj[i].size > pd)) { p = i; ps = sat; pd = adj[i].size; } });
    const used = new Set([...adj[p]].map((j) => col[j])); let c = 0; while (used.has(c)) c++; col[p] = c; }
  return col.map(groupName);
}

// Proposal: placement per building (each building's rooms on its own, so stagger and office clustering never cross buildings), optional
// coverage refinement and any APs the caller places by hand (o.extra: [{ campus?, building?, floor?, room, x, z }]), then names, closets, cabling, reuse groups and ztp configs. Nothing in `model` changes.
export function propose(model, o = {}, s = DEFAULT_RF, req = -67) {
  o = { ...AUTO_DEFAULTS, ...o }; const byB = new Map(), bare = [], skipped = []; let refined = 0;
  for (const r of model.rooms) (byB.get(bkey(r)) || byB.set(bkey(r), []).get(bkey(r))).push(r);
  for (const [k, rooms] of byB) {
    const [campus, building] = k.split('|'), fh = model.campuses[campus].buildings[building].floor_h ?? 4;
    let res = placeAps(rooms, { clientsPerAp: o.clientsPerAp, corridorSpacingM: o.corridorSpacingM, floorHeightM: fh, ...(o.stagger ? {} : { staggerM: 0 }) });
    if (o.refine) { res = refine(res, rooms, coverageFor(model, campus, building, s, req), { rounds: o.rounds }); refined += res.summary.refinedAdded; }
    for (const e of (o.extra ?? []).filter((q) => (q.campus ?? campus) === campus && (q.building ?? building) === building)) { const floor = e.floor ?? 1, r = rooms.find((q) => q.floor === floor && q.name === e.room); if (!r) throw new Error(`no room "${e.room}" on floor ${floor}`); res.aps.push({ floor, room: r.name, archetype: r.archetype, outdoor: false, x: e.x, y: e.z, why: 'placed by hand to close a predicted gap' }); }
    bare.push(...res.aps.map((a) => toBare(model, a, campus, building))); skipped.push(...res.skipped.map((x) => ({ ...x, campus, building })));
  }
  const order = (d) => [d.campus, d.building, String(d.floor).padStart(3, '0')].join('|'); bare.sort((a, b) => order(a).localeCompare(order(b)));
  bare.forEach((d, i) => (d.id = `${d.campus}-${d.building}${d.floor}-AP-${String(i + 1).padStart(2, '0')}`));
  // closets: the access switch in the same building with the shortest run that still has ports, PoE and run length inside the rules.js limits.
  // Cameras, NVRs and sensors stay where they are, so their ports and power are already taken.
  const sws = model.devices.filter((d) => d.type === 'access-switch'), load = new Map(sws.map((s) => [s.id, 0])), links = [];
  const gone = new Set(model.devices.filter((d) => d.type === 'ap').map((d) => d.id)), kept = { ...model, links: model.links.filter((l) => !gone.has(l.a)) };
  const held = new Map(sws.map((s) => [s.id, { runs: kept.links.filter((l) => l.kind === 'cable' && l.b === s.id).length, watts: poeDraw(kept, s), ports: new Set(model.devices.filter((d) => d.type !== 'ap' && d.closet === s.id && d.port != null).map((d) => d.port)) }]));
  for (const d of bare) {
    const fit = sws.filter((w) => w.campus === d.campus && w.building === d.building).map((w) => ({ w, len: cable(d, w) })).sort((x, y) => x.len - y.len)
      .find(({ w, len }) => { const n = load.get(w.id) + 1, h = held.get(w.id); return n + h.runs + (w.extra_poe_ports || 0) <= (w.ports || 0) - LIMITS.spareMin && h.watts + n * AP_W <= (w.watts_budget || 0) * LIMITS.poePct && len <= LIMITS.cableMax; });
    if (!fit) { Object.assign(d, { closet: null, port: null, unassigned: true }); continue; }
    const taken = held.get(fit.w.id).ports; let port = 1; while (taken.has(port)) port++; taken.add(port);
    load.set(fit.w.id, load.get(fit.w.id) + 1); Object.assign(d, { closet: fit.w.id, port }); links.push({ a: d.id, b: fit.w.id, kind: 'cable' });
  }
  const groups = reuseGroups(bare, model);
  // serials continue after the highest mock serial; management IPs come from the building's VLAN 99 subnet, skipping taken hosts
  const others = model.devices.filter((d) => d.type !== 'ap'), sn = Math.max(0, ...others.map((d) => +(/(\d+)$/.exec(d.serial || '')?.[1] ?? 0)));
  const taken = new Set(others.map((d) => d.mgmt_ip).filter(Boolean)), ip = (d) => { const sub = model.subnets.find((x) => x.campus === d.campus && x.building === d.building && x.vlan === 99); if (!sub) return null; const pre = sub.cidr.split('.').slice(0, 3).join('.'); for (let k = 10; k < 255; k++) if (!taken.has(`${pre}.${k}`)) { taken.add(`${pre}.${k}`); return `${pre}.${k}`; } return null; };
  const ssids = model.ssids.map((x) => x.name);
  bare.forEach((d, i) => {
    const prof = d.ztp?.radio_profile ?? (d.outdoor ? 'outdoor' : LARGE.includes(d.archetype) ? 'large_room' : 'classroom'), b = model.campuses[d.campus].buildings[d.building];
    Object.assign(d, { watts: AP_W, group: groups[i], mgmt_ip: ip(d), serial: `SN-MOCK-${String(sn + i + 1).padStart(4, '0')}`, state: 'draft' });
    d.ztp = { kind: 'access-point', label: d.id, model: d.model, network: model.campuses[d.campus].name, serial: d.serial, location: { building: b.name, floor: d.floor, room: d.room, xyz_m: d.pos.map((v) => Math.round(v * 10) / 10), ...(d.mount ? { mount: d.mount } : {}) },
      uplink: { switch: d.closet, port: d.port, poe: '802.3at' }, radio_profile: prof, radio: structuredClone(model.radio?.[prof] ?? {}), reuse_group: d.group, ssids, mgmt_ip: d.mgmt_ip,
      ...(d.antenna ? { antenna: structuredClone(d.antenna) } : {}) };
  });
  return { aps: bare, links, skipped, summary: { total: bare.length, unassigned: bare.filter((d) => d.unassigned).length, groups: new Set(groups).size, refined, overNames: bare.length > 99, options: o, closets: sws.map((w) => ({ id: w.id, aps: load.get(w.id), max: (w.ports || 0) - LIMITS.spareMin - (w.extra_poe_ports || 0) - held.get(w.id).runs })) } };
}

// Rebuild each access switch's port list from its cable links (the Config tab and the push read it)
function switchPorts(m) {
  for (const w of m.devices.filter((d) => d.type === 'access-switch' && d.ztp)) {
    const t = w.ztp.ports?.[0] ?? { profile: 'ap_port', poe: true, native_vlan: 99, allowed_vlans: [10, 20, 30, 33, 40, 99] }, on = m.devices.filter((d) => d.type === 'ap' && d.closet === w.id).sort((a, b) => a.port - b.port);
    w.ztp.ports = on.map((a) => ({ ...structuredClone(t), port: a.port, device: a.id }));
  }
}
// Apply: a new model with the proposal's APs and cabling in place of the current ones
export function applyProposal(model, prop) {
  const m = structuredClone(model), gone = new Set(m.devices.filter((d) => d.type === 'ap').map((d) => d.id));
  m.devices = [...m.devices.filter((d) => d.type !== 'ap'), ...structuredClone(prop.aps)];
  m.links = [...m.links.filter((l) => !(l.kind === 'cable' && gone.has(l.a))), ...structuredClone(prop.links)]; switchPorts(m); return m;
}

// Diff: per floor and per archetype counts; inside each room, nearest pairs within 2 m are unchanged, farther pairs moved, the rest added/removed
export function diffDesign(model, prop) {
  const cur = model.devices.filter((d) => d.type === 'ap'), nu = prop.aps, status = new Map(), moved = [], removed = [], rk = (d) => `${fkey(d)}|${d.room}`, rooms = new Set([...cur, ...nu].map(rk));
  for (const k of rooms) {
    const C = cur.filter((d) => rk(d) === k), P = nu.filter((d) => rk(d) === k), pairs = [];
    C.forEach((c) => P.forEach((p) => pairs.push([Math.hypot(c.pos[0] - p.pos[0], c.pos[2] - p.pos[2]), c, p]))); pairs.sort((x, y) => x[0] - y[0]);
    const uc = new Set(), up = new Set(); for (const [dd, c, p] of pairs) { if (uc.has(c) || up.has(p)) continue; uc.add(c); up.add(p); status.set(p.id, dd <= 2 ? 'kept' : 'moved'); if (dd > 2) moved.push({ id: p.id, from: c.id, m: +dd.toFixed(1) }); }
    P.filter((p) => !up.has(p)).forEach((p) => status.set(p.id, 'added')); removed.push(...C.filter((c) => !uc.has(c)).map((c) => c.id));
  }
  const count = (list, key) => list.reduce((o, d) => ((o[key(d)] = (o[key(d)] || 0) + 1), o), {}), fc = count(cur, fkey), fp = count(nu, fkey), ac = count(cur, (d) => d.archetype), ap = count(nu, (d) => d.archetype);
  const floors = floorsOf(model).map((f) => ({ key: f.key, label: f.label, campus: f.campus, building: f.building, floor: f.floor, cur: fc[f.key] || 0, prop: fp[f.key] || 0 }));
  const arch = [...new Set([...Object.keys(ac), ...Object.keys(ap)])].sort().map((a) => ({ arch: a, cur: ac[a] || 0, prop: ap[a] || 0 }));
  return { status, moved, removed, added: nu.filter((p) => status.get(p.id) === 'added').map((p) => p.id), kept: nu.filter((p) => status.get(p.id) === 'kept').length, floors, arch, cur: cur.length, prop: nu.length };
}

// ---------- channel plan ----------
export const channelPlan = (model, o = {}) => planAllBands(model, { ...CH_DEFAULTS, ...o });
// Rows per building and floor, in the heatmap's floor order
export function planFloors(model, plan) {
  const by = new Map(plan.aps.map((a) => [a.id, a])), aps = model.devices.filter((d) => d.type === 'ap');
  return floorsOf(model).map((f) => ({ ...f, rows: aps.filter((d) => fkey(d) === f.key).map((d) => ({ ...by.get(d.id), id: d.id, room: d.room })) })).filter((f) => f.rows.length);
}
export function planCsv(model, plan) {
  const radar = !!plan.dfs, head = ['building', 'floor', 'AP', 'room', 'ch5', ...(radar ? ['ch5_if_radar'] : []), 'ch6', 'ch24'], aps = new Map(model.devices.filter((d) => d.type === 'ap').map((d) => [d.id, d]));
  return [head.join(','), ...plan.aps.map((a) => [model.campuses[aps.get(a.id)?.campus]?.buildings[a.building]?.name ?? a.building, a.floor, a.id, a.room, a.ch5, ...(radar ? [a.dfs ? a.dfs.safe ?? 'none' : ''] : []), a.ch6, a.ch24 ?? 'off'].map(csvCell).join(','))].join('\n');
}
// The plan's Zigbee and Thread advice as whole sentences for the channel plan pane; '' when the plan has no 2.4 GHz Wi-Fi.
const andList = (a) => (a.length < 2 ? String(a[0] ?? '') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
export function zigbeeText(plan) {
  const z = plan.zigbee; if (!z) return '';
  const w = `this plan's 2.4 GHz Wi-Fi on channel${z.wifiChannels.length === 1 ? '' : 's'} ${andList(z.wifiChannels)}`, only = 'This is shared spectrum only, on US channels: it does not account for power, distance or how busy either network is.';
  if (!z.clear.length) return `Every Zigbee and Thread channel shares spectrum with ${w}. ${only}`;
  const c = z.clear, top = c.filter((x) => x.roomMHz === c[0].roomMHz).map((x) => x.ch);
  if (c.length === 1) return `Zigbee and Thread channel ${c[0].ch} is the only one that shares no spectrum with ${w}, with ${c[0].roomMHz} MHz to the nearest Wi-Fi channel edge. ${only}`;
  return `Zigbee and Thread channels ${andList(c.map((x) => x.ch))} share no spectrum with ${w}, listed with the most room first: ${top.length === 1 ? `channel ${top[0]} has` : `channels ${andList(top)} each have`} ${c[0].roomMHz} MHz to the nearest Wi-Fi channel edge. ${only}`;
}
// The plan's radar (DFS) position as whole sentences; '' when the plan does not allow DFS channels.
export function dfsText(plan) {
  const d = plan.dfs; if (!d) return '';
  const rules = `Radar rules: ${d.name}${d.assumed ? ', assumed because the site has no country set' : ''}. How likely radar is here is not known, so the caution is an assumption.`;
  if (!d.count) return `No access point needs a DFS channel: channels without radar rules are clean enough. ${rules}`;
  const none = d.noSafe, why = 'where the other channels would carry clearly more interference';
  const go = none.length ? `${andList(none.slice(0, 5))}${none.length > 5 ? ` and ${none.length - 5} more` : ''} ${none.length === 1 ? 'has' : 'have'} no such channel and would go off the air.` : '';
  const move = none.length === d.count ? `If one hears radar it needs a channel without radar rules. ${go}` : `${none.length ? 'The others have' : d.count === 1 ? 'It has' : 'Each has'} a channel without radar rules to move to if it hears radar, and stays off the old one for ${d.awayMin} minutes. ${go}`.trim();
  return `${d.count} of ${plan.aps.length} access points use DFS channels, ${why}. ${move} ${rules}`;
}
// Same-channel pairs on 5 GHz under the planner's test (both directions summed above twice carrier sense), for any per-AP channel map
const conflicts5 = (aps, lvl, ch) => { let n = 0; aps.forEach((a, i) => aps.forEach((b, j) => { if (j > i && ch.get(a.id) != null && ch.get(a.id) === ch.get(b.id) && mw(lvl[i][j]) + mw(lvl[j][i]) > 2 * mw(CCA)) n++; })); return n; };
// Planner (per AP) against the design (per reuse group): the RF engine's assignChannels on the design's groups at the planner's width and DFS
export function compareDesign(model, plan, o = {}) {
  o = { ...CH_DEFAULTS, ...o }; const aps = model.devices.filter((d) => d.type === 'ap'), lvl = apLevels(aps, DEFAULT_RF, model), des = assignChannels(aps, { ...DEFAULT_RF, width: o.width5, dfs: o.dfs }, model, lvl), pl = new Map(plan.aps.map((a) => [a.id, a.ch5]));
  const part = (m) => { const seen = new Map(); return aps.map((a) => { const c = m.get(a.id); if (!seen.has(c)) seen.set(c, seen.size); return seen.get(c); }).join(','); };
  return { design: des, groups: new Set(aps.map((a) => a.group)).size, designUsed: new Set(des.values()).size, designConflicts: conflicts5(aps, lvl, des), plannerUsed: new Set(pl.values()).size, plannerConflicts: conflicts5(aps, lvl, pl),
    differ: aps.filter((a) => des.get(a.id) !== pl.get(a.id)).length, samePartition: part(des) === part(pl) };
}
// The planner's 5 GHz plan as reuse groups: one group per channel in use, lowest channel first
export function groupsFromPlan(model, plan) {
  const m = structuredClone(model), ch = new Map(plan.aps.map((a) => [a.id, a.ch5])), used = [...new Set(ch.values())].filter((c) => c != null).sort((x, y) => x - y);
  for (const d of m.devices.filter((x) => x.type === 'ap')) { const i = used.indexOf(ch.get(d.id)); if (i < 0) continue; d.group = groupName(i); if (d.ztp) d.ztp.reuse_group = d.group; }
  return m;
}
