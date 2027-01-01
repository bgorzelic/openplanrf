// Interference scenarios for a placed design. One propagation model gives every signal and every interferer: log-distance loss
// (FSPL at 1 m + 30 log10 d), plus wall loss for each room-box wall the path crosses, plus floor loss per floor.
// Carrier sense is soft: a co-channel AP heard at mean level L costs airtime with probability Phi((L - CCA) / shadowDb), the chance that
// log-normal shadowing puts it above -82 dBm. Every co-channel AP also adds interference weighted by its own duty (its airtime need,
// solved as a fixed point from offered load). Adjacent channels add interference after the 802.11 rejection (phy.mjs). Nothing has a cliff.
// Conservative by construction: an audible neighbour is charged both airtime and duty-weighted interference; real CSMA removes most of the latter.
import { linkReport, aciRejectionDb } from './phy.mjs';
import { FSPL1 } from './calibrate.mjs';
import { CLIENT_RADIOS } from './clients.mjs';
import { planChannels, centreMHz, channelsFor } from './channels.mjs';
import { P2040, EMPIRICAL_ANALOG } from './materials.mjs';
import { relativeGainDb, hasPattern, antennaFor } from './antenna.mjs';
import { p1411, p2109, foliageDb, FOLIAGE_AM_DB, blockedLossDb, nuAt1GHz } from './outdoor.mjs';
import { channelRule, regionOf, riskDb } from './dfs.mjs';
import { CROWD_DB, crowdShare, groundY, roomClients } from './seating.mjs';
import { activeSources, onChannel, deferChance, clash, radarHits } from './interferers.mjs';

export const CCA = -82;
export const AP_TX = 8; // conducted dBm, the design's classroom 5 GHz power; each AP's own profile (model.radio) is used when present
const GAIN = { '2.4': 4.7, '5': 5.3, '6': 5.3 }; // reference AP per-band peak element gain, dBi: typical 2x2 indoor omni values, an assumption until a vendor profile replaces them
const MARGIN = 6; // dB a real client beats the spec sensitivity (assumption)
const CLIENT_H = 1; // m above the floor
export const LPI_CLIENT_DBM = { 20: 12, 40: 15, 80: 18, 160: 21, 320: 24 }; // US 6 GHz LPI client EIRP ceiling (WLAN Pros / Keith Parsons summary of FCC rules)
// rssi: the 'typical client' slider. It is an offset from its default (-62 = 0 dB) applied to the modelled signal, not an absolute level.
// duty: activity of OUTSIDE Wi-Fi only; each AP's duty is derived from its load. shadowDb: spread of the carrier-sense decision (shadowing, assumption 3-6 dB).
// demand: per-archetype [clients per room, Mbps each] overriding CLIENTS. edgeTarget: dBm the far-wall signal must meet (null = not checked).
export const DEFAULT_RF = { ext: -95, extSet: 'few', noiseRise: 0, power: 0, radar: false, dfs: false, width: 20, nss: 2, duty: 0.35, rssi: -62, wallDb: 3.5, wallMaterial: 'plasterboard', floorDb: 13, outdoorEnv: 'suburban', buildingType: 'traditional', belP: 0.5, clientTx: 14, fleet: null, demand: null, edgeTarget: null, shadowDb: 4, paths: '3d' };
// Fleet mix: share of a room's clients per radio class (ASSUMPTION: a plausible education fleet, not an inventory; replace with the district's Google Admin export).
// Client transmit power per class, dBm: laptops ~14-15, old iPad ~11, newer iPad ~17 (Hejnar, HPE, 2016; see RF-NOTES). sixShare: how many 6 GHz-capable clients actually sit on 6 GHz (assumption).
export const FLEET_TX = { 'intel-ax200-201': 14, 'intel-ax203': 14, 'mt7921': 14, 'qca6174a': 14, 'intel-ax210-211': 14, 'intel-be200': 14, 'ipad-wifi5': 11, 'ipad-wifi6': 17, 'ipad-wifi6e': 17, chromecast: 14 };
export const DEFAULT_FLEET = { shares: { 'intel-ax200-201': 0.30, 'intel-ax203': 0.30, mt7921: 0.05, qca6174a: 0.05, 'intel-ax210-211': 0.05, 'ipad-wifi5': 0.10, 'ipad-wifi6': 0.15 }, sixShare: 0.6 };
export const FLEET_CLASSES = CLIENT_RADIOS.filter((c) => c.id !== 'chromecast');
export const CLIENTS = { classroom: [28, 2], auditorium: [70, 1], gym: [50, 1], cafeteria: [75, 1], library: [25, 2], office: [8, 2], corridor: [5, 1], storage: [0, 0], warehouse: [0, 0],
  // vertical room types, per room: ASSUMPTIONS for sizing the airtime check, not measured demand
  ward: [4, 2], hotel_room: [2, 5], apartment: [4, 5], concourse: [200, 0.5], gate: [120, 1], retail: [30, 1], server_hall: [2, 5], stadium: [3000, 0.4] }; // [clients per room, Mbps each]; assumptions. Warehouse high bays assume no client demand until a site sets it.
export const POOLS = { // US centre channels, non-DFS first
  20: { std: [36, 40, 44, 48, 149, 153, 157, 161, 165], dfs: [52, 56, 60, 64, 100, 104, 108, 112, 116, 120, 124, 128, 132, 136, 140, 144] },
  40: { std: [38, 46, 151, 159], dfs: [54, 62, 102, 110, 118, 126, 134, 142] },
};
export const EXT_CHANNELS = { few: [36, 149, 157, 38, 151], most: [36, 40, 44, 48, 149, 153, 157, 161, 38, 46, 151, 159] };
const mw = (d) => 10 ** (d / 10), dbm = (x) => 10 * Math.log10(x);
const phi = (x) => { const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2), y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x / 2); return x >= 0 ? (1 + y) / 2 : (1 - y) / 2; };
// Channel relation by spectrum: 0 overlapping, 1 adjacent (edge gap under one width), 2 further. Works for mixed widths (outside Wi-Fi).
const relation = (band, c1, w1, c2, w2) => { const gap = Math.abs(centreMHz(band, c1) - centreMHz(band, c2)) - (w1 + w2) / 2; return gap < 0 ? 0 : gap < Math.min(w1, w2) ? 1 : 2; };
const rejectDb = (k) => aciRejectionDb(k, MARGIN);

