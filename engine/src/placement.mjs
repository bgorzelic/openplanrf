// Automatic AP placement for every floor, from rooms (polygons or campus boxes) with an archetype. Rule-based first pass:
// classrooms and small rooms one ceiling AP inside the room; large rooms sized by clients (and area), spread across the room;
// corridors along their length; small offices grouped; warehouse high bays and large storage halls by floor area; closets and small storerooms none. A stagger pass moves APs stacked directly above each other on
// adjacent floors (they would hear each other through the slab). A coverage-refinement hook can add APs where a predicted grid misses
// its target (pass a coverage function, e.g. from the heatmap engine). All rules and counts are assumptions an engineer reviews.

import { PRESETS as ANTENNAS, aim } from './antenna.mjs';
import { outdoorRangeM } from './outdoor.mjs';
import { roomClients, roomPolygon, standMounts } from './seating.mjs';
export { roomPolygon };

export const DEFAULTS = {
  clientsPerAp: 50, // a published high-density guide recommends about 25 clients per radio, 50 per AP: https://documentation.meraki.com/MR/Deployment_Guides/High_Density_Wi-Fi_Deployments (accessed 2026-12-26)
  // Vertical room types (hospital, hotel, apartment, stadium, airport, mall, data centre): clients are per room, every figure an ASSUMPTION an engineer reviews.
  clients: { classroom: 30, auditorium: 500, gym: 300, cafeteria: 300, library: 60, office: 4, corridor: 0, storage: 0, other: 0, ward: 4, hotel_room: 2, apartment: 4, concourse: 800, gate: 120, retail: 30, server_hall: 2 },
  areaPerApM2: { large: 250, office: 150, other: 150, server_hall: 500 }, // coverage ceiling per AP where client count is low (assumption); a data hall needs few clients, so one AP per 500 m2 (racks also block signal)
  corridorSpacingM: 25, minSpacingM: 6, wallClearanceM: 1, mountHeightM: 3, floorHeightM: 4, staggerM: 3, smallRoomM2: 30,
  none: ['storage', 'restroom', 'stair', 'shaft', 'mechanical'],
  // A storage room this large is a hall where scanners and trucks work, not a closet: it gets APs by floor area, like a warehouse (assumption).
  largeStorageM2: 200,
  // Outdoor areas: an outdoor AP model on building walls facing the area where possible, poles in the open otherwise.
  // coverageRadiusM is an ASSUMPTION (2x2 outdoor AP to a -67 dBm client at 1 m in the open) until the ITU P.1411 model computes range;
  // pass coverageRadiusFn(area, opts) to replace it.
  outdoor: ['outdoor', 'courtyard', 'quad', 'field', 'parking', 'plaza', 'playground', 'sports', 'stadium'],
  // Directional antennas on the perimeter, aimed across the area, for these archetypes (set [] to keep omni everywhere)
  directional: { field: 'sector-60', sports: 'sector-60', stadium: 'patch-30' }, directionalSpacingM: 30,
  clientsOutdoor: { courtyard: 60, quad: 80, field: 40, parking: 5, plaza: 60, playground: 40, sports: 100, stadium: 2000, outdoor: 20 },
  // Default radius: ITU-R P.1411 LoS range at 5 GHz, uplink-limited (client 14 dBm to a 5 dBi AP antenna, -67 dBm target, 90% of locations): ~40 m.
  coverageRadiusFn: () => outdoorRangeM().rangeM, coverageRadiusM: 35, wallMountM: 6, poleMountM: 8, standMountM: 4, // standMountM: above the back row of a stand (assumption)
  standAntennas: ['stadium-narrow-20', 'patch-30', 'sector-60'], // narrowest first: a stand takes the first whose beam is as wide as the seats it has to cover
  wallSnapM: 2.5,
  apModels: { indoor: 'REF-AP (indoor reference profile)', outdoor: 'REF-AP-OUTDOOR (outdoor reference profile)' },
};

