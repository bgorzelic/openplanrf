import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { heatmap, floorsOf, cellAt, colorize, legend, legendHtml, LAYERS, BANDS } from '../src/heatmap.js';
import { rfReport, DEFAULT_RF } from '../../engine/src/rf.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const load = (f) => JSON.parse(readFileSync(join(root, f), 'utf8'));
const m = load('model.json'), demo = load('model.json'), rep = rfReport(m, DEFAULT_RF), floors = floorsOf(m);
const all = floors.map((f) => heatmap(m, DEFAULT_RF, f, { report: rep }));
const insideCells = (r) => { const o = []; for (let c = 0; c < r.nc; c++) if (r.room[c] >= 0) o.push(c); return o; };

test('floors come from the room boxes: eight for the demo campus', () => { assert.equal(floors.length, 8); assert.equal(floorsOf(demo).length, 8); });
test('grid covers the footprint: every room box is inside the grid and every 1 m of room area is a modelled cell', () => {
  for (const r of all) {
    const rooms = m.rooms.filter((x) => x.campus === r.floor.campus && x.building === r.floor.building && x.floor === r.floor.floor);
    for (const x of rooms) { const [x0, , z0, w, , d] = x.box; assert.ok(x0 >= r.x0 && z0 >= r.z0 && x0 + w <= r.x0 + r.nx * r.cell + 1e-9 && z0 + d <= r.z0 + r.nz * r.cell + 1e-9, x.name); assert.ok(cellAt(r, x0 + w / 2, z0 + d / 2) >= 0, x.name); }
    assert.equal(insideCells(r).length, rooms.reduce((s, x) => s + x.box[3] * x.box[5], 0), r.floor.key);
  }
});
test('a polygon room excludes heatmap cells in the unused part of its bounding box', () => {
  const room = { campus: 'N', building: 'A', floor: 1, name: 'L room', archetype: 'other', box: [0, 0, 0, 4, 4, 4], polygon: [[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]] };
  const model = { rooms: [room], devices: [{ id: 'AP-L', type: 'ap', campus: 'N', building: 'A', floor: 1, room: room.name, archetype: 'other', pos: [1, 3, 1], group: 'A' }] };
  const r = heatmap(model, DEFAULT_RF, floorsOf(model)[0], { bands: ['5'] });
  assert.ok(cellAt(r, 1.5, 3.5) >= 0);
  assert.ok(cellAt(r, 3.5, 1.5) >= 0);
  assert.equal(cellAt(r, 3.5, 3.5), -1);
});
test('RSSI of an AP peaks in the cell under it', () => {
  for (const r of all) for (const a of r.aps.filter((x) => x.here)) {
    const L = r.bands['5'].levels, nc = r.nc; let best = -1, v = -Infinity;
    for (const c of insideCells(r)) if (L[a.j * nc + c] > v) { v = L[a.j * nc + c]; best = c; }
    const cx = r.x0 + ((best % r.nx) + 0.5) * r.cell, cz = r.z0 + (Math.floor(best / r.nx) + 0.5) * r.cell;
    assert.ok(Math.hypot(cx - a.x, cz - a.z) <= 0.75, `${a.id} peak ${cx},${cz}`);
  }
});
test('RSSI falls with distance in free space (one open room, no walls)', () => {
  const room = { campus: 'N', building: 'A', floor: 1, name: 'Hall', archetype: 'classroom', box: [0, 0, 0, 80, 4, 4] };
  const free = { campuses: { N: { name: 'X', buildings: { A: { name: 'Hall', pos: [0, 0], floor_h: 4, floors: 1 } } } }, rooms: [room], devices: [{ id: 'AP-1', type: 'ap', campus: 'N', building: 'A', floor: 1, room: 'Hall', archetype: 'classroom', pos: [0.5, 3, 2], group: 'A' }] };
  const r = heatmap(free, DEFAULT_RF, floorsOf(free)[0], { bands: ['5'] }), p = r.bands['5'].primary;
  for (let i = 2; i < r.nx; i++) assert.ok(p[2 * r.nx + i] < p[2 * r.nx + i - 1], `x=${i}`);
});
test('SINR never exceeds SNR, on every band and every floor', () => {
  for (const r of all) for (const b of BANDS) { const B = r.bands[b]; for (const c of insideCells(r)) assert.ok(B.sinr[c] <= B.snr[c] + 1e-6, `${r.floor.key} ${b} ${c}`); }
});
test('co-channel overlap is zero when every AP has its own channel', () => {
  const aps = m.devices.filter((d) => d.type === 'ap'), own = new Map(aps.map((a, i) => [a.id, 36 + 8 * i]));
  for (const f of floors) { const r = heatmap(m, DEFAULT_RF, f, { report: rep, bands: ['5'], channels: { 5: own } }); for (const c of insideCells(r)) assert.equal(r.bands['5'].cochannel[c], 0); }
});
test('percent-of-area stats are within 0 to 100, and all-requirements never beats any single one', () => {
  for (const r of all) for (const b of BANDS) { const p = r.bands[b].stats.pct; for (const v of Object.values(p)) assert.ok(v >= 0 && v <= 100); for (const k of ['primary', 'secondary', 'snr', 'cochannel']) assert.ok(p.all <= p[k] + 1e-9); }
});
test('channel layer is the best server channel, and 5 GHz channels match the RF engine', () => {
  const rows = new Map(rep.rows.map((x) => [x.id, x.channel]));
  for (const r of all) for (const b of BANDS) { const B = r.bands[b]; for (const c of insideCells(r)) assert.equal(B.channel[c], B.ch[B.best[c]]); }
  for (const r of all) r.aps.forEach((a) => assert.equal(r.bands['5'].ch[a.j], rows.get(a.id)));
});
test('the grid follows the RF settings: heavier walls lower the mean secondary signal and never raise a primary', () => {
  const f = floors[0], s = { ...DEFAULT_RF, wallDb: 10 }, a = heatmap(m, DEFAULT_RF, f, { report: rep, bands: ['5'] }).bands['5'], b = heatmap(m, s, f, { report: rfReport(m, s), bands: ['5'] }).bands['5'];
  const r = all[0], cs = insideCells(r), mean = (B) => cs.reduce((x, c) => x + B.secondary[c], 0) / cs.length;
  assert.ok(mean(b) < mean(a) - 1); for (const c of cs) assert.ok(b.primary[c] <= a.primary[c] + 1e-6);
});
test('every layer colours every modelled cell and has a legend with a title', () => {
  const r = all[0];
  for (const l of LAYERS) { const { px } = colorize(r, '5', l.id); for (const c of insideCells(r)) assert.equal(px[c * 4 + 3], 255, `${l.id} ${c}`); const lg = legend(r, '5', l.id); assert.ok(lg.title.length > 5); assert.ok(!/undefined|NaN/.test(legendHtml(lg)), l.id); }
});
// Median of three complete runs, each on a fresh copy of the model. Module-level caches may still warm across runs, so this is not a strict cold start.
// 1 s on a developer machine; shared CI runners are slower, so they get 4 s. A real regression is far larger than either.
test('performance: all floors and bands of the demo model, median of 3 fresh runs, under 1 s (4 s on CI)', () => {
  const runs = [];
  for (let i = 0; i < 3; i++) {
    const c = structuredClone(m), t = performance.now(), r = rfReport(c, DEFAULT_RF);
    for (const f of floorsOf(c)) heatmap(c, DEFAULT_RF, f, { report: r });
    runs.push(performance.now() - t);
  }
  const ms = [...runs].sort((a, b) => a - b)[1]; const budget = process.env.CI ? 4000 : 1000;
  assert.ok(ms < budget, `median ${ms.toFixed(0)} ms of ${budget} (runs ${runs.map((x) => x.toFixed(0)).join(', ')} ms)`);
});