// ---------- geometry: walls, path loss, client points ----------
// Walls = room-box edges the plan-view segment crosses on that floor (shared walls once; same room 0). Between floors each half of the path
// uses its own floor's rooms. Without room boxes: one wall per 8 m.
function wallsOn(p, q, floor, campus, rooms, t0 = 0, t1 = 1) {
  if (p[0] > q[0] || (p[0] === q[0] && p[1] > q[1])) return wallsOn(q, p, floor, campus, rooms, 1 - t1, 1 - t0); // one direction, so a path counts the same walls both ways
  const dx = q[0] - p[0], dz = q[1] - p[1], len = Math.hypot(dx, dz), hits = new Set();
  for (const r of rooms) {
    if (r.campus !== campus || r.floor !== floor) continue;
    const [x0, , z0, w, , d] = r.box; let lo = 0, hi = 1;
    for (const [s, dd, a, b] of [[p[0], dx, x0, x0 + w], [p[1], dz, z0, z0 + d]]) {
      if (Math.abs(dd) < 1e-12) { if (s < a || s >= b) { lo = 1; hi = 0; } continue; }
      const u = (a - s) / dd, v = (b - s) / dd; lo = Math.max(lo, Math.min(u, v)); hi = Math.min(hi, Math.max(u, v));
    }
    if (lo >= hi) continue;
    for (const t of [lo, hi]) if (t > t0 + 1e-9 && t < t1 - 1e-9) hits.add(Math.round(t * len * 100) / 100);
  }
  return hits.size;
}
// Cross-floor paths. 'plan' (the default until 2026-12-10, kept for old reports and the plan reference grid): the plan path is split at its midpoint, each half counts its own end floor's walls, and
// a flat loss is charged per floor. '3d' (Openplan RF 3D, the default since 2026-12-10): the straight 3D ray from one end to the other is split where it passes each
// slab, so every floor it runs through, including floors in between, counts the walls it actually crosses there. The slab between
// floor k and the floor above sits at the upper floor's elevation: model.levels [{ campus?, floor, elevation_m }] when given, else the
// lowest room box on that floor. With no elevation known the split falls back to equal shares. The per-floor loss is unchanged.
// This is the Rust kernel's mw-direct/1 crossing rule (engine/rf-kernel) with plan-view openings; fixtures/openplan-reference-3d.json pins it.
export const PATH_MODES = ['plan', '3d'];
const LEVELIDX = new WeakMap();
function levelsOf(rooms) { // cached per rooms array; rebuilt when rooms are added or removed
  const hit = LEVELIDX.get(rooms); if (hit && hit.n === rooms.length) return hit.L; const L = new Map();
  for (const r of rooms) if (r.box) { const k = fkey(r.campus, r.floor); L.set(k, Math.min(L.get(k) ?? Infinity, r.box[1])); }
  for (const l of rooms._levels || []) L.set(fkey(l.campus, l.floor), l.elevation_m);
  LEVELIDX.set(rooms, { n: rooms.length, L }); return L;
}
// [[floor, t0, t1], ...] along a (t = 0) to b (t = 1).
export function floorSpans(a, b, rooms = [], paths = 'plan') {
  const fa = a.floor ?? 1, fb = b.floor ?? 1; if (fa === fb) return [[fa, 0, 1]];
  if (paths !== '3d') return [[fa, 0, 0.5], [fb, 0.5, 1]];
  const dir = Math.sign(fb - fa), n = Math.abs(fb - fa), L = levelsOf(rooms), ya = a.pos[1], yb = b.pos[1], out = [];
  let t0 = 0;
  for (let i = 0, f = fa; i < n; i++, f += dir) {
    const up = Math.max(f, f + dir), y = L.get(fkey(a.campus, up)) ?? L.get(fkey(undefined, up)); // slab between f and the next floor: the upper floor's elevation (a level with no campus applies to every campus)
    let t = y != null && Number.isFinite(y) && Math.abs(yb - ya) > 1e-9 ? (y - ya) / (yb - ya) : (i + 1) / (n + 1);
    t = Math.min(1, Math.max(t0, t)); out.push([f, t0, t]); t0 = t;
  }
  out.push([fb, t0, 1]); return out;
}
export function wallCount(a, b, rooms = [], paths = 'plan') { // a, b: { pos: [x, y, z], floor, campus }
  const p = [a.pos[0], a.pos[2]], q = [b.pos[0], b.pos[2]];
  if (!rooms.length) return Math.floor(Math.hypot(q[0] - p[0], q[1] - p[1]) / 8);
  if (a.floor === b.floor) return wallsOn(p, q, a.floor, a.campus, rooms);
  return floorSpans(a, b, rooms, paths).reduce((n, [f, t0, t1]) => n + wallsOn(p, q, f, a.campus, rooms, t0, t1), 0);
}
const dist3 = (a, b) => Math.max(1, Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1], a.pos[2] - b.pos[2]));
// Wall segments (imported plans, CAD): model.walls = [{ floor, campus?, a: [x, z], b: [x, z], material?, db5?, lossDb?: { '2.4', '5', '6' }, boundary? }]
// in the model's plan coordinates. When a model has segments, they replace the room-box wall count. attachWalls(model) indexes them on a
// 5 m grid per floor and hangs the index on model.rooms (non-enumerable), so every geo(..., rooms) call sees it without new arguments.
const WALLIDX = new WeakMap(), CELL = 5;
const fkey = (campus, floor) => `${campus ?? ''}|${floor ?? 1}`;
// Foliage: model.foliage = [{ campus?, floor?, polygon: [[x, z], ...], name?, amDb?, heightM? }] tree canopy areas in plan coordinates.
// A path that involves an outdoor end adds ITU-R P.833 vegetation loss for the length it runs through each canopy polygon
// (Am per polygon, else the band default in outdoor.mjs, which is an assumption). Canopy is taken to span the path's height.
const FOLIDX = new WeakMap();
function attachFoliage(model) {
  const fs = model.foliage; if (!fs?.length) { if (model.rooms._foliage) delete model.rooms._foliage; return; }
  if (model.rooms._foliage?.src !== fs) Object.defineProperty(model.rooms, '_foliage', { value: { src: fs, polys: fs.map((f) => ({ ...f, bbox: [Math.min(...f.polygon.map((q) => q[0])), Math.min(...f.polygon.map((q) => q[1])), Math.max(...f.polygon.map((q) => q[0])), Math.max(...f.polygon.map((q) => q[1]))] })) }, configurable: true, writable: true, enumerable: false });
}
const inPoly = ([x, y], p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, yi] = p[i], [xj, yj] = p[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
export function pointInRoom(r, x, z) {
  const [x0, , z0, w, , d] = r.box;
  return x >= x0 && x < x0 + w && z >= z0 && z < z0 + d && (!r.polygon || inPoly([x, z], r.polygon));
}
// A client h metres above what people stand on at a plan point of a room: its row in a stand, else the floor. `crowd` is the share of seats taken round it.
export function clientPoint(model, r, x, z, h = CLIENT_H) { const crowd = crowdShare(model, r); return { pos: [x, groundY(r, x, z) + h, z], floor: r.floor, campus: r.campus, room: r.name, ...(crowd ? { crowd } : {}) }; }
function insideLength(p, q, poly) { // length of segment p-q inside polygon (2D)
  const ts = [0, 1], dx = q[0] - p[0], dy = q[1] - p[1];
  for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length], ex = b[0] - a[0], ey = b[1] - a[1], den = dx * ey - dy * ex; if (Math.abs(den) < 1e-12) continue;
    const t = ((a[0] - p[0]) * ey - (a[1] - p[1]) * ex) / den, u = ((a[0] - p[0]) * dy - (a[1] - p[1]) * dx) / den; if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t); }
  ts.sort((x, y) => x - y); let L = 0; const len = Math.hypot(dx, dy);
  for (let i = 1; i < ts.length; i++) { const m = (ts[i - 1] + ts[i]) / 2; if (inPoly([p[0] + m * dx, p[1] + m * dy], poly)) L += (ts[i] - ts[i - 1]) * len; } return L;
}
function foliageCrossed(F, a, b) {
  const p = [a.pos[0], a.pos[2]], q = [b.pos[0], b.pos[2]], h = Math.hypot(q[0] - p[0], q[1] - p[1]), k = h > 0 ? dist3(a, b) / h : 1, out = [];
  for (const f of F.polys) { if ((f.campus ?? a.campus) !== a.campus) continue; if (Math.max(p[0], q[0]) < f.bbox[0] || Math.min(p[0], q[0]) > f.bbox[2] || Math.max(p[1], q[1]) < f.bbox[1] || Math.min(p[1], q[1]) > f.bbox[3]) continue;
    const m = insideLength(p, q, f.polygon) * k; if (m > 0) out.push({ m, amDb: f.amDb ?? null, name: f.name ?? '' }); }
  return out;
}
function attachLevels(model) { // model.levels for wall-segment models with no room boxes (see floorSpans)
  const lv = model.levels; if (!lv?.length) { if (model.rooms._levels) { delete model.rooms._levels; LEVELIDX.delete(model.rooms); } return; }
  if (model.rooms._levels !== lv) { Object.defineProperty(model.rooms, '_levels', { value: lv, configurable: true, writable: true, enumerable: false }); LEVELIDX.delete(model.rooms); }
}
export function attachWalls(model) {
  if (!model) return; if (!model.rooms) model.rooms = []; attachFoliage(model); attachLevels(model); const ws = model.walls; if (!ws?.length) { if (model.rooms._walls) delete model.rooms._walls; return; }
  let idx = WALLIDX.get(ws);
  if (!idx) { idx = new Map(); ws.forEach((w) => { const k = fkey(w.campus, w.floor); let g = idx.get(k); if (!g) { idx.set(k, (g = new Map())); g.all = []; } g.all.push(w);
      const [x0, x1] = [Math.min(w.a[0], w.b[0]), Math.max(w.a[0], w.b[0])], [z0, z1] = [Math.min(w.a[1], w.b[1]), Math.max(w.a[1], w.b[1])];
      for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) { const c = `${cx},${cz}`; (g.get(c) || g.set(c, []).get(c)).push(w); } });
    for (const g of idx.values()) { g.xy = Float64Array.from(g.all.flatMap((w) => [w.a[0], w.a[1], w.b[0], w.b[1]])); g.ids = new Map(g.all.map((w, i) => [w, i])); }
    WALLIDX.set(ws, idx); }
  if (model.rooms._walls?.idx !== idx) Object.defineProperty(model.rooms, '_walls', { value: { idx, ws, free: ws.some((w) => !w.boundary) }, configurable: true, writable: true, enumerable: false });
}
// Does p-q cross the wall c[i..i+3] = ax, az, bx, bz? Strictly: touching an end does not count. Coordinates sit in one flat array because the heatmap asks this millions of times.
function crosses(c, i, px, pz, qx, qz) {
  const ax = c[i], az = c[i + 1], bx = c[i + 2], bz = c[i + 3], dx = qx - px, dz = qz - pz;
  const d1 = dx * (az - pz) - dz * (ax - px), d2 = dx * (bz - pz) - dz * (bx - px); if (!((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0))) return false;
  const ex = bx - ax, ez = bz - az, d3 = ex * (pz - az) - ez * (px - ax), d4 = ex * (qz - az) - ez * (qx - ax); return (d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0);
}
// Adds the walls of one floor that p-q crosses to `out`. A wall belongs to one floor and the parts of a path are on different floors, so none is added twice.
function segsOn(W, p, q, campus, floor, out) {
  const g = W.idx.get(fkey(campus, floor)); if (!g) return;
  const px = p[0], pz = p[1], qx = q[0], qz = q[1], all = g.all, xy = g.xy;
  const cx0 = Math.floor(Math.min(px, qx) / CELL), cx1 = Math.floor(Math.max(px, qx) / CELL), cz0 = Math.floor(Math.min(pz, qz) / CELL), cz1 = Math.floor(Math.max(pz, qz) / CELL);
  if (all.length <= (cx1 - cx0 + 1) * (cz1 - cz0 + 1) * 4) { for (let i = 0; i < all.length; i++) if (crosses(xy, i * 4, px, pz, qx, qz)) out.push(all[i]); return; } // fewer walls than cells to look up: test them all
  const seen = new Set(); for (let cx = cx0; cx <= cx1; cx++) for (let cz = cz0; cz <= cz1; cz++) for (const w of g.get(`${cx},${cz}`) || []) if (!seen.has(w)) { seen.add(w); if (crosses(xy, g.ids.get(w) * 4, px, pz, qx, qz)) out.push(w); }
}
function segmentsCrossed(W, a, b, rooms = [], paths = 'plan') {
  const p = [a.pos[0], a.pos[2]], q = [b.pos[0], b.pos[2]], out = [], at = (t) => [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])];
  if ((a.floor ?? 1) === (b.floor ?? 1)) segsOn(W, p, q, a.campus, a.floor, out);
  else if (paths !== '3d') { const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; segsOn(W, p, m, a.campus, a.floor, out); segsOn(W, m, q, b.campus ?? a.campus, b.floor, out); }
  else for (const [f, t0, t1] of floorSpans(a, b, rooms, paths)) if (t1 > t0) segsOn(W, at(t0), at(t1), f === (b.floor ?? 1) ? b.campus ?? a.campus : a.campus, f, out);
  return out;
}
// geo(rx, tx, rooms): tx is the transmitter. An antenna with a pattern (see engine/src/antenna.mjs) at either end adds its pattern toward the
// other as `pat` (dB, <= 0) and, where it states its own gain, the difference from the band's omni peak, so every consumer of plOf gets it.
// Outdoor: rooms whose archetype is an outdoor area (or devices flagged outdoor) are outdoor points. Indoor-indoor paths keep the indoor model.
// Outdoor-outdoor paths use ITU-R P.1411 site-general. When a building stands in the 3D line, the loss is the easiest way over or round it (P.526
// knife edge) or P.1411's own street figure (see blockedLossDb). Outdoor-indoor paths are P.1411 over the whole distance, past any building on the
// way to the outside wall, plus the entry loss, which is the extra loss of being inside (3GPP TR 38.901
// eq. 7.4-2 also uses outdoor plus indoor distance): ITU-R P.2109 (median by default), or the walls and slabs really crossed inside when they add up to more.
export const OUTDOOR_ARCHETYPES = new Set(['outdoor', 'courtyard', 'quad', 'field', 'parking', 'plaza', 'playground', 'sports', 'stadium']);
const OUTIDX = new WeakMap(), TOUCH = 0.05; // metres: boxes closer than this are one building
// An outdoor area marked as having no devices (a pitch, a car park without Wi-Fi): painted, but left out of coverage figures and checks.
export const idleArea = (r) => r.clients === 0 && OUTDOOR_ARCHETYPES.has(String(r.archetype || '').toLowerCase());
export const outdoorAp = (a) => a.outdoor ?? OUTDOOR_ARCHETYPES.has(String(a.archetype || '').toLowerCase());
function outdoorIndex(rooms) {
  let x = OUTIDX.get(rooms); if (x && x.n === rooms.length) return x; const out = new Map(), blocks = new Map(), all = new Map();
  for (const r of rooms) { const o = OUTDOOR_ARCHETYPES.has(String(r.archetype || '').toLowerCase()); out.set(`${fkey(r.campus, r.floor)}|${r.name}`, o); if (!o && r.box) { const c = r.campus ?? ''; (all.get(c) || all.set(c, []).get(c)).push(r.box); } }
  // the buildings of a campus are worked out when a path first needs them: many sites have no outdoor point at all
  x = { n: rooms.length, out, any: [...out.values()].some(Boolean), blocks: (c) => { if (!blocks.has(c)) blocks.set(c, all.has(c) ? buildingsOf(all.get(c)) : undefined); return blocks.get(c); } }; OUTIDX.set(rooms, x); return x;
}
// Indoor room boxes as solid columns (the same room stacked over several floors is one), each tagged with the building it touches.
function buildingsOf(boxes) {
  const by = new Map(), cols = [];
  for (const [x, y, z, w, h, d] of [...boxes].sort((p, q) => p[1] - q[1])) { const k = `${x},${z},${w},${d}`, c = by.get(k); if (c && y <= c.y1 + TOUCH) c.y1 = Math.max(c.y1, y + h); else { const n = { x0: x, x1: x + w, z0: z, z1: z + d, y0: y, y1: y + h, b: cols.length }; by.set(k, n); cols.push(n); } }
  const root = (i) => { while (cols[i].b !== i) i = cols[i].b; return i; };
  for (let i = 0; i < cols.length; i++) for (let j = 0; j < i; j++) { const p = cols[i], q = cols[j]; if (p.x0 <= q.x1 + TOUCH && q.x0 <= p.x1 + TOUCH && p.z0 <= q.z1 + TOUCH && q.z0 <= p.z1 + TOUCH && p.y0 <= q.y1 + TOUCH && q.y0 <= p.y1 + TOUCH) { const a = root(i), b = root(j); if (a !== b) cols[a].b = b; } }
  const corners = new Map(); cols.forEach((c, i) => { c.id = root(i); }); // the outline of each building: its distinct plan corners with the greatest height there
  for (const c of cols) { let m = corners.get(c.id); if (!m) corners.set(c.id, (m = new Map())); for (const [x, z] of [[c.x0, c.z0], [c.x1, c.z0], [c.x0, c.z1], [c.x1, c.z1]]) { const k = `${x},${z}`; m.set(k, [x, z, Math.max(m.get(k)?.[2] ?? -Infinity, c.y1)]); } }
  return { n: cols.length, box: Float64Array.from(cols.flatMap((c) => [c.x0, c.x1, c.y0, c.y1, c.z0, c.z1])), id: cols.map((c) => c.id), corners: new Map([...corners].map(([k, m]) => [k, [...m.values()]])) };
}
const isOutdoor = (pt, X) => pt.outdoor ?? X.out.get(`${fkey(pt.campus, pt.floor)}|${pt.room}`) ?? false;
// Is any part of the 3D segment p-q inside column i? The part is left in T0..T1, not returned as an array, because the heatmap asks this millions
// of times. With flat = true, height is ignored.
let T0 = 0, T1 = 1;
function inside(B, i, p, q, flat) {
  const b = B.box, o = i * 6; T0 = 0; T1 = 1;
  for (let k = 0; k < 3; k++) { if (flat && k === 1) continue; const s = p[k], d = q[k] - s, lo = b[o + 2 * k], hi = b[o + 2 * k + 1];
    if (d < 1e-9 && d > -1e-9) { if (s <= lo || s >= hi) return false; continue; }
    let u = (lo - s) / d, v = (hi - s) / d; if (u > v) { const w = u; u = v; v = w; } if (u > T0) T0 = u; if (v < T1) T1 = v; if (T1 <= T0) return false; }
  return true;
}
// Two edges seen from both ends stand for all the edges between them (Bullington, P.526 §4.5.1). a and b are the steepest slopes to any edge, seen
// from each end of a path of D metres; the lines meet at one edge that stands for them all. Returns its nu at 1 GHz.
const bullington = (a, b, D) => { const t = Math.min(D - 0.1, Math.max(0.1, (b * D) / (a + b))); return nuAt1GHz(a * t, t, D - t); };
const NEAR = 0.3; // metres of building allowed at either end: an antenna fixed to a wall is on it, not behind it
// What stands between two outdoor points: null when the 3D line is clear, else the nu (at 1 GHz) of the easiest way over or round.
function obstruction(p, q, B) {
  const D = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]), H = Math.hypot(q[0] - p[0], q[2] - p[2]); if (!B || D < 2 * NEAR) return null;
  const on = () => T1 * D > NEAR && (1 - T0) * D > NEAR && T1 - T0 > 1e-6; let hit = null;
  for (let i = 0; i < B.n; i++) if (inside(B, i, p, q, false) && on()) (hit ??= new Set()).add(B.id[i]);
  if (!hit) return null; if (H < 1e-6) return Infinity;
  const cos = H / D, end = (t) => Math.min(D - 0.1, Math.max(0.1, t * D)); let a = 0, b = 0;
  for (let i = 0; i < B.n; i++) if (inside(B, i, p, q, true) && on()) { const top = B.box[6 * i + 3] - p[1], dy = q[1] - p[1], t0 = T0, t1 = T1, h0 = (top - t0 * dy) * cos, h1 = (top - t1 * dy) * cos;
    a = Math.max(a, h0 / end(t0), h1 / end(t1)); b = Math.max(b, h0 / (D - end(t0)), h1 / (D - end(t1))); }
  let best = bullington(a, b, D);
  const ux = (q[0] - p[0]) / H, uz = (q[2] - p[2]) / H, low = Math.min(p[1], q[1]);
  for (let side = -1; side < 2; side += 2) { let open = true; a = b = 0; // round each end, unless the building runs on past the path that way
    for (const id of hit) { for (const [x, z, top] of B.corners.get(id)) { if (top <= low) continue; const dx = x - p[0], dz = z - p[2], off = side * (dz * ux - dx * uz); if (off <= 0) continue; const t = (dx * ux + dz * uz) / H; if (t <= 0 || t >= 1) { open = false; break; } a = Math.max(a, off / end(t)); b = Math.max(b, off / (D - end(t))); } if (!open) break; }
    if (open && a > 0) best = Math.min(best, bullington(a, b, D)); }
  return best;
}
const SPAN = []; // scratch
// Where the line from outside (o) enters the building the indoor point (i) is in: the share of the way there. 1 when the point is in no known room.
function entryAt(o, i, B) {
  if (!B) return 1; const D = Math.hypot(i[0] - o[0], i[1] - o[1], i[2] - o[2]) || 1, gap = (2 * TOUCH) / D; let n = 0, t = 1;
  for (let k = 0; k < B.n; k++) if (inside(B, k, o, i, false)) { SPAN[2 * n] = T0; SPAN[2 * n + 1] = T1; n++; }
  for (let more = true; more;) { more = false; for (let k = 0; k < n; k++) if (SPAN[2 * k] < t && SPAN[2 * k + 1] >= t - gap) { t = SPAN[2 * k]; more = true; } } return t; // room by room back to the outside wall
}
const floorAt = (rooms, campus, y, top) => { const L = levelsOf(rooms); let f = 1; for (let k = 1; k <= top; k++) { const e = L.get(fkey(campus, k)) ?? L.get(fkey(undefined, k)); if (e != null && e <= y + 1e-6) f = k; } return f; };
// A device may carry its model's own peak gain per band (gains: { '2.4', '5', '6' } in dBi, from a sourced record). A pattern brings its own gain and wins.
export const peakGain = (d) => (d.antenna?.byBand ? { ...d.gains, ...Object.fromEntries(Object.entries(d.antenna.byBand).map(([b, a]) => [b, a.gainDbi])) } : hasPattern(d.antenna) ? d.antenna.gainDbi : d.gains); // one figure, a figure per band, or undefined: the reference gain
export const gainStepDb = (peak, band) => { const g = typeof peak === 'object' ? peak?.[band] : peak; return g == null ? 0 : g - (GAIN[band] ?? 0); }; // dB above the reference gain that every EIRP here starts from
const towards = (d, to, band) => { const a = antennaFor(d.antenna, band); return hasPattern(a) ? relativeGainDb(a, d.pos, to.pos) : 0; };
export const patternDb = (g, band) => (typeof g.pat === 'object' ? g.pat?.[band] : g.pat) ?? 0; // one figure for every band, or one per band when an antenna has a file per band
const patOf = (rx, tx) => { const t = hasPattern(tx.antenna), r = hasPattern(rx.antenna); return t || r || tx.gains || rx.gains ? { pat: tx.antenna?.byBand || rx.antenna?.byBand ? Object.fromEntries(Object.keys(GAIN).map((b) => [b, towards(tx, rx, b) + towards(rx, tx, b)])) : (t ? relativeGainDb(tx.antenna, tx.pos, rx.pos) : 0) + (r ? relativeGainDb(rx.antenna, rx.pos, tx.pos) : 0), peak: peakGain(tx), rxPeak: peakGain(rx) } : null; };
const geo = (a, b, rooms, paths = 'plan') => { if (apart(a, b)) return { d: dist3(a, b), walls: 0, floors: 0, apart: true }; const p = patOf(a, b), X = rooms?.length ? outdoorIndex(rooms) : null, oa = X?.any || a.outdoor || b.outdoor ? isOutdoor(a, X || { out: new Map() }) : false, ob = X?.any || a.outdoor || b.outdoor ? isOutdoor(b, X || { out: new Map() }) : false;
  if (oa || ob) { const both = oa && ob, o = oa ? a : b, i = oa ? b : a, B = X?.blocks(o.campus ?? i.campus ?? ''), out = { d: dist3(a, b), walls: 0, floors: 0, mode: both ? 'o2o' : 'o2i', los: true };
    if (both) { const nu = obstruction(o.pos, i.pos, B); if (nu != null) { out.los = false; out.nu1 = nu; }
      if (rooms?._walls?.free) out.segs = segmentsCrossed(rooms._walls, a, b).filter((w) => !w.boundary); } // a room-edge wall already counts as part of the building in the way
    else { const t = B && i.room != null ? entryAt(o.pos, i.pos, B) : 1, at = (k) => o.pos.map((v, n) => v + k * (i.pos[n] - v)), wall = at(t), nu = t < 1 ? obstruction(o.pos, wall, B) : null; if (nu != null) { out.los = false; out.nu1 = nu; }
      const h = Math.hypot(i.pos[0] - o.pos[0], i.pos[2] - o.pos[2]); out.thetaDeg = (Math.atan2(Math.abs(i.pos[1] - o.pos[1]), h) * 180) / Math.PI;
      if (t < 1) { const e = { pos: at(Math.max(0, t - TOUCH / out.d)), campus: i.campus, floor: floorAt(rooms, i.campus, wall[1], i.floor ?? 1) }; // just outside the wall, so that wall counts too
        out.entry = rooms._walls ? { walls: 0, segs: segmentsCrossed(rooms._walls, e, i, rooms, '3d') } : { walls: wallCount(e, i, rooms, '3d') }; out.entry.floors = Math.abs((i.floor ?? 1) - e.floor); } }
    const crowd = (a.crowd ?? 0) + (b.crowd ?? 0); if (crowd) out.crowd = crowd;
    if (rooms?._foliage) { const fo = foliageCrossed(rooms._foliage, a, b); if (fo.length) out.foliage = fo; } if (p) Object.assign(out, p); return out; }
  const base = rooms?._walls
  ? { d: dist3(a, b), walls: 0, segs: segmentsCrossed(rooms._walls, a, b, rooms, paths), floors: Math.abs((a.floor ?? 1) - (b.floor ?? 1)) }
  : { d: dist3(a, b), walls: a.room != null && a.room === b.room && a.campus === b.campus && a.floor === b.floor ? 0 : wallCount(a, b, rooms, paths), floors: Math.abs((a.floor ?? 1) - (b.floor ?? 1)) };
  if (p) Object.assign(base, p); return base; };