const area = (p) => Math.abs(p.reduce((s, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]; return s + x * v - u * y; }, 0)) / 2;
function centroid(p) { let a = 0, cx = 0, cy = 0; p.forEach(([x, y], i) => { const [u, v] = p[(i + 1) % p.length], f = x * v - u * y; a += f; cx += (x + u) * f; cy += (y + v) * f; }); return a ? [cx / (3 * a), cy / (3 * a)] : p[0]; }
export function inside([x, y], p) { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, yi] = p[i], [xj, yj] = p[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; }
const segDist = ([x, y], [ax, ay], [bx, by]) => { const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(x - ax - t * dx, y - ay - t * dy); };
const edgeDist = (pt, p) => Math.min(...p.map((a, i) => segDist(pt, a, p[(i + 1) % p.length])));
const bbox = (p) => [Math.min(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[0])), Math.max(...p.map((q) => q[1]))];

// Interior candidate grid, kept clear of walls
function candidates(p, step, clear) { const [x0, y0, x1, y1] = bbox(p), out = []; for (let x = x0 + step / 2; x < x1; x += step) for (let y = y0 + step / 2; y < y1; y += step) { const q = [x, y]; if (inside(q, p) && edgeDist(q, p) >= clear) out.push(q); } return out; }

// Best single point: centroid if well inside, else the interior point farthest from the walls (handles L shapes and rings)
function bestPoint(p, clear) { const c = centroid(p); if (inside(c, p) && edgeDist(c, p) >= clear) return c; const cs = candidates(p, 0.5, 0); return cs.length ? cs.reduce((b, q) => (edgeDist(q, p) > edgeDist(b, p) ? q : b)) : c; }

// n points spread through the room: farthest-point sampling then a few Lloyd steps over the candidate grid
function spread(p, n, clear) {
  const cs = candidates(p, 1, clear); if (cs.length <= n) return cs.length ? cs : [bestPoint(p, 0)];
  const pts = [bestPoint(p, clear)]; while (pts.length < n) pts.push(cs.reduce((b, q) => (Math.min(...pts.map((s) => Math.hypot(q[0] - s[0], q[1] - s[1]))) > Math.min(...pts.map((s) => Math.hypot(b[0] - s[0], b[1] - s[1]))) ? q : b)));
  for (let it = 0; it < 8; it++) { const acc = pts.map(() => [0, 0, 0]); for (const q of cs) { let k = 0, d = Infinity; pts.forEach((s, i) => { const e = Math.hypot(q[0] - s[0], q[1] - s[1]); if (e < d) { d = e; k = i; } }); acc[k][0] += q[0]; acc[k][1] += q[1]; acc[k][2]++; }
    acc.forEach(([sx, sy, c], i) => { if (c) { const m = [sx / c, sy / c]; pts[i] = inside(m, p) ? m : cs.reduce((b, q) => (Math.hypot(q[0] - m[0], q[1] - m[1]) < Math.hypot(b[0] - m[0], b[1] - m[1]) ? q : b)); } }); }
  return pts;
}

// Corridor: points along the long axis of the polygon's bounding box, clipped to the inside
function along(p, spacing) { const [x0, y0, x1, y1] = bbox(p), horiz = x1 - x0 >= y1 - y0, L = horiz ? x1 - x0 : y1 - y0, n = Math.max(1, Math.round(L / spacing)), out = [];
  for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, q = horiz ? [x0 + t * L, (y0 + y1) / 2] : [(x0 + x1) / 2, y0 + t * L]; out.push(inside(q, p) ? q : bestPoint(p, 0)); } return out; }

