import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createProject, buildModel, scenarioPlan } from '../src/projects.js';
import { heatmap, floorsOf } from '../src/heatmap.js';
import { primaryCoverage } from '../src/coverage-check.js';
import { diagnoseRoom } from '../src/room-diagnosis.js';
import { roomMarks } from '../src/building.js';
import { standBlocks, groundLift } from '../src/stands.js';
import { setCrowd } from '../src/crowd-ui.js';
import { groundY, seatRows, roomClients, CROWD_DB } from '../../engine/src/seating.mjs';
import { pointInRoom, rfReport, DEFAULT_RF } from '../../engine/src/rf.mjs';

const m = buildModel(scenarioPlan('stadium', 1)), stands = m.rooms.filter((r) => r.seating), f = floorsOf(m)[0], view = (x, rf = DEFAULT_RF) => heatmap(x, rf, f, { bands: ['5'], cell: 2 });
const full = view(m), bare = setCrowd(m, 0);

test('the stands ring the pitch without overlapping each other or the pitch', () => {
  assert.equal(stands.length, 8); const flat = m.rooms.filter((r) => ['stadium', 'field'].includes(r.archetype));
  for (let x = 12.25; x < 152; x += 1.5) for (let z = 18.25; z < 118; z += 1.5) assert.ok(flat.filter((r) => pointInRoom(r, x, z)).length <= 1, `${x}, ${z}`);
});
test('where two stands meet, their rows meet at the same height', () => {
  for (const r of stands) for (const q of r.polygon) for (const o of stands) if (o !== r && o.polygon.some((p) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.05)) assert.ok(Math.abs(groundY(r, ...q) - groundY(o, ...q)) <= r.seating.riseM + 1e-9, `${r.name} and ${o.name}`);
});
test('the heatmap, the coverage check and the room panel all hold the phone at its row, and feel the crowd', () => {
  const none = view(bare), i = full.rooms.findIndex((r) => r.name === 'North stand'); let n = 0;
  for (let c = 0; c < full.nc; c++) if (full.room[c] === i) { n++; assert.ok(Math.abs(none.bands['5'].primary[c] - full.bands['5'].primary[c] - CROWD_DB) < 1e-3); }
  assert.ok(n > 50);
  const cov = primaryCoverage(m, { target: -60 })[0], hm = heatmap(m, DEFAULT_RF, f, { bands: ['5'], cell: 1 });
  for (const r of stands) { const k = hm.rooms.indexOf(r); let a = 0, ok = 0; for (let c = 0; c < hm.nc; c++) if (hm.room[c] === k) { a++; if (hm.bands['5'].primary[c] >= -60) ok++; } assert.ok(Math.abs(cov.rooms.find((q) => q.name === r.name).pct - (100 * ok) / a) < 0.01, r.name); }
  const d = diagnoseRoom(full, '5', i, m, DEFAULT_RF); assert.ok(d.links.length && d.links.every((l) => Number.isFinite(l.dbm)));
  for (const l of d.links) { const row = full.aps.findIndex((a) => a.id === l.id), eirp = l.dbm + l.lossDb.total, again = full.bands['5'].levels?.[row * full.nc + d.at.cell]; if (again != null) assert.ok(Math.abs(again - l.dbm) < 1e-3); assert.ok(eirp > 0 && eirp < 45); }
});
test('the seats set the load, and a stand keeps its seating when it is saved', () => {
  const p = createProject({ name: 's', scenario: 'stadium', floors: 1, now: 1, id: 's' }), again = JSON.parse(JSON.stringify(p.model)); assert.deepEqual(again.rooms.filter((r) => r.seating).map(roomClients), stands.map(roomClients));
  const seats = stands.reduce((n, r) => n + r.seating.seats, 0); assert.ok(seats > 10000 && seats < 15000, String(seats));
});
test('every access point in a stand is aimed at that stand', () => {
  const aps = m.devices.filter((d) => d.type === 'ap' && stands.some((r) => r.name === d.room)); assert.ok(aps.length >= 40);
  for (const a of aps) { const r = stands.find((q) => q.name === a.room), t = (a.antenna.azimuthDeg * Math.PI) / 180, dn = Math.tan((a.antenna.tiltDeg * Math.PI) / 180); let hit = false;
    for (let s = 0; s < 40 && !hit; s += 0.1) { const x = a.pos[0] + Math.cos(t) * s, z = a.pos[2] + Math.sin(t) * s; hit = pointInRoom(r, x, z) && Math.abs(a.pos[1] - dn * s - groundY(r, x, z) - 1) < 0.5; } assert.ok(hit, a.id); }
});
test('the plan draws the rows, and the 3D view one block per row at the height the prediction uses', () => {
  for (const r of stands) { const rows = seatRows(r), b = standBlocks(r); assert.equal(b.length, rows.length); assert.ok(roomMarks(r).filter((k) => k.line).length >= rows.length / 2);
    b.forEach(([x, z, w, d, y, h], i) => { assert.ok(Math.abs(y + h - rows[i].y) < 1e-9); assert.ok(pointInRoom(r, x, z)); assert.ok(w > 0 && Math.abs(d - r.seating.rowM) < 1e-9); }); }
});
test('a flat picture is lifted onto the stands and left alone everywhere else', () => {
  const lift = groundLift(m.rooms), r = stands[0], [x, , z, w, , d] = r.box; assert.ok(lift(x + w / 2, z + d / 2) > 1); assert.equal(lift(0, 0), 0); assert.equal(groundLift([m.rooms[0]]), null);
});
test('setting the crowd returns a new design on the same rooms, and a full house is the design as it was', () => {
  assert.equal(bare.crowd, 0); assert.equal(bare.rooms, m.rooms); assert.equal('crowd' in m, false); assert.deepEqual(setCrowd(bare, 1), m);
  assert.ok(rfReport(bare, DEFAULT_RF).summary && rfReport(m, DEFAULT_RF).summary);
});
test('stand antennas that cannot hear each other still get different channels, so a full house works in the RF report', () => {
  const ids = new Set(m.devices.filter((d) => d.mount === 'stand').map((d) => d.id)), rows = rfReport(m, DEFAULT_RF).rows.filter((r) => ids.has(r.id));
  assert.ok(new Set(rows.map((r) => r.channel)).size >= 8); assert.equal(rows.filter((r) => r.verdict === 'fail').length, 0);
});
test('a stand antenna sends about as strongly as the phones answer, inside the US limit for its gain', () => {
  for (const d of m.devices.filter((q) => q.mount === 'stand')) { assert.ok(Math.abs(d.ztp.radio['5'].tx - DEFAULT_RF.clientTx) <= 1); assert.ok(d.ztp.radio['5'].tx + d.antenna.gainDbi <= 30, `${d.id}: the limit on the channels with radar rules`); }
});
test('the back rows, almost under the antennas, are lit as well as the front ones', () => {
  const res = heatmap(m, DEFAULT_RF, f, { bands: ['5'], cell: 1 }), P = res.bands['5'].primary; let n = 0, ok = 0;
  for (let c = 0; c < res.nc; c++) if (res.rooms[res.room[c]]?.seating) { n++; if (P[c] >= -67) ok++; }
  assert.ok(ok / n > 0.98, `${((100 * ok) / n).toFixed(1)}% of the seats at -67 dBm with a full house`);
});