// Wall loss per band. s.wallDb is the 5 GHz figure; other bands scale by the material's absorption, which ITU-R P.2040-4 gives as
// A = 1636 sigma / sqrt(eps') dB/m (eq. 27a) with sigma = c f^d (Table 3), so at fixed thickness A(f2)/A(f1) = (f2/f1)^d.
// Plasterboard (d 0.9395): 2.4 GHz is ~0.46x the 5 GHz loss, 6 GHz ~1.16x. Reflection loss is not scaled (frequency-flat to first order).
// Cross-check: iBwave 2018 measured drywall 5.4 dB at 2.4 vs 10.1 dB at 5 GHz (0.53x). Floors keep one figure for every band.
const BAND_GHZ = { '2.4': 2.44, '5': 5.5, '6': 6.5 };
const BANDSCALE = Object.fromEntries(Object.keys(BAND_GHZ).map((b) => [b, Object.fromEntries(Object.keys(P2040).map((k) => [k, (BAND_GHZ[b] / BAND_GHZ['5']) ** P2040[k].d]))]));
export const wallBandScale = (band, material = 'plasterboard') => BANDSCALE[band][EMPIRICAL_ANALOG[material] ?? material] ?? BANDSCALE[band].plasterboard;
// A wall's own figure for the band wins; a band it has no figure for is scaled from its own 5 GHz one (imported walls have only that when it was measured).
export const segmentLossDb = (w, band, s) => w.lossDb?.[band] ?? (w.lossDb?.['5'] ?? w.db5 ?? s.wallDb) * wallBandScale(band, w.material ?? s.wallMaterial);
function segsLossDb(segs, band, s) { // most walls follow the wall-loss setting, so their loss is worked out once
  if (!segs?.length) return 0; const std = s.wallDb * wallBandScale(band, s.wallMaterial); let t = 0;
  for (let i = 0; i < segs.length; i++) { const w = segs[i]; t += w.db5 == null && w.lossDb == null && w.material == null ? std : segmentLossDb(w, band, s); } return t;
}
// Wall loss on a path, before any calibration scale (s.wallScale). Calibration also reads this, so the fit and the heatmap share one geometry.
export const wallLossDb = (g, band, s) => s.wallDb * wallBandScale(band, s.wallMaterial) * g.walls + segsLossDb(g.segs, band, s);
// Calibration settings (optional, absent = today's model): pathN[band] indoor path-loss exponent (default 3), levelOff[band] dB added to the predicted level, wallScale multiplier on all wall loss.
const entryLossDb = (g, band, s) => Math.max(p2109(BAND_GHZ[band], { type: s.buildingType, p: s.belP, thetaDeg: g.thetaDeg ?? 0 }), g.entry ? (s.wallScale ?? 1) * wallLossDb(g.entry, band, s) + s.floorDb * g.entry.floors : 0);
const outdoorLossDb = (g, band, s) => (g.los ? p1411(g.d, BAND_GHZ[band]).lossDb : blockedLossDb(g.d, BAND_GHZ[band], g.nu1, { env: s.outdoorEnv })) + (g.mode === 'o2i' ? entryLossDb(g, band, s) : 0) + (g.foliage ? g.foliage.reduce((t, f) => t + foliageDb(f.m, BAND_GHZ[band], f.amDb ?? FOLIAGE_AM_DB[band]), 0) : 0);
const indoorLossDb = (g, band, s) => FSPL1[band] + 10 * (s.pathN?.[band] ?? 3) * Math.log10(g.d) - (s.levelOff?.[band] ?? 0);
const plOf = (g, band, s) => { if (g.apart) return Infinity; const L = (g.mode ? outdoorLossDb(g, band, s) : indoorLossDb(g, band, s)) + (s.wallScale ?? 1) * wallLossDb(g, band, s) + s.floorDb * g.floors - patternDb(g, band) + CROWD_DB * (g.crowd ?? 0);
  return L - gainStepDb(g.peak, band) - gainStepDb(g.rxPeak, band); };