// Auditorium: APs on the two long side walls, inset from the wall, plus one catwalk AP over the front third once
// there are five or more. A cell edge in a full house cuts through people, so APs stay off the ceiling over the seats. Which end is the
// stage is not in the room data: the catwalk assumes the low end of the long axis.
function sideWalls(p, n, inset = 0.6) {
  const [x0, y0, x1, y1] = bbox(p), long = y1 - y0 >= x1 - x0, cat = n >= 5 ? 1 : 0, k = n - cat, left = Math.ceil(k / 2), right = k - left, out = [];
  const put = (q, mount) => out.push({ q: inside(q, p) ? q : bestPoint(p, 0), mount });
  const side = (m, at) => { for (let i = 0; i < m; i++) { const t = (i + 0.5) / m; put(long ? [at, y0 + t * (y1 - y0)] : [x0 + t * (x1 - x0), at], 'side wall'); } };
  side(left, long ? x0 + inset : y0 + inset); side(right, long ? x1 - inset : y1 - inset);
  if (cat) put(long ? [(x0 + x1) / 2, y0 + 0.25 * (y1 - y0)] : [x0 + 0.25 * (x1 - x0), (y0 + y1) / 2], 'catwalk');
  return out;
}
export const noApRoom = (arch, areaM2, o = DEFAULTS) => o.none.includes(arch) && !(arch === 'storage' && areaM2 >= o.largeStorageM2);
const LARGE = new Set(['auditorium', 'gym', 'cafeteria', 'concourse']);
const CLUSTER = new Set(['office', 'ward', 'hotel_room']); // small rooms of these types share one AP per cluster of neighbours (hallway-mounted), up to the office area budget
const perimeter = (p, step) => { const out = []; p.forEach((a, i) => { const b = p[(i + 1) % p.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / step)); for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]); }); return out; };

// Outdoor area: how many APs (clients, and area against the coverage circle), then mount points: building-facing edge points first (wall),
// farthest-point spread along the perimeter, then poles inside where a grid point is still beyond the coverage radius.
function placeOutdoor(p, arch, o, indoorPolys, clients) {
  const a = area(p), r = typeof o.coverageRadiusFn === 'function' ? o.coverageRadiusFn(a, o) : o.coverageRadiusM;
  const n = Math.max(1, Math.ceil(clients / o.clientsPerAp), Math.ceil(a / (Math.PI * r * r * 0.6)));
  const edge = perimeter(p, 1), onBuilding = (q) => indoorPolys.some((ip) => edgeDist(q, ip) <= o.wallSnapM), wall = edge.filter(onBuilding);
  let mounts;
  if (wall.length) { // building-facing edge: spread wall mounts along it
    const pts = [wall[Math.floor(wall.length / 2)]];
    while (pts.length < Math.min(n, wall.length)) pts.push(wall.reduce((b, q) => (Math.min(...pts.map((s) => Math.hypot(q[0] - s[0], q[1] - s[1]))) > Math.min(...pts.map((s) => Math.hypot(b[0] - s[0], b[1] - s[1]))) ? q : b)));
    mounts = pts.map((q) => ({ q, mount: 'wall' }));
  } else mounts = spread(p, n, 1).map((q) => ({ q, mount: 'pole' })); // open area: poles spread through it
  // close gaps: the uncovered grid point farthest from every mount gets the nearest free wall point within reach, else a pole there
  const grid = candidates(p, 2, 0), uncovered = () => grid.filter((g) => !mounts.some((m) => Math.hypot(g[0] - m.q[0], g[1] - m.q[1]) <= r));
  for (let k = 0, u = uncovered(); u.length && k < 50; k++, u = uncovered()) {
    const g = u.reduce((b, q) => (Math.min(...mounts.map((m) => Math.hypot(q[0] - m.q[0], q[1] - m.q[1]))) > Math.min(...mounts.map((m) => Math.hypot(b[0] - m.q[0], b[1] - m.q[1]))) ? q : b));
    const w = wall.filter((q) => Math.hypot(q[0] - g[0], q[1] - g[1]) <= r * 0.9).sort((a, b) => Math.hypot(a[0] - g[0], a[1] - g[1]) - Math.hypot(b[0] - g[0], b[1] - g[1]))[0];
    mounts.push(w ? { q: w, mount: 'wall', gap: true } : { q: g, mount: 'pole', gap: true });
  }
  return { mounts, r, a, n };
}

