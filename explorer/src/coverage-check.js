// Share of each floor and room where the best AP reaches the primary signal requirement at 5 GHz. Same 1 m grid, path model and levels as the
// Plan view's primary layer with default settings (tests hold the two together), without its channels, SINR and rate work: a cell is
// settled by the first AP that reaches it, nearest first, so this is cheap enough to run with the design checks.
import { hasPattern } from '../../engine/src/antenna.mjs';
import { OUTDOOR_ARCHETYPES, apTxDbm, AP_GAIN, attachWalls, pathGeometry, pathLossDb, pointInRoom, CLIENT_HEIGHT_M, DEFAULT_RF } from '../../engine/src/rf.mjs';

// Squared distance beyond which an AP cannot meet the target on a floor even with nothing in the way, indoors or outdoors (loss rises with
// distance, so bisection finds it). APs past it are skipped before the costly wall count; the answer is the same, only faster.
function reach2(a, floor, maxLoss, rf, outdoors) { // outdoors: the site has outdoor areas or APs. Those paths cross no slabs, whatever floor each end is on
  const g = { walls: 0, floors: Math.abs((a.floor ?? 1) - (floor ?? 1)), los: true, ...(hasPattern(a.antenna) ? { pat: 0, peak: a.antenna.gainDbi } : {}) };
  const clear = (d) => Math.min(pathLossDb({ ...g, d }, '5', rf), outdoors ? pathLossDb({ ...g, floors: 0, d, mode: 'o2o' }, '5', rf) : Infinity) <= maxLoss;
  if (!clear(1)) return -1;
  let lo = 1, hi = 2; while (clear(hi) && hi < 1e5) { lo = hi; hi *= 2; }
  while (hi - lo > 0.01) { const mid = (lo + hi) / 2; if (clear(mid)) lo = mid; else hi = mid; }
  return hi ** 2;
}

// The checks re-run on every edit and once per card on the Projects page, so recent answers are kept, keyed by everything the result reads.
const RECENT = new Map(), KEEP = 24;
const SIGNAL_KEYS = ['power', 'rssi', 'paths', 'wallDb', 'wallMaterial', 'floorDb', 'pathN', 'levelOff', 'wallScale', 'outdoorEnv', 'buildingType', 'belP'];
export function primaryCoverage(model, { target, cell = 1, clientH = CLIENT_HEIGHT_M, rf = DEFAULT_RF }) {
  rf = { ...DEFAULT_RF, ...rf };
  // Primary RSSI reads path loss, Tx and the client signal offset. Noise, airtime, fleet, channel width and calibration labels do not affect it.
  const signal = Object.fromEntries(SIGNAL_KEYS.map((k) => [k, rf[k]]));
  const key = JSON.stringify([target, cell, clientH, signal, model.rooms, model.walls, model.foliage, model.levels, model.radio, model.devices.filter((d) => d.type === 'ap').map((a) => [a.pos, a.campus, a.building, a.floor, a.room, a.outdoor, a.archetype, a.antenna, a.ztp?.radio_profile, a.ztp?.radio])]);
  let out = RECENT.get(key); if (out) RECENT.delete(key); else out = measure(model, target, cell, clientH, rf);
  RECENT.set(key, out); if (RECENT.size > KEEP) RECENT.delete(RECENT.keys().next().value);
  return out;
}
function measure(model, target, cell, clientH, rf) {
  const aps = model.devices.filter((d) => d.type === 'ap'), rooms = model.rooms || [], floors = new Map(), outdoors = aps.some((a) => a.outdoor) || rooms.some((r) => OUTDOOR_ARCHETYPES.has(String(r.archetype || '').toLowerCase()));
  attachWalls(model);
  const eirp = aps.map((a) => apTxDbm(a, model, '5') + (rf.power || 0) + AP_GAIN['5'] + rf.rssi - DEFAULT_RF.rssi);
  for (const r of rooms) { const k = `${r.campus}-${r.building}-${r.floor}`; if (!floors.has(k)) floors.set(k, []); floors.get(k).push(r); }
  return [...floors].map(([key, mine]) => {
    const { campus, building, floor } = mine[0], x0 = Math.min(...mine.map((r) => r.box[0])), z0 = Math.min(...mine.map((r) => r.box[2])), x1 = Math.max(...mine.map((r) => r.box[0] + r.box[3])), z1 = Math.max(...mine.map((r) => r.box[2] + r.box[5]));
    const tally = mine.map((r) => ({ name: r.name, archetype: r.archetype, cells: 0, ok: 0 })), nx = Math.max(1, Math.ceil((x1 - x0) / cell - 1e-9)), nz = Math.max(1, Math.ceil((z1 - z0) / cell - 1e-9));
    const reach = aps.map((a, j) => reach2(a, floor, eirp[j] - target, rf, outdoors));
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
      const x = x0 + (i + 0.5) * cell, z = z0 + (k + 0.5) * cell, ri = mine.findIndex((r) => pointInRoom(r, x, z)); if (ri < 0) continue;
      const pos = [x, mine[ri].box[1] + clientH, z], pt = { pos, floor, campus, room: mine[ri].name }, t = tally[ri]; t.cells++;
      const near = [];
      for (let j = 0; j < aps.length; j++) { const p = aps[j].pos, d2 = (p[0] - x) ** 2 + (p[1] - pos[1]) ** 2 + (p[2] - z) ** 2; if (d2 <= reach[j]) near.push([d2, j]); }
      near.sort((a, b) => a[0] - b[0]);
      if (near.some(([, j]) => eirp[j] - pathLossDb(pathGeometry(pt, aps[j], rooms, rf.paths), '5', rf) >= target)) t.ok++;
    }
    const sum = (f) => tally.reduce((n, t) => n + t[f], 0), pct = (ok, n) => (n ? (100 * ok) / n : 0);
    return { key, campus, building, floor, cells: sum('cells'), pct: pct(sum('ok'), sum('cells')), rooms: tally.filter((t) => t.cells).map((t) => ({ ...t, pct: pct(t.ok, t.cells) })) };
  });
}