// Thin exports for the heatmap grid (src/heatmap.js): the same geometry, loss, gain, Tx and channel relation as this engine. No behaviour change.
export const pathGeometry = (pt, ap, rooms = [], paths = 'plan') => geo(pt, ap, rooms, paths);
export const pathLossDb = (g, band, s) => plOf(g, band, s);

// Each AP serves the part of its room nearer to it than to the room's other APs (1 m grid, 0.5 m in from the walls, client at 1 m).
// typical = the median-distance point of that area, edge = the farthest. Without a room box: 3 m and 6 m from the AP.
// In a stand the nearest antenna overhead may be aimed at other seats, so a seat belongs to the one it is best lit by: distance and pattern together.
const aimedLoss = (b, c) => { const t = antennaFor(b.antenna, '5'); return 20 * Math.log10(dist3(b, { pos: c })) - (hasPattern(t) ? relativeGainDb(t, b.pos, c) + (t.gainDbi ?? 0) : 0); };
function clientPoints(aps, rooms, model) {
  const out = new Map();
  for (const a of aps) {
    const r = rooms.find((x) => x.name === a.room && x.campus === a.campus && x.floor === a.floor && (x.building == null || x.building === a.building));
    const pt = (x, z, y) => ({ pos: [x, y, z], floor: a.floor, campus: a.campus, room: a.room });
    if (!r) { const y = a.pos[1] - 2.7; out.set(a.id, { typ: pt(a.pos[0] + 3, a.pos[2], y), edge: pt(a.pos[0] + 6, a.pos[2], y) }); continue; }
    const [x0, , z0, w, , d] = r.box, mates = aps.filter((b) => b.room === a.room && b.campus === a.campus && b.building === a.building && b.floor === a.floor), mine = [];
    for (let x = x0 + 0.5; x < x0 + w; x += 1) for (let z = z0 + 0.5; z < z0 + d; z += 1) {
      if (!pointInRoom(r, x, z)) continue;
      const c = r.seating ? [x, groundY(r, x, z) + CLIENT_H, z] : null, h = c ? (b) => aimedLoss(b, c) : (b) => Math.hypot(b.pos[0] - x, b.pos[2] - z), own = h(a);
      if (mates.every((b) => b === a || h(b) > own - 1e-9)) mine.push([own, x, z]);
    }
    if (!mine.length) mine.push([0, a.pos[0], a.pos[2]]);
    mine.sort((u, v) => u[0] - v[0]); const t = mine[Math.floor(mine.length / 2)], e = mine[mine.length - 1];
    out.set(a.id, { typ: clientPoint(model, r, t[1], t[2]), edge: clientPoint(model, r, e[1], e[2]) });
  }
  return out;
}
const PROFILE_LARGE = ['gym', 'auditorium', 'cafeteria', 'library'];
function txOf(a, model, band) { // conducted dBm from the AP's radio profile (model.radio is the design; ztp holds a generated copy); falls back to the design value
  const prof = a.ztp?.radio_profile ?? (PROFILE_LARGE.includes(a.archetype) ? 'large_room' : 'classroom');
  return model?.radio?.[prof]?.[band]?.tx ?? a.ztp?.radio?.[band]?.tx ?? AP_TX;
}