export function placeAps(rooms, opts = {}) {
  const o = { ...DEFAULTS, ...opts, clients: { ...DEFAULTS.clients, ...(opts.clients || {}) }, areaPerApM2: { ...DEFAULTS.areaPerApM2, ...(opts.areaPerApM2 || {}) } };
  const aps = [], skipped = [], smallOffices = [];
  for (const r of rooms) {
    const p = roomPolygon(r), arch = (r.archetype || 'other').toLowerCase(); if (!p || p.length < 3) { skipped.push({ room: r.name, why: 'no geometry' }); continue; }
    const a = area(p), floor = r.floor ?? 1, push = (pts, why) => pts.forEach((q, i) => aps.push({ floor, room: r.name, archetype: arch, outdoor: false, model: o.apModels.indoor, x: +q[0].toFixed(2), y: +q[1].toFixed(2), z: (floor - 1) * o.floorHeightM + o.mountHeightM, why: pts.length > 1 ? `${why} (${i + 1}/${pts.length})` : why }));
    if (noApRoom(arch, a, o)) { skipped.push({ room: r.name, why: `${arch}: no AP by rule` }); continue; }
    if (r.seating && o.directional?.[arch]) { // a stand: from above its back row, each at its own patch of seats
      const clients = roomClients(r), m = standMounts(r, Math.max(1, Math.ceil(clients / o.clientsPerAp)), { aboveM: r.seating.mountM ?? o.standMountM });
      m.forEach(({ pos, target, throwM, patchM }, i) => { const name = o.standAntennas.find((k) => 2 * throwM * Math.tan((ANTENNAS[k].hBeamDeg * Math.PI) / 360) >= patchM) ?? o.standAntennas.at(-1), preset = ANTENNAS[name], at = pos.map((v) => +v.toFixed(2)), to = target.map((v) => +v.toFixed(2)), d = aim(at, [to[0], to[2]], { clientHeightM: to[1], aimDistM: Math.hypot(to[0] - at[0], to[2] - at[2]) });
        aps.push({ floor, room: r.name, archetype: arch, outdoor: true, model: o.apModels.outdoor, mount: 'stand', x: at[0], y: at[2], z: at[1], target: to, antenna: { ...preset, preset: name, azimuthDeg: d.azimuthDeg, tiltDeg: d.tiltDeg },
          why: `${r.seating.seats} seats, ${clients} devices online / ${o.clientsPerAp} per AP: ${name} (${preset.hBeamDeg}x${preset.vBeamDeg} deg, ${preset.gainDbi} dBi, generic) ${r.seating.mountM ? 'under the roof, over' : 'above'} the back row, aimed at its own seats, ${i + 1}/${m.length}` }); });
      continue;
    }
    if (o.outdoor.includes(arch) && r.clients === 0) { skipped.push({ room: r.name, why: `${arch}: no devices expected` }); continue; }
    if (o.outdoor.includes(arch) && o.directional?.[arch]) {
      // Perimeter poles every directionalSpacingM, each aimed at the area's centroid with a down-tilt toward the middle distance;
      // enough units to carry the clients at clientsPerAp. Antenna figures are generic presets (antenna.mjs), not a vendor datasheet.
      const preset = ANTENNAS[o.directional[arch]], c = centroid(p), clients = r.clients ?? o.clientsOutdoor[arch] ?? 0, edge = perimeter(p, 1);
      const nEdge = Math.max(2, Math.round(edge.length / o.directionalSpacingM)), n = Math.max(nEdge, Math.ceil(clients / o.clientsPerAp));
      const step = edge.length / n, pts = Array.from({ length: n }, (_, i) => edge[Math.floor(i * step) % edge.length]);
      pts.forEach((q, i) => { const h = (floor - 1) * o.floorHeightM + o.poleMountM, a = aim([q[0], h, q[1]], c, { clientHeightM: (floor - 1) * o.floorHeightM + 1 });
        aps.push({ floor, room: r.name, archetype: arch, outdoor: true, model: o.apModels.outdoor, mount: 'pole', x: +q[0].toFixed(2), y: +q[1].toFixed(2), z: h,
          antenna: { ...preset, preset: o.directional[arch], azimuthDeg: a.azimuthDeg, tiltDeg: a.tiltDeg },
          why: `outdoor ${arch}: ${o.directional[arch]} (${preset.hBeamDeg}x${preset.vBeamDeg} deg, ${preset.gainDbi} dBi, generic) on the perimeter aimed at the centre, ${i + 1}/${n}` }); });
      continue;
    }
    if (o.outdoor.includes(arch)) {
      const indoorPolys = rooms.filter((x) => !o.outdoor.includes((x.archetype || '').toLowerCase()) && (x.floor ?? 1) === 1).map(roomPolygon).filter(Boolean);
      const { mounts, r: rad, a: ar } = placeOutdoor(p, arch, o, indoorPolys, r.clients ?? o.clientsOutdoor[arch] ?? 0);
      mounts.forEach((m, i) => aps.push({ floor, room: r.name, archetype: arch, outdoor: true, model: o.apModels.outdoor, mount: m.mount, x: +m.q[0].toFixed(2), y: +m.q[1].toFixed(2), z: (floor - 1) * o.floorHeightM + (m.mount === 'wall' ? o.wallMountM : o.poleMountM),
        why: m.gap ? `outdoor ${arch}: ${m.mount} to close a gap beyond ${rad} m` : `outdoor ${arch}, ${Math.round(ar)} m2, ${m.mount}-mounted (${i + 1}/${mounts.length}; ${rad} m radius from ITU-R P.1411 LoS, uplink-limited)` }));
      continue;
    }
    if (arch === 'corridor') { push(along(p, o.corridorSpacingM), `corridor, every ~${o.corridorSpacingM} m`); continue; }
    if (CLUSTER.has(arch) && a < o.smallRoomM2) { smallOffices.push({ r, p, a, floor }); continue; }
    const clients = r.clients ?? o.clients[arch] ?? 0, byClients = Math.ceil(clients / o.clientsPerAp), byArea = Math.ceil(a / (o.areaPerApM2[arch] ?? (LARGE.has(arch) ? o.areaPerApM2.large : arch === 'office' ? o.areaPerApM2.office : o.areaPerApM2.other)));
    const n = arch === 'classroom' ? 1 : Math.max(1, LARGE.has(arch) || arch === 'library' ? Math.max(byClients, byArea) : byArea);
    if (arch === 'auditorium' && n > 1) { const m = sideWalls(p, n); m.forEach((x, i) => aps.push({ floor, room: r.name, archetype: arch, outdoor: false, model: o.apModels.indoor, mount: x.mount, x: +x.q[0].toFixed(2), y: +x.q[1].toFixed(2), z: (floor - 1) * o.floorHeightM + o.mountHeightM, why: `auditorium: ${clients} clients / ${o.clientsPerAp} per AP, ${x.mount} (${i + 1}/${n}; off the ceiling over the seats)` })); continue; }
    push(n === 1 ? [bestPoint(p, o.wallClearanceM)] : spread(p, n, o.wallClearanceM), n === 1 ? `${arch}: one AP in the room` : `${arch}: ${clients} clients / ${o.clientsPerAp} per AP, ${Math.round(a)} m2`);
  }
  // Small offices: one AP per cluster of adjacent small rooms up to the office area budget, placed in the largest room of the cluster
  const used = new Set();
  for (const s of smallOffices.sort((a, b) => b.a - a.a)) { if (used.has(s)) continue; const c = centroid(s.p), group = [s]; used.add(s); let tot = s.a;
    for (const t of smallOffices) { if (used.has(t) || t.floor !== s.floor) continue; const d = Math.hypot(centroid(t.p)[0] - c[0], centroid(t.p)[1] - c[1]); if (d < 12 && tot + t.a <= o.areaPerApM2.office) { group.push(t); used.add(t); tot += t.a; } }
    const q = bestPoint(s.p, 0.5); aps.push({ floor: s.floor, room: s.r.name, archetype: 'office', outdoor: false, model: o.apModels.indoor, x: +q[0].toFixed(2), y: +q[1].toFixed(2), z: (s.floor - 1) * o.floorHeightM + o.mountHeightM, why: `serves ${group.length} small office(s): ${group.map((g) => g.r.name).join(', ')}` }); }
  // Stagger: move an AP that sits within staggerM of one directly above or below to the room point farthest from it
  const byRoom = new Map(rooms.map((r) => [r.name, roomPolygon(r)])); let moved = 0;
  for (const ap of aps) { const near = aps.find((b) => b !== ap && Math.abs(b.floor - ap.floor) === 1 && b.floor < ap.floor && Math.hypot(b.x - ap.x, b.y - ap.y) < o.staggerM); const p = byRoom.get(ap.room);
    if (!near || !p || ap.archetype !== 'classroom') continue; const cs = candidates(p, 0.5, o.wallClearanceM); if (!cs.length) continue;
    const q = cs.reduce((b, c) => { const dc = Math.hypot(c[0] - near.x, c[1] - near.y), db = Math.hypot(b[0] - near.x, b[1] - near.y), sc = dc - 0.3 * Math.hypot(c[0] - ap.x, c[1] - ap.y), sb = db - 0.3 * Math.hypot(b[0] - ap.x, b[1] - ap.y); return sc > sb ? c : b; });
    if (Math.hypot(q[0] - near.x, q[1] - near.y) > Math.hypot(ap.x - near.x, ap.y - near.y)) { ap.x = +q[0].toFixed(2); ap.y = +q[1].toFixed(2); ap.why += '; staggered from the AP on the floor below'; moved++; } }
  aps.forEach((a, i) => (a.id = `AP-${String(a.floor)}${String(i + 1).padStart(3, '0')}`));
  const perFloor = {}, perArch = {}, perModel = {}; aps.forEach((a) => { perFloor[a.floor] = (perFloor[a.floor] || 0) + 1; perArch[a.archetype] = (perArch[a.archetype] || 0) + 1; perModel[a.model] = (perModel[a.model] || 0) + 1; });
  return { aps, skipped, summary: { total: aps.length, perFloor, perArchetype: perArch, perModel, outdoor: aps.filter((a) => a.outdoor).length, staggered: moved, clientsPerAp: o.clientsPerAp } };
}

