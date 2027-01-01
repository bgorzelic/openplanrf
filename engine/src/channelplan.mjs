// Multi-floor, multi-band channel plan. Every AP on every floor is one node; coupling between two APs is the received power each
// hears from the other through walls and floors (the RF engine's apLevels), so a channel reused directly above or below costs as much
// as one next door. Per band: 5 GHz (20 or 40 MHz, with or without DFS), 6 GHz (40 MHz, no DFS in the US), 2.4 GHz on a subset of APs
// (channels 1/6/11, about one AP in three, spread across floors). The planner avoids co-channel first, then adjacent channels.
import { apLevels, crowdLevels, CCA, DEFAULT_RF, outdoorAp, safeChannels } from './rf.mjs';
import { planChannels, channelsFor } from './channels.mjs';
import { DFS_RULES, channelRule, regionOf, riskDb } from './dfs.mjs';
import { activeSources, radarHits } from './interferers.mjs';
import { clearChannels, wifiOverlaps } from './spectrum.mjs';

const mw = (dbm) => (Number.isFinite(dbm) ? 10 ** (dbm / 10) : 0);

// Accept campus model devices, or placement output ({x, y, z, floor}) converted to the engine's frame (pos = [x, height, y])
export function toEngineAps(aps) {
  return aps.map((a, i) => (a.pos ? a : { id: a.id ?? `AP-${i + 1}`, type: 'ap', campus: a.campus ?? 'N', building: a.building ?? 'A', floor: a.floor ?? 1, room: a.room, archetype: a.archetype ?? 'classroom', pos: [a.x, a.z ?? ((a.floor ?? 1) - 1) * 4 + 3, a.y] }));
}

// Pick which APs keep a 2.4 GHz radio: farthest-point sampling over all floors (3D distance), about `share` of the APs
export function pick24(aps, share = 1 / 3) {
  if (!aps.length) return new Set(); // a project can be opened before its first AP is placed
  const n = Math.max(1, Math.round(aps.length * share)), d = (a, b) => Math.hypot(a.pos[0] - b.pos[0], (a.pos[1] - b.pos[1]) * 1.5, a.pos[2] - b.pos[2]); // vertical distance weighted up: the slab is a weak barrier at 2.4
  const out = [aps.reduce((b, a) => (a.pos[0] + a.pos[2] < b.pos[0] + b.pos[2] ? a : b))];
  while (out.length < n) out.push(aps.filter((a) => !out.includes(a)).reduce((b, a) => (Math.min(...out.map((o) => d(a, o))) > Math.min(...out.map((o) => d(b, o))) ? a : b)));
  return new Set(out.map((a) => a.id));
}

// Zigbee and Thread channels that share no spectrum with the 2.4 GHz Wi-Fi channels a plan uses, most room first. roomMHz is the widest
// whole-MHz guard at which spectrum.mjs still calls the channel clear, so it is the gap to the nearest Wi-Fi channel edge, rounded down.
// `shared` lists the other channels with the Wi-Fi channels they lie under. US channels, and spectrum only: nothing here knows power,
// distance or how busy either network is. Null when the plan has no 2.4 GHz Wi-Fi.
export function zigbeeAdvice(used24) {
  const wifiChannels = [...new Set(used24)].sort((x, y) => x - y); if (!wifiChannels.length) return null;
  const wifi = wifiChannels.map((ch) => ({ band: '2.4', ch })), room = new Map();
  for (let g = 0, c = clearChannels('zigbee', wifi); c.length; c = clearChannels('zigbee', wifi, { guardMHz: ++g })) for (const x of c) room.set(x.ch, { ch: x.ch, mhz: x.mhz, roomMHz: g });
  const shared = clearChannels('zigbee', []).filter((c) => !room.has(c.ch)).map((c) => ({ ch: c.ch, mhz: c.mhz, wifi: wifiOverlaps(c)['2.4'].filter((w) => wifiChannels.includes(w)) }));
  return { wifiChannels, clear: [...room.values()].sort((a, b) => b.roomMHz - a.roomMHz || a.ch - b.ch), shared };
}

// Over seating, two aimed antennas on one channel that hear each other above carrier sense count as this much extra coupling: they would take turns on air as well as
// spoil each other's signal. ASSUMPTION, a planning weight and not a measured level: of -75 to -55 dBm tried on the two stadium samples, this one left no such pair
// and no failing access point in either.
const TURNS_DBM = -62;