// Separate campuses are separate sites: nothing is heard from one to another, whatever their plan coordinates say.
export const apart = (a, b) => a.campus != null && b.campus != null && a.campus !== b.campus;
// Mean AP-to-AP level matrix: lvl[i][j] = level of AP j heard at AP i (dBm). Used by the planner, the engine and the reuse rule.
export function apLevels(aps, s = DEFAULT_RF, model = {}, band = '5') {
  attachWalls(model);
  const rooms = model.rooms || [], eirp = aps.map((a) => txOf(a, model, band) + (s.power || 0) + GAIN[band]);
  // No RF coupling between campuses (the contention graph already skips them; wall counting is per campus, so a
  // cross-campus path loss would also differ by direction).
  return aps.map((a, i) => aps.map((b, j) => (i === j || apart(a, b) ? -Infinity : eirp[j] - plOf(geo(a, b, rooms, s.paths), band, s) + (s.linkOffset?.[`${a.id}|${b.id}`] ?? s.linkOffset?.[`${b.id}|${a.id}`] ?? 0))));
}

// What the crowd under each stand antenna hears of every other access point: out[i][j] = level of AP j at the typical client of AP i, dBm. Antennas aimed down at
// neighbouring seats are nearly deaf to each other, so apLevels alone calls them strangers while one phone hears both. Rows of all other APs are -Infinity.
export function crowdLevels(aps, s = DEFAULT_RF, model = {}, band = '5') {
  if (!aps.some((a) => a.mount === 'stand')) return null;
  const rooms = model.rooms || [], cp = clientPoints(aps, rooms, model);
  return aps.map((a, i) => aps.map((b, j) => (i === j || a.mount !== 'stand' || apart(a, b) ? -Infinity : txOf(b, model, band) + (s.power || 0) + GAIN[band] - plOf(geo(cp.get(a.id).typ, b, rooms, s.paths), band, s))));
}

