// What makes a list of rooms read as a building: walls around them, doors between them, and the things inside each room.
// Pure and DOM-free. The project templates call dressModel(); heatmap.js draws the result on the plan and app.js in 3D, from the same data.
//
// model.walls[]    { a, b, floor, campus, building, material, db5?, t, ext?, h?, boundary: true }
//                  Interior partitions carry no db5, so they follow the "wall loss" setting exactly as room-box walls do.
//                  boundary marks a wall that comes from a room edge: the outdoor models (P.1411, P.2109) already cover those.
// model.doors[]    { a, b, floor, campus, building, kind, into }   drawn only: a closed door counts as the wall it is in.
// room.fixture     what stands in the room. Drawn only: furniture, racking, vehicles and planting add no loss to a prediction.
//
// dressModel() is for generated (synthetic) models. An imported plan keeps its detected walls; plan3d.js adds the rest and says what it assumed.
import { seatRows } from '../../engine/src/seating.mjs';
import { infield } from './ballpark.js';
import { OUTDOOR_ARCHETYPES, pointInRoom } from '../../engine/src/rf.mjs';
import { EMPIRICAL_5GHZ } from '../../engine/src/materials.mjs';

const EPS = 1e-6, r2 = (v) => Math.round(v * 100) / 100;
export const isOutdoorRoom = (r) => OUTDOOR_ARCHETYPES.has(String(r.archetype || '').toLowerCase());
const HALL = new Set(['corridor', 'concourse']);
// Lead lining and cold-store panels stop far more signal than a partition. The figure is an assumption, not a measurement.
export const SHIELD_DB = 30;
// Load-bearing walls inside an old building. One brick wall's measured loss is used whatever the thickness, so half a metre of masonry is likely to stop more than this.
export const MASONRY = { material: 'brick', db5: EMPIRICAL_5GHZ.limeBrick, t: 0.5 };
export const EXTERIOR = { material: 'brick', db5: EMPIRICAL_5GHZ.limeBrick, t: 0.3 }; // iBwave 2018, one source, thickness not stated

// ---------- walls ----------
// Every indoor room edge on one floor, cut where the neighbour changes, then joined again where the wall itself does not change.
function floorWalls(rooms) {
  const lines = new Map(); // "v|x" or "h|z" -> [{ lo, hi, side, room }]
  const put = (k, lo, hi, side, room) => { const key = `${k[0]}|${r2(k[1])}`; (lines.get(key) ?? lines.set(key, []).get(key)).push({ lo, hi, side, room }); };
  for (const r of rooms) { const [x, , z, w, , d] = r.box; put(['v', x], z, z + d, 1, r); put(['v', x + w], z, z + d, 0, r); put(['h', z], x, x + w, 1, r); put(['h', z + d], x, x + w, 0, r); }
  const out = [];
  for (const [key, edges] of lines) {
    const [dir, at] = key.split('|'), c = +at, cuts = [...new Set(edges.flatMap((e) => [r2(e.lo), r2(e.hi)]))].sort((a, b) => a - b); let run = null;
    const flush = () => { if (run) out.push(run); run = null; };
    for (let i = 0; i + 1 < cuts.length; i++) {
      const lo = cuts[i], hi = cuts[i + 1], m = (lo + hi) / 2, on = (s) => edges.find((e) => e.side === s && e.lo < m && e.hi > m)?.room, a = on(0), b = on(1);
      if ((!a || a.porch) && (!b || b.porch)) { flush(); continue; } // nothing on either side, or a porch: columns, no wall
      if (a && b && a.open && a.open === b.open) { flush(); continue; }
      const shield = !!(a?.shield || b?.shield), ext = !a || !b || !!a.porch || !!b.porch, type = shield ? 'shield' : ext ? 'ext' : 'int', h = Math.max(a?.box[4] ?? 0, b?.box[4] ?? 0), pair = { lo, hi, a, b };
      if (run && run.type === type && run.h === h && run.hi === lo) { run.hi = hi; run.pairs.push(pair); } else { flush(); run = { dir, c, lo, hi, type, h, pairs: [pair] }; }
    }
    flush();
  }
  return out;
}
const ends = (w, lo = w.lo, hi = w.hi) => (w.dir === 'v' ? [[w.c, r2(lo)], [w.c, r2(hi)]] : [[r2(lo), w.c], [r2(hi), w.c]]);

