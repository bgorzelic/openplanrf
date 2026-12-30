import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { furnitureFor, plannerChannels, plannerAtWidth, compareReading, readingStats, unwrapDesign } from '../src/glasses-core.js';
import { createProject } from '../src/projects.js';
import { heatmap, floorsOf } from '../src/heatmap.js';

const demo = JSON.parse(readFileSync(new URL('../model.json', import.meta.url)));

test('furniture follows the archetype, and the room name where the archetype is generic', () => {
  const f = (archetype, name = 'Room') => furnitureFor({ archetype, name });
  assert.equal(f('gym'), 'court'); assert.equal(f('auditorium'), 'seats'); assert.equal(f('classroom'), 'desks'); assert.equal(f('library'), 'shelves');
  assert.equal(f('ward', 'Patient room 12'), 'beds'); assert.equal(f('office', 'Guest room 204'), 'beds');
  assert.equal(f('cafeteria'), 'tables'); assert.equal(f('cafeteria', 'Emergency waiting'), 'benches');
  assert.equal(f('other', 'Server hall 1'), 'racks'); assert.equal(f('office', 'NOC'), 'office');
  for (const empty of ['corridor', 'shaft', 'parking', 'other']) assert.equal(f(empty), 'none', empty);
  assert.equal(furnitureFor(null), 'none');
});

test('every scenario room gets a known furniture kind', () => {
  const kinds = new Set(['court', 'seats', 'desks', 'shelves', 'tables', 'beds', 'racks', 'office', 'crates', 'benches', 'none']);
  for (const scenario of ['school', 'office', 'hospital', 'hotel', 'data-center', 'mall']) {
    const m = createProject({ name: 't', scenario, floors: 2 }).model;
    for (const r of m.rooms) assert.ok(kinds.has(furnitureFor(r)), `${scenario} ${r.name}`);
  }
  const hosp = createProject({ name: 't', scenario: 'hospital', floors: 2 }).model;
  assert.ok(hosp.rooms.filter((r) => furnitureFor(r) === 'beds').length > 5, 'patient rooms get beds');
});

test('planner channels: every AP has a 5 and 6 GHz channel, about a third keep 2.4', () => {
  const aps = demo.devices.filter((d) => d.type === 'ap'), p = plannerChannels(demo);
  assert.equal(p.ch['5'].size, aps.length); assert.equal(p.ch['6'].size, aps.length);
  assert.ok(p.ch['2.4'].size > 0 && p.ch['2.4'].size < aps.length);
  assert.equal(p.widths['5'], 20); assert.equal(p.widths['6'], 40);
  for (const c of p.ch['2.4'].values()) assert.ok([1, 6, 11].includes(c));
});

test('planner at another 6 GHz width, and null where it has no channel table', () => {
  const at80 = plannerAtWidth(demo, 80); assert.ok(at80 && at80.size > 0);
  assert.equal(plannerAtWidth(demo, 7), null);
});

test('a reading is compared with the prediction in its own cell', () => {
  const f = floorsOf(demo)[0], res = heatmap(demo, undefined, f), ap = demo.devices.find((d) => d.type === 'ap' && d.campus === f.campus && d.building === f.building && d.floor === f.floor);
  const c = compareReading(res, '5', ap.pos[0], ap.pos[2], -50);
  assert.ok(c && Number.isFinite(c.predicted)); assert.equal(c.delta, -50 - c.predicted);
  assert.equal(compareReading(res, '5', -9999, -9999, -50), null);
  assert.equal(compareReading(res, '5', ap.pos[0], ap.pos[2], NaN), null);
});

test('reading statistics', () => {
  assert.deepEqual(readingStats([]), { n: 0, mean: null, rms: null });
  assert.deepEqual(readingStats([-3, 3, NaN]), { n: 2, mean: 0, rms: 3 });
  assert.deepEqual(readingStats([-4, -6]), { n: 2, mean: -5, rms: 5.1 });
});

test('unwrapping a design file', () => {
  assert.equal(unwrapDesign(demo).model, demo);
  assert.equal(unwrapDesign({ name: 'Lab', model: demo }).name, 'Lab');
  const store = { projects: [{ id: 'p-a', name: 'A', model: demo }, { id: 'p-b', name: 'B', model: demo }, { id: 'p-c', name: 'C' }] };
  assert.equal(unwrapDesign(store, 'p-b').name, 'B'); assert.equal(unwrapDesign(store, 'A').name, 'A');
  assert.throws(() => unwrapDesign(store), /name one with --project/); assert.throws(() => unwrapDesign(store, 'C'), /no project/);
  assert.throws(() => unwrapDesign({ hello: 1 }), /not a design/);
});