// model.dfs: the design itself is planned on DFS channels as well (25 of 20 MHz in the US instead of 9), whatever the what-if settings say.
export const usesDfs = (s, model) => !!(s?.dfs || model?.dfs);
// 5 GHz plan: the design's reuse groups go to channels by the weighted planner (co-channel coupling first, adjacent channels avoided).
export function assignChannels(aps, s = DEFAULT_RF, model = {}, lvl = apLevels(aps, s, model)) {
  const groups = [...new Set(aps.map((a) => a.group ?? 'A'))].sort(), gi = new Map(groups.map((g, i) => [g, i])), W = groups.map(() => groups.map(() => 0)), crowd = crowdLevels(aps, s, model, '5'); // over seating the groups are weighed as channelplan.mjs weighed them
  aps.forEach((a, i) => aps.forEach((b, j) => { if (i !== j) W[gi.get(a.group ?? 'A')][gi.get(b.group ?? 'A')] += mw(lvl[i][j]) + (crowd ? mw(crowd[i][j]) : 0); }));
  const dfs = usesDfs(s, model), pool = dfs ? [...POOLS[s.width].std, ...POOLS[s.width].dfs] : POOLS[s.width].std;
  const { region } = regionOf(model, s.region), out = new Set(aps.filter(outdoorAp).map((a) => a.group ?? 'A')), rule = (g, c) => channelRule(region, c, s.width, { outdoor: out.has(g) }); // one outdoor AP makes its whole group outdoor
  const plan = planChannels(groups, (i, j) => (i === j ? 0 : W[i][j] + W[j][i]), pool, { band: '5', width: s.width, rejectDb, conflictMw: 2 * mw(CCA), settle: crowd ? 500 : 0,
    allowed: (g, c) => rule(g, c).allowed, ...(dfs ? { riskDb: (g, c) => riskDb(rule(g, c), { outdoor: out.has(g) }) } : {}) });
  return new Map(aps.map((a) => [a.id, plan.channels.get(a.group ?? 'A')]));
}
// A radar-free channel for every AP whose channel has radar rules, worked out as if all of them had to leave at once, the worst case: each takes the one
// with the least coupling to the APs already settled. ch: AP id -> channel. Returns AP id -> channel, or null when the region leaves it none.
export function safeChannels(aps, ch, s, lvl, region = 'US') {
  const now = new Map(ch), out = new Map(), rule = (a, c) => channelRule(region, c, s.width, { outdoor: outdoorAp(a) }), leaving = aps.filter((a) => ch.get(a.id) != null && rule(a, ch.get(a.id)).dfs), left = new Set(leaving.map((a) => a.id));
  for (const a of leaving) {
    const i = aps.indexOf(a); let best = null, cost = Infinity;
    for (const n of POOLS[s.width]?.std ?? []) { const r = rule(a, n); if (!r.allowed || r.dfs) continue;
      let k = 0; aps.forEach((b, j) => { const cb = now.get(b.id); if (j !== i && cb != null && !left.has(b.id)) k += mw(lvl[i][j]) * 10 ** (-rejectDb(relation('5', n, s.width, cb, s.width)) / 10); }); if (k < cost - 1e-15) { cost = k; best = n; } }
    now.set(a.id, best); left.delete(a.id); out.set(a.id, best);
  }
  return out;
}
// Radar: the APs that hear it move to their safe channel, which needs no listening first. Down only when there is none.
function radarMove(aps, ch, safe, hit = aps.map((_, i) => i).filter((i) => safe.has(aps[i].id))) {
  const moved = new Set(); for (const i of hit) { const id = aps[i].id; if (!safe.has(id)) continue; ch.set(id, safe.get(id)); moved.add(id); } return moved;
}
// Interference sources (model.interferers, see interferers.mjs) as each AP and its clients hear them, before the channel is known.
function sourceLevels(list, aps, cp, s, model, band) {
  return list.map((src) => { const at = (pt) => src.eirpDbm - plOf(geo(pt, src, model.rooms || [], s.paths), band, s), of = (pick) => aps.map((a) => (apart(a, src) ? -Infinity : at(pick(a)))); return { src, ap: of((a) => a), typ: of((a) => cp.get(a.id).typ), edge: of((a) => cp.get(a.id).edge) }; });
}
// For choosing a channel: mean power at the client (mW) from all sources there, shared airtime counted as if it were interference, since both are worth leaving.
const sourceMw = (S, i, band, c, width) => S.reduce((x, e) => { const h = onChannel(e.src, band, c, width); return h ? x + h.duty * mw(e.typ[i] + h.offsetDb) : x; }, 0);
// s.avoidSources: each AP that gains 3 dB or more by it moves to the channel with the least interference from sources and neighbours together,
// worst hit first. Neighbours count at the outside-activity setting, since their real airtime is not solved yet.
function sourceMove(aps, ch, s, lvl, S, pool, region) {
  const moved = new Set(), price = (i, c) => sourceMw(S, i, '5', c, s.width) + mw(-95) + aps.reduce((x, b, j) => (j === i || ch.get(b.id) == null ? x : x + s.duty * mw(lvl[i][j] - rejectDb(relation('5', c, s.width, ch.get(b.id), s.width)))), 0);
  const order = aps.map((_, i) => i).filter((i) => ch.get(aps[i].id) != null).sort((a, b) => sourceMw(S, b, '5', ch.get(aps[b].id), s.width) - sourceMw(S, a, '5', ch.get(aps[a].id), s.width));
  for (const i of order) { const now = ch.get(aps[i].id); if (!sourceMw(S, i, '5', now, s.width)) continue; let best = now, cost = price(i, now) / 2; for (const c of pool) { if (!channelRule(region, c, s.width, { outdoor: outdoorAp(aps[i]) }).allowed) continue; const k = price(i, c); if (k < cost) { cost = k; best = c; } } if (best !== now) { ch.set(aps[i].id, best); moved.add(aps[i].id); } }
  return moved;
}

