import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roofCells, runsOf, siteLayout, frontFor } from '../src/outside.js';
import { SCENARIOS, createProject } from '../src/projects.js';
import { isOutdoorRoom } from '../src/building.js';
import { coarse } from '../src/scene3d.js';

const model = (id, floors) => createProject({ name: 'x', scenario: id, floors, now: 1, id: 'p' }).model;
const area = (rs) => rs.reduce((s, r) => s + r.box[3] * r.box[5], 0);

test('every roof covers exactly the rooms with nothing above them', () => {
  const m = model('hospital-campus', 5); let roof = 0;
  for (let f = 1; f <= 5; f++) { const on = (n) => m.rooms.filter((r) => r.floor === n), { cells, edges } = roofCells(on(f), on(f + 1)); roof += cells.reduce((s, c) => s + (c[2] - c[0]) * (c[3] - c[1]), 0); assert.ok(edges.every((e) => e.every(Number.isFinite))); }
  assert.ok(Math.abs(roof - area(m.rooms.filter((r) => r.floor === 1 && !isOutdoorRoom(r)))) < 0.01, 'the roofs together match the ground floor');
});
test('outside walls join into runs as long as the walls they came from', () => {
  for (const id of ['hospital-campus', 'clinic-campus', 'school-grounds']) { const m = model(id, 1), ext = m.walls.filter((w) => w.ext && w.floor === 1), sum = (l) => l.reduce((s, x) => s + x, 0);
    assert.ok(Math.abs(sum(runsOf(ext).map((r) => (r.slant ? Math.hypot(r.slant.a[0] - r.slant.b[0], r.slant.a[1] - r.slant.b[1]) : r.hi - r.lo))) - sum(ext.map((w) => Math.hypot(w.a[0] - w.b[0], w.a[1] - w.b[1])))) < 0.2, id); }
});
test('no tree, driveway or lamp stands in a building, on any sample site', () => {
  for (const s of SCENARIOS) { const m = model(s.id, 1); if (!m.rooms.length) continue; const { trees, drives, lamps, road } = siteLayout(m.rooms), ins = m.rooms.filter((r) => r.floor === 1 && !isOutdoorRoom(r)), hit = (x, z) => ins.find((r) => x > r.box[0] && x < r.box[0] + r.box[3] && z > r.box[2] && z < r.box[2] + r.box[5]);
    for (const t of trees) { assert.ok(!hit(t.x, t.z), `${s.id}: ${t.kind} in ${hit(t.x, t.z)?.name}`); if (t.kind !== 'hedge') assert.ok(t.z < road[1] || t.z > road[3] || t.x < road[0] || t.x > road[2], `${s.id}: a tree on the road`); }
    for (const [x, z] of lamps) assert.ok(!hit(x, z), `${s.id}: lamp`); for (const d of drives) assert.ok(!hit((d[0] + d[2]) / 2, (d[1] + d[3]) / 2), `${s.id}: driveway`); }
});
test('closed rooms get closed fronts', () => { assert.equal(frontFor({ fixture: 'servers', archetype: 'mechanical' }), 'closed'); assert.equal(frontFor({ fixture: 'bed', archetype: 'ward' }), 'window'); assert.equal(frontFor({ fixture: 'seating', archetype: 'library' }), 'glass'); });
test('hospital switches stand in IT rooms on every floor', () => {
  const m = model('hospital-campus', 5); for (const d of m.devices.filter((q) => q.type === 'access-switch')) assert.ok(m.rooms.some((r) => r.floor === d.floor && /IT room/.test(r.name) && d.pos[0] >= r.box[0] && d.pos[0] <= r.box[0] + r.box[3] && d.pos[2] >= r.box[2] && d.pos[2] <= r.box[2] + r.box[5]), d.id);
});

test('drawing without a graphics card thins a heavy model but keeps its size and leaves light ones whole', () => {
  const N = 40, pos = [], idx = []; for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) pos.push(i / N, 0, j / N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i; idx.push(a, a + 1, a + N + 1, a + 1, a + N + 2, a + N + 1); }
  const n = pos.length / 3, normal = Int8Array.from({ length: n * 3 }, (_, i) => (i % 3 === 1 ? 127 : 0)), look = new Uint8Array(n * 2), out = coarse(Uint16Array.from(idx), pos, normal, look, 0.1);
  assert.ok(out.length > 0 && out.length < idx.length / 8, `${out.length} of ${idx.length}`);
  const xs = [...out].map((i) => pos[i * 3]); assert.ok(Math.min(...xs) <= 0.1 && Math.max(...xs) >= 0.9);
  const light = Uint16Array.from(idx.slice(0, 300)); assert.equal(coarse(light, pos, normal, look, 0.1), light);
});