// ---------- doors ----------
// One door per room, into a corridor or hall where it has one; an opening where two halls meet. `extra` adds entrances and dock doors by position.
function floorDoors(walls, rooms, extra) {
  const shared = []; for (const w of walls) for (const p of w.pairs) if (p.a && p.b) shared.push({ w, ...p, len: p.hi - p.lo });
  const doors = [], done = new Set(), key = (a, b) => [a.name, b.name].sort().join('|');
  const add = (w, mid, width, kind, into) => { const [a, b] = ends(w, mid - width / 2, mid + width / 2); doors.push({ a, b, kind, into: w.dir === 'v' ? [into, 0] : [0, into] }); };
  for (const e of extra) {
    const [x, z] = e.at, w = walls.find((q) => Math.abs((q.dir === 'v' ? x : z) - q.c) < 0.05 && (q.dir === 'v' ? z : x) > q.lo - EPS && (q.dir === 'v' ? z : x) < q.hi + EPS);
    if (!w) throw new Error(`door at ${x}, ${z} is not on a wall`);
    const m = w.dir === 'v' ? z : x, p = w.pairs.find((q) => q.lo - EPS <= m && q.hi + EPS >= m), width = e.w ?? 1.8;
    add(w, Math.min(w.hi - width / 2, Math.max(w.lo + width / 2, m)), width, e.kind ?? 'double', p.a ? -1 : 1);
    if (p.a && p.b) done.add(key(p.a, p.b));
  }
  const hall = (r) => HALL.has(r.archetype) || r.hall;
  for (const s of shared) if (hall(s.a) && hall(s.b) && !done.has(key(s.a, s.b)) && s.len >= 1.2) { done.add(key(s.a, s.b)); add(s.w, (s.lo + s.hi) / 2, Math.min(2.4, s.len - 0.3), 'open', 1); }
  for (const r of rooms) {
    if (hall(r) || r.door === false || (r.open && rooms.some((q) => q !== r && q.open === r.open && hall(q)))) continue;
    const mine = shared.filter((s) => (s.a === r || s.b === r) && s.len >= 1.1).sort((p, q) => (hall(q.a === r ? q.b : q.a) ? 1 : 0) - (hall(p.a === r ? p.b : p.a) ? 1 : 0) || q.len - p.len), s = mine[0];
    if (!s) continue; const k = key(s.a, s.b); if (done.has(k)) continue; done.add(k);
    const big = r.box[3] * r.box[5] > 80, width = Math.min(s.len - 0.2, big ? 1.8 : 0.95), mid = big || s.len < 2.2 ? (s.lo + s.hi) / 2 : s.lo + 0.45 + width / 2;
    add(s.w, mid, width, width > 1.2 ? 'double' : 'door', s.a === r ? -1 : 1);
  }
  return doors;
}

// Walls less the door openings, as plain segments for drawing.
export function cutOpenings(walls, doors) {
  const out = [];
  for (const w of walls) {
    const v = Math.abs(w.a[0] - w.b[0]) < EPS, i = v ? 1 : 0, c = v ? 0 : 1, lo = Math.min(w.a[i], w.b[i]), hi = Math.max(w.a[i], w.b[i]);
    if (!v && Math.abs(w.a[1] - w.b[1]) > EPS) { out.push(w); continue; } // a slanted wall has no generated doors
    const gaps = doors.filter((d) => Math.abs(d.a[c] - w.a[c]) < 0.02 && Math.abs(d.b[c] - w.a[c]) < 0.02 && d.b[i] > lo && d.a[i] < hi).map((d) => [Math.min(d.a[i], d.b[i]), Math.max(d.a[i], d.b[i])]).sort((p, q) => p[0] - q[0]);
    const seg = (p, q) => { if (q - p > 0.02) out.push({ ...w, a: v ? [w.a[0], p] : [p, w.a[1]], b: v ? [w.a[0], q] : [q, w.a[1]] }); };
    let at = lo; for (const [p, q] of gaps) { seg(at, p); at = Math.max(at, q); } seg(at, hi);
  }
  return out;
}