// ---------- one band: interference, airtime and duty as a fixed point ----------
// need(i, linkAt) -> airtime the AP needs on air (offered / usable), given linkAt(sig, opts) at its current interference.
function solveBand({ aps, band, width, ch, lvlAp, sigTyp, iTyp, sigEdge, iEdge, ext, src = [], s, nf, need }) {
  const n = aps.length, sh = Math.max(0.1, s.shadowDb ?? 4), duty = new Array(n).fill(0);
  const rel = (i, j) => (ch[i] == null || ch[j] == null ? null : relation(band, ch[i], width, ch[j], width));
  const audible = aps.map((_, i) => aps.map((__, j) => (j !== i && rel(i, j) === 0 ? phi((lvlAp[i][j] - CCA) / sh) : 0)));
  const extOn = ch.map((c) => (c == null ? [] : ext.map((e) => ({ ...e, k: relation(band, c, width, e.ch, e.w) })))), extAir = extOn.map((l) => l.filter((e) => e.k === 0).reduce((x, e) => x + phi((e.dbm - CCA) / sh) * s.duty, 0));
  const extI = extOn.map((l) => l.reduce((x, e) => x + s.duty * mw(e.dbm - rejectDb(e.k)), 0));
  // Located sources: mean and full power at the typical and far client, and the airtime this AP gives up waiting for them.
  const srcOn = ch.map((c, i) => (c == null ? [] : src.map((e) => ({ e, h: onChannel(e.src, band, c, width) })).filter((x) => x.h).map(({ e, h }) => { const w = h.co ? deferChance(e.src, e.ap[i] + h.offsetDb, sh) : 0; return { id: e.src.id, h, typ: e.typ[i] + h.offsetDb, edge: e.edge[i] + h.offsetDb, wait: h.duty * w, clash: clash(e.src, w) }; })));
  srcOn.forEach((l, i) => { for (const x of l) { extI[i] += x.h.duty * x.clash * mw(x.typ); extAir[i] += x.wait; } });
  const interf = (i, d, I) => { let co = 0, adj = 0; for (let j = 0; j < n; j++) { const k = rel(i, j); if (k == null || j === i) continue; const p = d(j) * mw(I[i][j] - rejectDb(k)); if (k === 0) co += p; else adj += p; } return { co, adj }; };
  const link = (sig, I, o) => linkReport({ rssi: sig, widthMHz: o.w ?? width, nss: o.nss ?? s.nss, interferersDbm: I > 0 ? [dbm(I)] : [], margin: MARGIN, nf, std: o.std ?? 'ax' });
  let out = [];
  for (let it = 0; it < 100; it++) { // starts from no load and only rises: converges to the least fixed point
    out = aps.map((a, i) => {
      if (ch[i] == null) return null;
      const t = interf(i, (j) => duty[j], iTyp), I = t.co + t.adj + extI[i];
      return { I, aci: t.adj, rho: need(i, (dSig, o = {}) => link(sigTyp[i] + dSig, I, o)), share: 1 / (1 + audible[i].reduce((x, p, j) => x + p * duty[j], 0) + extAir[i]) };
    });
    let delta = 0; out.forEach((o, i) => { if (!o) return; const d = Math.min(1, o.rho); delta = Math.max(delta, Math.abs(d - duty[i])); duty[i] = d; });
    if (delta < 1e-6) break;
  }
  return out.map((o, i) => {
    if (!o) return null;
    const base = link(sigTyp[i], o.I, {}), w = interf(i, () => 1, iEdge), wI = w.co + w.adj + extOn[i].reduce((x, e) => x + mw(e.dbm - rejectDb(e.k)), 0) + srcOn[i].reduce((x, e) => x + e.clash * mw(e.edge), 0), worst = link(sigEdge[i], wI, {});
    const heard = srcOn[i].filter((e) => e.typ > base.noiseDbm - 10 || e.wait > 0.01).sort((a, b) => b.typ - a.typ).map((e) => ({ id: e.id, dbm: e.typ, airtime: e.wait }));
    return { ...o, ...(src.length ? { sources: heard } : {}), duty: duty[i], link: base, sir: o.I > 0 ? sigTyp[i] - dbm(o.I) : null, worst: { signal: sigEdge[i], sinr: worst.sinrDb, mcs: worst.mcs },
      contenders: audible[i].filter((p) => p >= 0.5).length, contention: audible[i].reduce((x, p) => x + p, 0),
      hidden: aps.filter((_, j) => rel(i, j) === 0 && audible[i][j] < 0.5 && iTyp[i][j] > base.noiseDbm - 10).length };
  });
}

function bandLevels(aps, cp, s, model, band) {
  const rooms = model.rooms || [], eirp = aps.map((a) => txOf(a, model, band) + (s.power || 0) + GAIN[band]);
  const at = (pt) => aps.map((b, j) => eirp[j] - plOf(geo(pt, b, rooms, s.paths), band, s));
  const typ = aps.map((a) => at(cp.get(a.id).typ)), edge = aps.map((a) => at(cp.get(a.id).edge));
  return { eirp, lvlAp: apLevels(aps, s, model, band), iTyp: typ, iEdge: edge, sigTyp: typ.map((r, i) => r[i]), sigEdge: edge.map((r, i) => r[i]) };
}