// Coverage refinement: coverage(points, aps) must return [{x, y, floor, ok}] for a grid; adds an AP at the worst uncovered cluster per round
export function refine(result, rooms, coverage, { rounds = 10, minGapM2 = 20, cellM2 = 1, none = DEFAULTS.none } = {}) {
  const roomAt = (f, x, y) => rooms.find((r) => (r.floor ?? 1) === f && roomPolygon(r) && inside([x, y], roomPolygon(r)));
  const noAp = (r) => r && noApRoom(String(r.archetype || '').toLowerCase(), area(roomPolygon(r)), { ...DEFAULTS, none });
  const added = [];
  for (let k = 0; k < rounds; k++) {
    const bad = coverage(result.aps).filter((c) => !c.ok); if (bad.length * cellM2 < minGapM2) break;
    // the uncovered cell farthest from every AP on its floor marks the biggest hole
    const far = (c) => Math.min(Infinity, ...result.aps.filter((a) => a.floor === c.floor).map((a) => Math.hypot(a.x - c.x, a.y - c.y)));
    const worst = bad.reduce((b, c) => (far(c) > far(b) ? c : b)), f = worst.floor, onF = bad.filter((c) => c.floor === f && Math.hypot(c.x - worst.x, c.y - worst.y) < 8);
    // never mount in a no-AP room (storage, restroom, stair...): use the nearest uncovered cell of the same hole that is in an allowed room
    let cx = worst.x, cy = worst.y, room = roomAt(f, cx, cy), moved = '';
    if (noAp(room)) { const alt = onF.map((c) => ({ c, r: roomAt(f, c.x, c.y) })).filter(({ r }) => r && !noAp(r)).sort((a, b) => Math.hypot(a.c.x - worst.x, a.c.y - worst.y) - Math.hypot(b.c.x - worst.x, b.c.y - worst.y))[0];
      if (alt) { moved = `; moved out of ${room.name} (${room.archetype})`; cx = alt.c.x; cy = alt.c.y; room = alt.r; } else moved = `; CHECK: falls in ${room.name} (${room.archetype}), move it to the nearest corridor`; }
    const ap = { id: `AP-${f}R${k + 1}`, floor: f, room: room?.name ?? null, archetype: room?.archetype ?? 'gap', x: +cx.toFixed(2), y: +cy.toFixed(2), z: (f - 1) * DEFAULTS.floorHeightM + DEFAULTS.mountHeightM, why: `coverage gap of ~${Math.round(onF.length * cellM2)} m2 on floor ${f}${moved}` };
    result.aps.push(ap); added.push(ap);
  }
  result.summary.total = result.aps.length; result.summary.refinedAdded = added.length; return result;
}