export function planAllBands(model, { width5 = 20, dfs = false, width6 = 40, share24 = 1 / 3, s = {}, region = null } = {}) {
  dfs ||= !!model.dfs; const aps = toEngineAps(model.devices ? model.devices.filter((d) => d.type === 'ap') : model.aps), ctx = { rooms: model.rooms || [], radio: model.radio };
  const bands = [['5', width5, channelsFor('5', width5, { dfs }), aps], ['6', width6, channelsFor('6', width6), aps]];
  const on24 = pick24(aps, share24); bands.push(['2.4', 20, [1, 6, 11], aps.filter((a) => on24.has(a.id))]);
  const R = regionOf(model, region), radars = activeSources(model).filter((x) => x.kind === 'radar'), rule = (a, c) => channelRule(R.region, c, width5, { outdoor: outdoorAp(a) }), byId = new Map(aps.map((a) => [a.id, a]));
  // 5 GHz: only what the region allows, never a channel where a radar is known to be heard, and a DFS channel only when it is worth the risk
  const five = { allowed: (id, c) => { const a = byId.get(id), r = rule(a, c); return r.allowed && !(r.dfs && radarHits(radars, [a], [c], width5).length); }, ...(dfs ? { riskDb: (id, c) => riskDb(rule(byId.get(id), c), { outdoor: outdoorAp(byId.get(id)) }) } : {}) };
  const out = { aps: aps.map((a) => ({ id: a.id, floor: a.floor, room: a.room, building: a.building })), bands: {} };
  for (const [band, width, pool, set] of bands) {
    if (!set.length || !pool.length) { out.bands[band] = { width, pool, used: 0, conflicts: [], note: pool.length ? 'no APs on this band' : 'no channels in the table for this width' }; continue; }
    const lvl = apLevels(set, { ...DEFAULT_RF, ...s }, ctx, band), ids = set.map((a) => a.id), crowd = crowdLevels(set, { ...DEFAULT_RF, ...s }, ctx, band), pair = (i, j) => mw(lvl[i][j]) + mw(lvl[j][i]);
    const plan = planChannels(ids, (i, j) => pair(i, j) + (crowd ? mw(crowd[i][j]) + mw(crowd[j][i]) + (pair(i, j) > mw(CCA - 1) ? 10 ** (TURNS_DBM / 10) : 0) : 0), pool, { band, width, conflictMw: 2 * mw(CCA), settle: crowd ? 3000 : 0, ...(band === '5' ? five : {}) });
    const ch = Object.fromEntries(plan.channels), conflicts = plan.conflicts.filter(([a, b]) => !crowd || pair(ids.indexOf(a), ids.indexOf(b)) > 2 * mw(CCA)).map(([a, b]) => { const i = ids.indexOf(a), j = ids.indexOf(b); return { a, b, dbm: +Math.max(lvl[i][j], lvl[j][i]).toFixed(1), sameFloor: set[i].floor === set[j].floor }; });
    out.aps.forEach((r) => { if (r.id in ch) r[`ch${band.replace('.', '')}`] = ch[r.id]; });
    if (band === '5' && dfs) {
      const safe = safeChannels(set, plan.channels, { width }, lvl, R.region); out.aps.forEach((r) => { if (safe.has(r.id)) { const x = rule(byId.get(r.id), r.ch5); r.dfs = { safe: safe.get(r.id), weather: x.weather, checkS: x.checkS }; } });
      const on = out.aps.filter((r) => r.dfs), { name, awayMin } = DFS_RULES[R.region]; out.dfs = { ...R, name, awayMin, count: on.length, noSafe: on.filter((r) => r.dfs.safe == null).map((r) => r.id) };
    }
    out.bands[band] = { width, pool, used: new Set(Object.values(ch).filter((c) => c != null)).size, poolSize: pool.length, conflicts, verticalConflicts: conflicts.filter((c) => !c.sameFloor).length };
  }
  out.zigbee = zigbeeAdvice(out.aps.map((a) => a.ch24).filter((c) => c != null));
  return out;
}

// Plain-text per-floor plan for reports and reviews
export function planText(p) {
  const floors = [...new Set(p.aps.map((a) => `${a.building ?? ''}${a.floor}`))].sort(), lines = [];
  for (const [b, x] of Object.entries(p.bands)) lines.push(`${b} GHz @ ${x.width} MHz: ${x.used ?? 0} of ${x.poolSize ?? x.pool.length} channels used, ${x.conflicts?.length ?? 0} same-channel pairs heard above -82 dBm (${x.verticalConflicts ?? 0} between floors)${x.note ? ` - ${x.note}` : ''}`);
  for (const f of floors) { lines.push('', `Building ${f.slice(0, -1) || '-'} floor ${f.slice(-1)}`); for (const a of p.aps.filter((x) => `${x.building ?? ''}${x.floor}` === f)) lines.push(`  ${a.id.padEnd(12)} ${String(a.room ?? '').padEnd(10)} 5:${String(a.ch5 ?? '-').padStart(4)}  6:${String(a.ch6 ?? '-').padStart(4)}  2.4:${String(a.ch24 ?? 'off').padStart(4)}`); }
  return lines.join('\n');
}