// ---------- contents ----------
// Default contents from the room type, refined by its name. 'none' leaves the room empty.
export function fixtureFor(room) {
  const a = String(room.archetype || 'other').toLowerCase(), n = String(room.name || '').toLowerCase();
  if (/stair/.test(n)) return 'stairs'; if (/elevator|lift/.test(n)) return 'lift'; if (/restroom|toilet|locker/.test(n)) return 'stalls';
  if (/\bit room|network|server|data hall/.test(n)) return 'servers'; if (/kitchen/.test(n)) return 'kitchen';
  if (/exam|procedure|consult|nurse$/.test(n)) return 'exam'; if (/meeting|conference|board ?room/.test(n)) return 'meeting';
  if (/reception|check-in desk|nurse station|bar\b/.test(n)) return 'counter'; if (/\blab|pharmacy|medication/.test(n)) return 'bench';
  if (/waiting|lobby|lounge/.test(n) || a === 'gate') return 'seating'; if (/dock|staging/.test(n) && !isOutdoorRoom(room)) return 'pallets';
  if (/baggage/.test(n)) return 'carousel';
  return { gym: 'court', auditorium: 'seats', classroom: 'desks', library: 'shelves', cafeteria: 'tables', ward: 'bed', hotel_room: 'guest', apartment: 'flat', office: 'office', warehouse: 'racks', storage: room.box && room.box[3] * room.box[5] >= 200 ? 'racks' : 'shelving',
    retail: 'shelves', server_hall: 'servers', field: 'pitch', sports: 'pitch', stadium: 'bowl', playground: 'hardcourt', parking: 'stalls-cars', courtyard: 'garden', quad: 'garden' }[a] ?? 'none';
}