export function rfReport(model, s = DEFAULT_RF) {
  attachWalls(model);
  s = { ...DEFAULT_RF, ...s };
  const aps = model.devices.filter((d) => d.type === 'ap'), roomKey = (a) => `${a.campus}|${a.building}|${a.floor}|${a.room}`, per = {}; aps.forEach((a) => (per[roomKey(a)] = (per[roomKey(a)] || 0) + 1));
  const rooms = model.rooms || [], cp = clientPoints(aps, rooms, model), off = s.rssi - DEFAULT_RF.rssi, nf = 7 + s.noiseRise, demand = { ...CLIENTS, ...(s.demand || {}) };
  const L5 = bandLevels(aps, cp, s, model, '5'); L5.sigTyp = L5.sigTyp.map((x) => x + off); L5.sigEdge = L5.sigEdge.map((x) => x + off);
  const chMap = assignChannels(aps, s, model, L5.lvlAp), sources = activeSources(model), S5 = sourceLevels(sources.filter((x) => x.kind !== 'radar'), aps, cp, s, model, '5'), pool5 = usesDfs(s, model) ? [...POOLS[s.width].std, ...POOLS[s.width].dfs] : POOLS[s.width].std;
  const { region } = regionOf(model, s.region), away = s.avoidSources && S5.length ? sourceMove(aps, chMap, s, L5.lvlAp, S5, pool5, region) : new Set(), radars = sources.filter((x) => x.kind === 'radar');
  const safe = safeChannels(aps, chMap, s, L5.lvlAp, region);
  const moved = s.radar ? radarMove(aps, chMap, safe) : radars.length ? radarMove(aps, chMap, safe, radarHits(radars, aps, aps.map((a) => chMap.get(a.id)), s.width, (r, a) => r.eirpDbm - plOf(geo(a, r, rooms, s.paths), '5', s))) : new Set();
  const ch5 = aps.map((a) => chMap.get(a.id)), ext = s.ext > -95 ? EXT_CHANNELS[s.extSet].map((c) => ({ ch: c, w: POOLS[40].std.includes(c) || POOLS[40].dfs.includes(c) ? 40 : 20, dbm: s.ext })) : [];
  const stands = new Map(rooms.filter((r) => r.seating).map((r) => [roomKey({ ...r, room: r.name }), r])); // a stand's devices come from its own seats, any other room's from its type
  const cl = aps.map((a) => { const [kind, mbps] = demand[a.archetype] || [0, 0], n = roomClients(stands.get(roomKey(a))) ?? kind; return { n: n / per[roomKey(a)], mbps }; });
  const fleet = s.fleet ? (() => { const sum = Object.values(s.fleet.shares).reduce((x, y) => x + y, 0) || 1; const mix = FLEET_CLASSES.map((k) => ({ k, sh: (s.fleet.shares[k.id] || 0) / sum })).filter((x) => x.sh > 0); return mix.length ? mix : null; })() : null; // every share at 0 is no fleet
  const apTx5 = aps.map((a) => txOf(a, model, '5') + s.power), apTx6 = aps.map((a) => txOf(a, model, '6') + s.power);
  // uplink signal: the downlink signal moved by client Tx minus AP Tx (equal antenna gains assumed); never above the downlink
  const up = (i, tx, apTx) => Math.min(0, tx - apTx[i]);
  const cls5 = (i, linkAt) => fleet.map(({ k, sh }) => { const on6 = k.sixGhz ? s.fleet.sixShare : 0, l = linkAt(up(i, FLEET_TX[k.id] ?? s.clientTx, apTx5), { nss: Math.min(s.nss, k.streams), w: Math.min(s.width, k.maxWidth), std: k.std }); const t = cl[i].n * sh * (1 - on6) * cl[i].mbps; return { k, sh, on6, l, air: t > 0 ? (l.usableMbps > 0 ? t / l.usableMbps : Infinity) : 0 }; });
  const r5 = solveBand({ aps, band: '5', width: s.width, ch: ch5, ...L5, ext, src: S5, s, nf,
    need: (i, linkAt) => (fleet ? cls5(i, linkAt).reduce((x, c) => x + c.air, 0) : (cl[i].n ? (linkAt(0).usableMbps > 0 ? (cl[i].n * cl[i].mbps) / linkAt(0).usableMbps : Infinity) : 0)) });
  const cls6 = (i, linkAt) => fleet.filter((x) => x.k.sixGhz).map(({ k, sh }) => {
    const l = linkAt(up(i, Math.min(FLEET_TX[k.id] ?? s.clientTx, LPI_CLIENT_DBM[40]), apTx6), { nss: Math.min(s.nss, k.streams), w: 40, std: k.std }), t = cl[i].n * sh * s.fleet.sixShare * cl[i].mbps;
    return { id: k.id, air: t > 0 ? (l.usableMbps > 0 ? t / l.usableMbps : Infinity) : 0 }; });
  const linkFn = (sig, I, width) => (dSig, opt = {}) => linkReport({ rssi: sig + dSig, widthMHz: opt.w ?? width, nss: opt.nss ?? s.nss, interferersDbm: I > 0 ? [dbm(I)] : [], margin: MARGIN, nf, std: opt.std ?? 'ax' });
  let r6 = null, ch6 = null, sig6 = null;
  if (fleet && fleet.some((x) => x.k.sixGhz)) { // 6 GHz: 40 MHz, US channel list, per-AP plan, same contention and SINR path; client Tx capped at the LPI client limit
    const L6 = bandLevels(aps, cp, s, model, '6'); L6.sigTyp = L6.sigTyp.map((x) => x + off); L6.sigEdge = L6.sigEdge.map((x) => x + off);
    const plan6 = planChannels(aps.map((a) => a.id), (i, j) => mw(L6.lvlAp[i][j]) + mw(L6.lvlAp[j][i]), channelsFor('6', 40), { band: '6', width: 40, rejectDb });
    ch6 = aps.map((a) => plan6.channels.get(a.id));
    r6 = solveBand({ aps, band: '6', width: 40, ch: ch6, ...L6, ext: [], src: sourceLevels(sources.filter((x) => x.kind !== 'radar'), aps, cp, s, model, '6'), s, nf, need: (i, linkAt) => cls6(i, linkAt).reduce((x, c) => x + c.air, 0) });
    sig6 = L6.sigTyp;
  }
  const rows = aps.map((a, i) => {
    const c = ch5[i], clients = cl[i].n, base = { id: a.id, room: a.room, archetype: a.archetype, channel: c, txDbm: apTx5[i], fallback: moved.has(a.id) && c != null, ...(safe.has(a.id) && !moved.has(a.id) ? { safe: safe.get(a.id) } : {}), ...(away.has(a.id) ? { moved: true } : {}) };
    if (c == null) return { ...base, down: true, verdict: 'down', contenders: 0, clients, load: Infinity };
    const o = r5[i], L = o.link; let mcs = L.mcs, load = o.rho / o.share, usable = L.usableMbps * o.share, classes = null, six = null;
    if (fleet) {
      const cs = cls5(i, linkFn(L5.sigTyp[i], o.I, s.width)), q = r6?.[i], a6 = q ? Object.fromEntries(cls6(i, linkFn(sig6[i], q.I, 40)).map((x) => [x.id, x.air / q.share])) : {};
      classes = cs.map((x) => ({ id: x.k.id, std: x.k.std, share: x.sh, clients: clients * x.sh, onSix: clients * x.sh * x.on6, mcs: x.l.mcs, air5: x.air / o.share, air6: a6[x.k.id] ?? 0, unassisted: x.k.roam11kvr !== true }));
      if (q) six = { channel: ch6[i], sinr: q.link.sinrDb, mcs: q.link.mcs, share: q.share, load: q.rho / q.share };
      load = Math.max(load, six ? six.load : 0); mcs = Math.min(...cs.map((x) => x.l.mcs)); usable = null; // every class counts toward the verdict, small shares included
    }
    if (!clients) load = 0;
    const edgeDbm = L5.sigEdge[i], edgeOk = s.edgeTarget == null ? null : edgeDbm >= s.edgeTarget;
    let verdict = mcs < 0 || load > 1 ? 'fail' : load > 0.5 || mcs < 4 ? 'warn' : 'ok';
    if (edgeOk === false) verdict = edgeDbm < s.edgeTarget - 3 ? 'fail' : verdict === 'ok' ? 'warn' : verdict;
    return { ...base, down: false, signalDbm: L5.sigTyp[i], edgeDbm, edgeOk, sinr: L.sinrDb, snr: L.snrDb, sir: o.sir, aci: o.aci > 0 ? dbm(o.aci) : null, mcs, phy: L.phyMbps, usable, share: o.share, duty: o.duty, load, verdict, classes, six,
      contenders: o.contenders, contention: o.contention, hidden: o.hidden, worst: o.worst, ...(o.sources ? { sources: o.sources } : {}) };
  });
  const lv = rows.filter((r) => !r.down), med = (xs) => { const v = xs.slice().sort((x, y) => x - y); return v.length ? v[Math.floor(v.length / 2)] : null; };
  const used = new Set(lv.map((r) => r.channel)).size, balanceDb = s.clientTx - (AP_TX + s.power); // uplink minus downlink: client Tx against the design AP Tx (antenna gains assumed equal)
  const conflicts = []; aps.forEach((a, i) => aps.forEach((b, j) => { if (j > i && ch5[i] != null && ch5[i] === ch5[j] && Math.max(L5.lvlAp[i][j], L5.lvlAp[j][i]) >= CCA) conflicts.push([a.id, b.id]); }));
  return { rows, channels: used, balanceDb, conflicts, summary: { total: rows.length, down: rows.length - lv.length, fail: rows.filter((r) => r.verdict === 'fail').length, warn: rows.filter((r) => r.verdict === 'warn').length, ok: rows.filter((r) => r.verdict === 'ok').length,
    medianMcs: med(lv.map((r) => r.mcs)), medianSinr: med(lv.map((r) => r.sinr)), medianShare: med(lv.map((r) => r.share)), medianContenders: med(lv.map((r) => r.contenders)), worst: lv.slice().sort((x, y) => y.load - x.load)[0],
    edgeFail: rows.filter((r) => r.edgeOk === false).length, moved: rows.filter((r) => r.fallback).length, conflicts: conflicts.length, fleet: fleetSummary(lv) } };
}

export { GAIN as AP_GAIN, MARGIN as LINK_MARGIN_DB, CLIENT_H as CLIENT_HEIGHT_M, relation as channelRelation, rejectDb as rejectionDb, txOf as apTxDbm }; // thin, for src/heatmap.js

function fleetSummary(rows) {
  const all = rows.flatMap((r) => r.classes || []); if (!all.length) return null;
  const tot = all.reduce((x, c) => x + c.clients, 0) || 1, by = {};
  for (const c of all) { const o = (by[c.id] ||= { id: c.id, clients: 0, air5: [] }); o.clients += c.clients; o.air5.push(c.air5); }
  const med = (v) => { v = v.slice().sort((x, y) => x - y); return v[Math.floor(v.length / 2)]; }, six = rows.filter((r) => r.six);
  return { clients: tot, onSix: all.reduce((x, c) => x + c.onSix, 0) / tot, unassisted: all.filter((c) => c.unassisted).reduce((x, c) => x + c.clients, 0) / tot, classes: Object.values(by).map((o) => ({ id: o.id, share: o.clients / tot, medianAir5: med(o.air5) })),
    six: six.length ? { channels: new Set(six.map((r) => r.six.channel)).size, medianLoad: med(six.map((r) => r.six.load)), medianSinr: med(six.map((r) => r.six.sinr)) } : null };
}
