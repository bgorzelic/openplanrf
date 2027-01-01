// "Why is this room weak?" for the Plan view: which requirements a room misses, at which point, and what the paths from its serving and
// backup APs lose on the way. Ported from the synthetic demo house's coverage.js. No RF model here: every level comes from the heatmap
// result and every loss from the same engine functions the heatmap used, so the parts add up to the predicted level.
import { clientPoint, idleArea, attachWalls, pathGeometry, pathLossDb, wallLossDb, segmentLossDb } from '../../engine/src/rf.mjs';

const CHECKS = [['primary', 1], ['secondary', 2], ['snr', 4], ['cochannel', 8]]; // the bits of B.pass, see heatmap()

// Rooms of the floor, the smallest share of area meeting all four requirements first.
export function assessRooms(res, band) {
  const B = res.bands[band], rooms = res.rooms.map((r, index) => ({ index, name: r.name, ...(idleArea(r) ? { idle: true } : {}), cells: 0, passed: 0, miss: { primary: 0, secondary: 0, snr: 0, cochannel: 0 } }));
  for (let c = 0; c < res.nc; c++) {
    const r = rooms[res.room[c]]; if (!r) continue;
    r.cells++; if (B.pass[c] === 15) r.passed++;
    for (const [k, bit] of CHECKS) if (!(B.pass[c] & bit) && !(k === 'cochannel' && B.best[c] < 0)) r.miss[k]++; // co-channel is not evaluated without a serving AP
  }
  return rooms.filter((r) => r.cells).map((r) => ({ ...r, pct: (100 * r.passed) / r.cells }))
    .sort((a, b) => a.pct - b.pct || a.name.localeCompare(b.name, 'en', { numeric: true }));
}

// One room in detail. `model` must be the model `res` was computed from.
// The point explained is the weakest one for what the room misses: primary signal first, then backup signal, else the weakest primary.
export function diagnoseRoom(res, band, index, model) {
  const B = res.bands[band], s = res.settings, req = res.opts.req, room = res.rooms[index], sum = assessRooms(res, band).find((r) => r.index === index);
  if (!sum) return null;
  const cells = []; for (let c = 0; c < res.nc; c++) if (res.room[c] === index && B.best[c] >= 0) cells.push(c);
  const lowest = (arr) => cells.reduce((m, c) => (Number.isFinite(arr[c]) && (m < 0 || arr[c] < arr[m]) ? c : m), -1);
  const shortfall = (arr, need) => { const g = cells.map((c) => need - arr[c]).filter((v) => v > 0).sort((a, b) => a - b); return g.length ? { median: (g[(g.length - 1) >> 1] + g[g.length >> 1]) / 2, worst: g.at(-1) } : null; };
  const count = new Map(); for (const c of cells) count.set(B.best[c], (count.get(B.best[c]) || 0) + 1);
  const out = {
    ...sum, areaM2: sum.cells * res.cell * res.cell,
    servers: [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([j, n]) => ({ id: res.aps[j].id, pct: (100 * n) / sum.cells })),
    shortfall: { primary: shortfall(B.primary, req.primary), secondary: shortfall(B.secondary, req.secondary), snr: shortfall(B.snr, req.snr) },
    at: null, links: [],
  };
  const c = sum.miss.primary || !sum.miss.secondary ? lowest(B.primary) : lowest(B.secondary) >= 0 ? lowest(B.secondary) : lowest(B.primary);
  if (c < 0) return out;
  const x = res.x0 + ((c % res.nx) + 0.5) * res.cell, z = res.z0 + (Math.floor(c / res.nx) + 0.5) * res.cell;
  const pt = clientPoint(model, room, x, z, res.opts.clientH), scale = s.wallScale ?? 1;
  attachWalls(model);
  out.at = { x, z, cell: c };
  out.links = [['serving', B.best[c], B.primary[c]], ['backup', B.second[c], B.secondary[c]]].filter(([, j]) => j >= 0).map(([kind, j, dbm]) => {
    const ap = model.devices.find((d) => d.id === res.aps[j].id), g = pathGeometry(pt, ap, model.rooms || [], s.paths);
    const total = pathLossDb(g, band, s), walls = scale * wallLossDb(g, band, s), floors = s.floorDb * g.floors;
    return { kind, id: ap.id, room: ap.room ?? null, floor: ap.floor, dbm, distanceM: g.d, lossDb: { total, walls, floors, rest: total - walls - floors }, // rest: distance, less antenna gain toward the point; plus foliage and building entry outdoors
      wallCount: g.walls + (g.segs?.length ?? 0), floorCount: g.floors,
      worstWalls: (g.segs ?? []).map((w) => ({ material: w.material ?? s.wallMaterial, a: w.a, b: w.b, db: scale * segmentLossDb(w, band, s) })).sort((p, q) => q.db - p.db).slice(0, 3) };
  });
  return out;
}

const n1 = (v) => v.toFixed(1), share = (n, of) => { const p = (100 * n) / of; return n === of ? '100%' : p < 1 ? 'under 1%' : `${Math.min(99, Math.round(p))}%`; };
const words = (m) => String(m).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]/g, ' ').toLowerCase();

// Plain sentences for the panel. Facts from the model only: no advice, and no cause named beyond the losses.
export function diagnosisText(d, req, shortId = (id) => id) {
  if (!d) return [];
  const out = [], S = d.shortfall, gap = (g, u) => (g ? `, short by ${n1(g.median)} ${u} typically and ${n1(g.worst)} ${u} at worst` : '');
  if (d.passed === d.cells) out.push('Meets all four requirements everywhere.');
  if (d.miss.primary) out.push(`Primary signal is under ${req.primary} dBm on ${share(d.miss.primary, d.cells)} of the room${gap(S.primary, 'dB')}.`);
  if (d.miss.secondary) out.push(`Backup signal is under ${req.secondary} dBm on ${share(d.miss.secondary, d.cells)}${gap(S.secondary, 'dB')}.`);
  if (d.miss.snr) out.push(`SNR is under ${req.snr} dB on ${share(d.miss.snr, d.cells)}${gap(S.snr, 'dB')}.`);
  if (d.miss.cochannel) out.push(`More than ${req.maxCochannel} other APs share the serving channel on ${share(d.miss.cochannel, d.cells)}.`);
  if (!d.servers.length) out.push('No AP serves this room on this band.');
  for (const l of d.links) {
    const L = l.lossDb, parts = [`${n1(L.rest)} dB distance and antenna`];
    if (l.wallCount) parts.push(`${n1(L.walls)} dB in ${l.wallCount} ${l.wallCount === 1 ? 'wall' : 'walls'}`);
    if (l.floorCount) parts.push(`${n1(L.floors)} dB in ${l.floorCount} ${l.floorCount === 1 ? 'floor' : 'floors'}`);
    const w = l.worstWalls.length ? ` Heaviest: ${l.worstWalls.map((x) => `${words(x.material)} ${n1(x.db)} dB`).join(', ')}.` : '';
    out.push(`${l.kind === 'serving' ? 'Serving' : 'Backup'} ${shortId(l.id)}${l.room && l.room !== d.name ? ` (${l.room})` : ''}: ${n1(l.dbm)} dBm at the marked point, ${n1(l.distanceM)} m away. Path loss: ${parts.join(', ')}.${w}`);
  }
  if (d.links.length === 1) out.push('No second AP is available as a backup.');
  return out;
}