// Marks for one room in plan metres: { box: [x, z, w, d], h } is an object standing on the floor, { line: [[x, z], ...] } is painted on it.
export function roomMarks(room) {
  const kind = room.fixture; if (!kind || kind === 'none' || !room.box) return [];
  const [X, , Z, W, , D] = room.box, wide = W >= D, L = wide ? W : D, B = wide ? D : W, out = [];
  // Drawn along the long side: u runs along it, v across it, and the result is turned to fit the room.
  const box = (u, v, du, dv, h = 0.75) => { if (du > 0.05 && dv > 0.05) out.push({ box: wide ? [X + u, Z + v, du, dv] : [X + v, Z + u, dv, du], h }); };
  const line = (...p) => out.push({ line: p.map(([u, v]) => (wide ? [X + u, Z + v] : [X + v, Z + u])) });
  const rect = (u, v, du, dv) => line([u, v], [u + du, v], [u + du, v + dv], [u, v + dv], [u, v]);
  const arc = (u, v, r, a0 = 0, a1 = Math.PI * 2, n = 28) => line(...Array.from({ length: n + 1 }, (_, i) => { const t = a0 + ((a1 - a0) * i) / n; return [u + r * Math.cos(t), v + r * Math.sin(t)]; }));
  const fill = (from, to, step) => { const n = Math.max(0, Math.floor((to - from) / step + 1e-6)), pad = (to - from - n * step) / 2; return Array.from({ length: n }, (_, i) => from + pad + i * step); };
  const court = (u, v, l, b) => { // a basketball court: centre circle, keys, three-point arcs
    const m = b / 2; rect(u, v, l, b); line([u + l / 2, v], [u + l / 2, v + b]); arc(u + l / 2, v + m, b * 0.12);
    const key = b * 0.33, kl = l * 0.205, three = b * 0.45;
    for (const s of [1, -1]) { const e = s > 0 ? u : u + l; line([e, v + m - key / 2], [e + s * kl, v + m - key / 2], [e + s * kl, v + m + key / 2], [e, v + m + key / 2]); arc(e + s * kl, v + m, key / 2, s > 0 ? -Math.PI / 2 : Math.PI / 2, s > 0 ? Math.PI / 2 : Math.PI * 1.5, 14); arc(e + s * 1.4, v + m, three, s > 0 ? -1.35 : Math.PI - 1.35, s > 0 ? 1.35 : Math.PI + 1.35, 20); arc(e + s * 1.4, v + m, 0.3, 0, Math.PI * 2, 10); }
  };
  if (kind === 'court') {
    const stand = B >= 15 ? 2.4 : 0, b = B - 2 * stand - 2, l = Math.min(L - 2.4, b * 1.87); court((L - l) / 2, (B - b) / 2, l, b);
    if (stand) for (const s of [0, 1]) for (let k = 0; k < 4; k++) for (const e of [0, 1]) box((L - l) / 2 + 0.5 + e * (l / 2 + 1), s ? B - 0.3 - (k + 1) * 0.55 : 0.3 + k * 0.55, l / 2 - 2, 0.5, 1.8 - k * 0.45); // bleachers, with an aisle in the middle where the door is
  } else if (kind === 'hardcourt') { const l = Math.min(L - 3, (B - 3) * 1.87), b = l / 1.87; court((L - l) / 2, (B - b) / 2, l, b); }
  else if (kind === 'pitch') { // football pitch
    const p = 2, l = L - 2 * p, b = B - 2 * p, m = B / 2, u = p; rect(u, p, l, b); line([L / 2, p], [L / 2, p + b]); arc(L / 2, m, b * 0.135);
    for (const s of [1, -1]) { const e = s > 0 ? u : u + l; for (const [q, w] of [[0.157, 0.6], [0.052, 0.27]]) line([e, m - (b * w) / 2], [e + s * l * q, m - (b * w) / 2], [e + s * l * q, m + (b * w) / 2], [e, m + (b * w) / 2]); box(s > 0 ? e - 1.2 : e, m - b * 0.055, 1.2, b * 0.11, 2.4); }
  } else if (kind === 'stands') { if (room.seating) for (const { row, from, to } of seatRows(room)) if (row % 2) out.push({ line: [from, to] }); // every second row, or the lines run together
  } else if (kind === 'diamond') { if (room.diamond) { const { home, left, right } = room.diamond, i = infield(room.diamond); for (const p of [[left, home, right], ...[i.dirt, i.grass, i.moundRing, i.homeRing].map((q) => [...q, q[0]])]) out.push({ line: p }); } // a baseball field
  } else if (kind === 'bowl') { // pitch in the middle, seating rows around it
    const n = 5, g = Math.min(4, B * 0.05); for (let k = 0; k < n; k++) rect(1.5 + k * g, 1.5 + k * g, L - 3 - 2 * k * g, B - 3 - 2 * k * g); const i = 2 + n * g; rect(i, i, L - 2 * i, B - 2 * i); line([L / 2, i], [L / 2, B - i]); arc(L / 2, B / 2, (B - 2 * i) * 0.14);
  } else if (kind === 'seats') { // stage at the low end, curved rows with two aisles
    const s = Math.min(4.5, L * 0.2); box(0.4, B * 0.1, s, B * 0.8, 1); const cu = -B * 0.55, rows = fill(s + 2.2, L - 1.2, 1.05);
    for (const q of rows) { const R = q - cu, half = Math.asin(Math.min(0.98, (B / 2 - 0.9) / R)), gap = 0.65 / R; for (const [a0, a1] of [[-half, -half / 3 - gap], [-half / 3 + gap, half / 3 - gap], [half / 3 + gap, half]]) arc(cu, B / 2, R, a0, a1, 8); }
  } else if (kind === 'desks') {
    box(0.15, B * 0.25, 0.1, B * 0.5, 1.8); box(1.1, B / 2 - 0.8, 0.7, 1.6);
    for (const u of fill(2.6, L - 0.6, 1.5)) for (const v of fill(0.7, B - 0.7, 1.45)) box(u + 0.3, v + 0.2, 0.5, 1.05);
  } else if (kind === 'shelves' || kind === 'shelving') {
    const big = kind === 'shelves', g = big ? 2 : 1.3, run = big ? B * 0.55 : B - 1.2; if (B < 2.4) box(0.3, 0.2, L - 0.6, 0.45, 1.8); else for (const u of fill(0.8, big ? L * (L > 9 ? 0.72 : 1) - 0.5 : L - 0.5, g)) box(u + 0.4, 0.6, 0.5, run, 1.8);
    if (big && L > 9) for (const v of fill(0.8, B - 0.8, 2.6)) box(L * 0.8, v + 0.5, 1.4, 1.4);
  } else if (kind === 'tables') { for (const u of fill(0.9, L - 0.9, 3.4)) for (const v of fill(0.8, B - 0.8, 1.9)) { box(u + 0.4, v + 0.55, 2.6, 0.8); line([u + 0.4, v + 0.3], [u + 3, v + 0.3]); line([u + 0.4, v + 1.6], [u + 3, v + 1.6]); }
  } else if (kind === 'exam') { box(L - 2.1, 0.35, 1.8, 0.7, 0.8); box(0.4, B - 0.95, 1.4, 0.6); arc(1.1, B - 1.35, 0.25, 0, Math.PI * 2, 10); box(L - 0.9, B - 0.7, 0.6, 0.4, 0.9);
  } else if (kind === 'imaging') { box(L * 0.35, B / 2 - 0.4, 2.2, 0.8, 0.8); arc(L * 0.35 + 1.1, B / 2, 1.1, 0, Math.PI * 2, 20); box(L - 0.7, B * 0.3, 0.4, B * 0.4, 1.9);
  } else if (kind === 'bed') { const b = Math.min(1, B * 0.2); box(0.35, B * 0.4, 2.1, b, 0.6); box(0.35, B * 0.4 - 0.65, 0.5, 0.5, 0.7); box(L - 1.9, 0.25, 1.6, 1.4, 2.2); arc(L - 1, B - 0.8, 0.4, 0, Math.PI * 2, 10);
  } else if (kind === 'guest') { box(L * 0.45, 0.2, 2, 1.8, 0.6); box(0.25, B - 1.9, 2.2, 1.7, 2.2); box(L - 0.75, B * 0.3, 0.5, 1.6, 0.8);
  } else if (kind === 'flat') { box(0.4, 0.4, 2.1, 1.7, 0.6); box(L - 1.2, 0.3, 0.7, B * 0.35, 0.9); box(L - 3.4, B - 1.3, 2.2, 0.9, 0.6); line([L * 0.45, 0.1], [L * 0.45, B * 0.42]); line([0.1, B * 0.55], [L * 0.33, B * 0.55]);
  } else if (kind === 'office') { // a row of desks, or a grid of paired desks in an open plan
    if (L * B < 45) { const n = Math.max(1, Math.min(3, Math.floor((L - 0.6) / 2.6))); for (let i = 0; i < n; i++) { const u = ((i + 0.5) * L) / n - 0.7; box(u, B * 0.5 - 0.35, 1.4, 0.7); arc(u + 0.7, B * 0.5 + 0.7, 0.28, 0, Math.PI * 2, 10); } }
    else for (const u of fill(1, L - 1, 3)) for (const v of fill(1, B - 1, 3)) { box(u + 0.6, v + 0.8, 1.5, 0.7); box(u + 0.6, v + 1.5, 1.5, 0.7); }
  } else if (kind === 'meeting') { box(L * 0.2, B / 2 - 0.55, L * 0.6, 1.1); for (const u of fill(L * 0.2, L * 0.8, 0.9)) for (const v of [B / 2 - 0.95, B / 2 + 0.95]) arc(u + 0.45, v, 0.22, 0, Math.PI * 2, 8);
  } else if (kind === 'counter') { box(L * 0.12, B * 0.45, L * 0.76, 0.6, 1.1); for (const u of fill(L * 0.15, L * 0.85, 1.8)) arc(u + 0.9, B * 0.45 - 0.6, 0.25, 0, Math.PI * 2, 8);
  } else if (kind === 'bench') { box(0.3, 0.25, L - 0.6, 0.6, 0.9); if (B > 3.6) for (const v of fill(1.8, B - 0.6, 2)) box(L * 0.18, v + 0.5, L * 0.64, 0.9, 0.9);
  } else if (kind === 'kitchen') { box(0.3, 0.25, L - 0.6, 0.7, 0.9); box(0.3, B - 0.95, L - 0.6, 0.7, 0.9); if (B > 3.6) box(L * 0.25, B / 2 - 0.45, L * 0.5, 0.9, 0.9);
  } else if (kind === 'seating') { for (const v of fill(0.9, B - 0.9, 2)) for (const u of fill(0.9, L - 0.9, 4.2)) { box(u + 0.4, v + 0.4, 3.2, 0.5, 0.45); box(u + 0.4, v + 0.98, 3.2, 0.5, 0.45); }
  } else if (kind === 'servers') { if (B < 4.5) for (const u of fill(0.4, L - 0.4, 0.8)) box(u + 0.08, 0.3, 0.64, 0.95, 2); else for (const v of fill(1, B - 1, 2.6)) box(1.5, v + 0.7, L - 3, 1.1, 2.1);
  } else if (kind === 'racks') { for (const v of fill(1.5, B - 1.5, 5.6)) { const n = Math.max(1, Math.round((L - 5) / 18)), l = (L - 5 - (n - 1) * 3) / n; for (let i = 0; i < n; i++) { const u = 2.5 + i * (l + 3); box(u, v + 1.5, l, 1.2, 7); box(u, v + 2.85, l, 1.2, 7); } }
  } else if (kind === 'pallets') { for (const u of fill(1.5, L - 1.5, 4)) for (const v of fill(1.5, B - 1.5, 3)) if ((Math.round(u * 3 + v * 7) % 5)) { box(u + 0.6, v + 0.7, 1.2, 1, 1.3); box(u + 1.95, v + 0.7, 1.2, 1, 1); }
  } else if (kind === 'packing') { box(L * 0.06, B * 0.44, L * 0.88, 0.9, 0.9); for (const u of fill(1.5, L - 1.5, 3.2)) { box(u + 0.7, B * 0.16, 1.8, 0.9, 0.9); box(u + 0.7, B * 0.76, 1.8, 0.9, 0.9); }
  } else if (kind === 'carousel') { for (const u of fill(3, L - 3, 14)) { const b = B * 0.5, v = (B - b) / 2; for (const g of [0, 1.1]) { arc(u + 4, v + b / 2, b / 2 - g, Math.PI / 2, Math.PI * 1.5, 14); line([u + 4, v + g], [u + 9, v + g]); line([u + 4, v + b - g], [u + 9, v + b - g]); arc(u + 9, v + b / 2, b / 2 - g, -Math.PI / 2, Math.PI / 2, 14); } }
  } else if (kind === 'stalls') { for (const u of fill(0.3, L - 0.3, 1.05)) { box(u + 0.32, 0.45, 0.42, 0.6, 0.45); line([u, 0.1], [u, 1.6]); } line([0.3, 1.6], [L - 0.3, 1.6]); if (B > 3) box(0.6, B - 0.6, L - 1.2, 0.45, 0.85);
  } else if (kind === 'stairs') { const s = fill(L * 0.22, L * 0.92, 0.3); for (const u of s) line([u, 0.2], [u, B - 0.2]); line([L * 0.22, B / 2], [L * 0.92, B / 2]);
  } else if (kind === 'lift') { const n = Math.max(1, Math.round(L / 2.4)); for (let i = 0; i < n; i++) { const u = (i * L) / n + 0.25, l = L / n - 0.5; rect(u, 0.25, l, B - 0.5); line([u, 0.25], [u + l, B - 0.25]); line([u + l, 0.25], [u, B - 0.25]); }
  } else if (kind === 'stalls-cars' || kind === 'trailers') { // two-sided rows of bays with a driving lane between; some are occupied
    const car = kind === 'stalls-cars', bay = car ? 2.6 : 3.8, lane = car ? 5.8 : 9, deep = Math.min(car ? 5 : 14, (B - lane) / 2), bands = [];
    for (let v = 0; v + deep <= B + EPS; v += 2 * deep + lane) { bands.push([v, 1]); if (v + deep + lane + deep <= B + EPS) bands.push([v + deep + lane, -1]); }
    const at = (u, v) => !room.polygon || pointInRoom(room, ...(wide ? [X + u, Z + v] : [X + v, Z + u])), fits = (u) => [0, bay].every((a) => [0.1, deep - 0.1].every((b) => at(u[0] + a, u[1] + b))); // whole bays only, in a car park with a shape
    bands.forEach(([v, open], k) => { if (!room.polygon) line([0, open > 0 ? v : v + deep], [L, open > 0 ? v : v + deep]); for (const u of fill(0.4, L - 0.4, bay)) { if (!fits([u, v])) continue; line([u, v], [u, v + deep]); const i = Math.round(u / bay); if ((i * 7 + k * 3) % 5 < 3) box(u + bay * 0.16, v + deep * 0.06, bay * 0.68, deep * 0.86, car ? 1.4 : 3.8); } });
  } else if (kind === 'dock-yard') { for (const v of fill(1, wide ? B - 1 : L - 1, 4.2)) (wide ? box(0.4, v + 0.7, Math.min(12.5, L * 0.8), 2.7, L < 20 ? 2.6 : 3.8) : box(v + 0.7, 0.4, 2.7, Math.min(12.5, B * 0.8), 3.8));
  } else if (kind === 'garden') { // paths with planting; drawn only, foliage loss is not modelled for it
    line([0, B / 2 - 0.9], [L / 2 - 2, B / 2 - 0.9]); line([0, B / 2 + 0.9], [L / 2 - 2, B / 2 + 0.9]); line([L / 2 + 2, B / 2 - 0.9], [L, B / 2 - 0.9]); line([L / 2 + 2, B / 2 + 0.9], [L, B / 2 + 0.9]); arc(L / 2, B / 2, 2.2); arc(L / 2, B / 2, 1.1);
    for (const u of fill(1, L - 1, 5)) for (const v of [B * 0.2, B * 0.8]) { const r = 1.1 + ((Math.round(u) * 3) % 4) * 0.15; arc(u + 2.5, v, Math.min(r, B * 0.16), 0, Math.PI * 2, 12); arc(u + 2.5, v, 0.15, 0, Math.PI * 2, 6); }
  } else if (kind === 'crossing') { const m = B / 2; line([0, m], [L, m]); for (const u of fill(L * 0.4, L * 0.6, 1)) box(u + 0.2, B * 0.08, 0.5, B * 0.84, 0.02); for (const s of [0.18, 0.78]) line([L * s, m - B * 0.25], [L * s + 2.4, m - B * 0.25], [L * s + 1.7, m - B * 0.25 - 0.5]);
  } else if (kind === 'gate') { line([0, B / 2], [L, B / 2]); box(L * 0.45, B * 0.42, 3, B * 0.16, 0.2); for (const s of [0, 1]) { box(L * 0.45 + 1.4, s ? B * 0.58 : B * 0.38, 0.4, B * 0.04, 1.2); line([L * 0.45 + 1.6, s ? B * 0.62 : B * 0.38], [L * 0.45 + 1.6, s ? B * 0.98 : B * 0.02]); }
  } else if (kind === 'parlour') { // sofas and armchairs round a table, once for every nine metres
    for (const u of fill(0.6, L - 0.6, Math.min(9, L - 1.2))) { const c = u + Math.min(9, L - 1.2) / 2, m = B / 2; box(c - 0.7, m - 0.7, 1.4, 1.4); for (const s of [-1, 1]) box(c - 1.1, m + s * Math.min(2.1, B / 2 - 0.9) - 0.45, 2.2, 0.9); for (const s of [-1, 1]) box(c + s * Math.min(2.3, L / 2 - 0.8) - 0.4, m - 0.4, 0.8, 0.8); }
  } else if (kind === 'banquet') { for (const u of fill(0.7, L - 0.7, 3.4)) for (const v of fill(0.7, B - 0.7, 3.4)) { const c = u + 1.7, m = v + 1.7; box(c - 0.8, m - 0.8, 1.6, 1.6); for (let i = 0; i < 8; i++) arc(c + 1.1 * Math.cos((i * Math.PI) / 4), m + 1.1 * Math.sin((i * Math.PI) / 4), 0.22, 0, Math.PI * 2, 8); }
  } else if (kind === 'ballroom' || kind === 'throne') { // chairs along the long walls; a throne room has a dais with two seats at one end
    if (kind === 'throne') { box(0.4, B / 2 - 2.6, 3.2, 5.2, 0.35); for (const s of [-1, 1]) box(1.4, B / 2 + s * 0.8 - 0.4, 0.8, 0.8); } for (const u of fill(kind === 'throne' ? 4.5 : 1.2, L - 1.2, 1.1)) for (const v of [0.6, B - 0.6]) arc(u + 0.55, v, 0.22, 0, Math.PI * 2, 8);
  } else if (kind === 'assembly') { // a chair and table on a low platform, and rows of tables facing it
    box(0.4, B / 2 - 1.8, 2.4, 3.6, 0.3); box(1.9, B / 2 - 0.8, 0.7, 1.6); arc(1.2, B / 2, 0.22, 0, Math.PI * 2, 8); for (const u of fill(3.6, L - 0.8, 2.1)) for (const v of fill(0.7, B - 0.7, 2.5)) { box(u + 0.2, v + 0.45, 0.75, 1.6); for (const s of [-0.4, 0.4]) arc(u + 1.35, v + 1.25 + s, 0.22, 0, Math.PI * 2, 8); }
  } else if (kind === 'benches') for (const u of fill(1, L - 1, 7)) { box(u + 2, 0.8, 2.6, 0.5, 0.45); arc(u + 0.8, 1.1, 0.6, 0, Math.PI * 2, 10); }
  return out;
}

// Adds walls, doors and room contents to a generated model. extra: [{ at: [x, z], floor?, building?, campus?, w?, kind? }] places entrances.
// Layout hints on rooms (open, shield, hall, door, porch) are used here and removed, so they are not stored in the project.
export function dressModel(model, extra = [], { masonry = false } = {}) {
  model.walls = []; model.doors = []; const floors = new Map();
  for (const r of model.rooms) { const k = `${r.campus}|${r.building}|${r.floor}`; (floors.get(k) ?? floors.set(k, []).get(k)).push(r); }
  for (const [k, all] of floors) {
    const [campus, building, f] = k.split('|'), at = { campus, building, floor: +f }, rooms = all.filter((r) => !isOutdoorRoom(r)), fh = model.campuses[campus].buildings[building].floor_h ?? 4;
    const walls = floorWalls(rooms), mine = extra.filter((e) => (e.floor ?? 1) === +f && (e.building ?? building) === building && (e.campus ?? campus) === campus);
    for (const w of walls) { const [a, b] = ends(w); model.walls.push({ ...at, a, b, ...(w.type === 'ext' ? { ...EXTERIOR, ext: true } : w.type === 'shield' ? { material: 'metal', db5: SHIELD_DB, t: 0.2, shield: true } : masonry ? MASONRY : { material: 'plasterboard', t: 0.12 }), ...(w.h !== fh ? { h: w.h } : {}), boundary: true }); }
    for (const d of floorDoors(walls, rooms, mine)) model.doors.push({ ...at, ...d });
    for (const r of all) { r.fixture ??= fixtureFor(r); if (r.fixture === 'none') delete r.fixture; }
  }
  for (const r of model.rooms) { delete r.open; delete r.shield; delete r.hall; delete r.door; delete r.porch; }
  return model;
}
