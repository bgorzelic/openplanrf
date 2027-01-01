import { pointInRoom } from '../../engine/src/rf.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SAMPLES, SAMPLE_VERSION, SCENARIOS, createProject, demoProject, emptyStore, updateSamples, upsertProject } from '../src/projects.js';
import { cutOpenings, fixtureFor, isOutdoorRoom, roomMarks } from '../src/building.js';
import { layoutFor } from '../src/layouts.js';
import { runRules } from '../src/rules.js';
import { siteCoverage } from '../src/coverage.js';
import { apLevels, DEFAULT_RF } from '../../engine/src/rf.mjs';

const demo = JSON.parse(readFileSync(new URL('../model.json', import.meta.url), 'utf8'));
const make = (scenario, floors) => createProject({ name: scenario, scenario, floors, now: 1, id: scenario }).model;
const ground = Object.fromEntries(SCENARIOS.filter((s) => s.id !== 'blank').map((s) => [s.id, make(s.id, Math.min(2, s.maxFloors ?? 2))]));
ground.demo = demo;

// ---------- layouts ----------
test('rooms on a floor never overlap, in any template or the demo', () => {
  for (const [id, m] of Object.entries(ground)) for (const [i, a] of m.rooms.entries()) for (const b of m.rooms.slice(i + 1)) {
    if (a.campus !== b.campus || a.floor !== b.floor) continue;
    const [ax, , az, aw, , ad] = a.box, [bx, , bz, bw, , bd] = b.box, w = Math.min(ax + aw, bx + bw) - Math.max(ax, bx), d = Math.min(az + ad, bz + bd) - Math.max(az, bz);
    if (w >= 0.01 && d >= 0.01 && (a.polygon || b.polygon)) { // slanted rooms: their boxes may overlap, their floors may not
      const spot = [[-0.005, -0.005], [0.005, -0.005], [0.005, 0.005], [-0.005, 0.005]]; // 1 cm across, so a point on the line two rooms share is not an overlap
      const x0 = Math.max(ax, bx), z0 = Math.max(az, bz); for (let u = 0.1; u < w; u += 0.5) for (let v = 0.1; v < d; v += 0.5) assert.ok(!spot.every(([i, j]) => pointInRoom(a, x0 + u + i, z0 + v + j) && pointInRoom(b, x0 + u + i, z0 + v + j)), `${id}: ${a.name} and ${b.name} overlap at ${x0 + u}, ${z0 + v}`);
      continue;
    }
    assert.ok(w < 0.01 || d < 0.01, `${id}: ${a.name} and ${b.name} overlap by ${w.toFixed(2)} x ${d.toFixed(2)} m`);
  }
});
test('every indoor room has a way in, except where it is open to its neighbour', () => {
  for (const [id, m] of Object.entries(ground)) for (const r of m.rooms.filter((q) => !isOutdoorRoom(q))) {
    const [x, , z, w, , d] = r.box, on = (p) => p[0] > x - 0.01 && p[0] < x + w + 0.01 && p[1] > z - 0.01 && p[1] < z + d + 0.01, here = (q) => q.campus === r.campus && q.building === r.building && q.floor === r.floor;
    const door = m.doors.some((q) => here(q) && on(q.a) && on(q.b)); if (door) continue;
    const walled = m.walls.filter((q) => here(q)).reduce((t, q) => { const v = Math.abs(q.a[0] - q.b[0]) < 0.01; if (v ? Math.abs(q.a[0] - x) > 0.01 && Math.abs(q.a[0] - x - w) > 0.01 : Math.abs(q.a[1] - z) > 0.01 && Math.abs(q.a[1] - z - d) > 0.01) return t; return t + (v ? Math.max(0, Math.min(q.b[1], z + d) - Math.max(q.a[1], z)) : Math.max(0, Math.min(q.b[0], x + w) - Math.max(q.a[0], x))); }, 0);
    assert.ok(walled < 2 * (w + d) - 1, `${id}: ${r.name} (floor ${r.floor}) is sealed`);
  }
});
test('doors sit in walls, and cutting them leaves the rest of the wall', () => {
  const len = (l) => l.reduce((t, w) => t + Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]), 0);
  for (const [id, m] of Object.entries(ground)) for (const k of new Set(m.walls.map((w) => `${w.campus}|${w.building}|${w.floor}`))) {
    const at = (x) => `${x.campus}|${x.building}|${x.floor}` === k, walls = m.walls.filter(at), doors = m.doors.filter(at);
    assert.ok(Math.abs(len(walls) - len(doors) - len(cutOpenings(walls, doors))) < 0.05, `${id} ${k}`);
  }
});
test('layout hints are used up: a stored project holds no open, shield or hall flags', () => {
  for (const [id, m] of Object.entries(ground)) for (const r of m.rooms) for (const k of ['open', 'shield', 'hall', 'door']) assert.equal(r[k], undefined, `${id}: ${r.name}.${k}`);
});
test('what stands in a room stays inside it, in either orientation', () => {
  for (const [id, m] of Object.entries(ground)) for (const r of m.rooms) { const [x, , z, w, , d] = r.box;
    for (const k of roomMarks(r)) for (const [px, pz] of k.box ? [[k.box[0], k.box[1]], [k.box[0] + k.box[2], k.box[1] + k.box[3]]] : k.line) assert.ok(px > x - 0.4 && px < x + w + 0.4 && pz > z - 0.4 && pz < z + d + 0.4, `${id}: ${r.name} (${r.fixture}) mark at ${px.toFixed(1)}, ${pz.toFixed(1)}`); }
});
test('a gym gets a court with bleachers, an auditorium gets a stage and rows of seats', () => {
  const by = (n) => demo.rooms.find((r) => r.name === n), gym = roomMarks(by('Gym')), hall = roomMarks(by('Auditorium'));
  assert.equal(by('Gym').fixture, 'court'); assert.ok(gym.filter((m) => m.line).length >= 10 && gym.filter((m) => m.box).length >= 8);
  assert.equal(by('Auditorium').fixture, 'seats'); assert.equal(hall.filter((m) => m.box).length, 1); assert.ok(hall.filter((m) => m.line).length >= 24);
  assert.equal(fixtureFor({ name: 'Anything', archetype: 'unknown' }), 'none');
});

// ---------- designs ----------
test('the demo and the three samples pass every check and cover at least 98% of the site', () => {
  for (const id of ['demo', ...SAMPLES.map((s) => s[2])]) {
    const m = id === 'demo' ? demo : make(id, 1), bad = runRules(m).filter((r) => r.status === 'warn' || r.status === 'fail'); assert.deepEqual(bad.map((r) => `${r.id}: ${r.detail}`), [], id);
    const c = siteCoverage(m); assert.ok(c.pct >= 98, `${id}: ${c.pct.toFixed(1)}%`);
  }
});
test('hand-placed APs name a room that exists on their floor', () => {
  for (const s of SCENARIOS) { const n = Math.min(3, s.maxFloors ?? 3), L = layoutFor(s.id, n); for (const a of L.aps ?? []) assert.ok(L.rooms.some((r) => r.floor === (a.floor ?? 1) && r.name === a.room), `${s.id}: ${a.room}`); }
});
test('a generated wall is not charged twice on an outdoor path, and a drawn one still counts', () => {
  const ap = (id, x) => ({ id, type: 'ap', campus: 'N', building: 'A', floor: 1, outdoor: true, archetype: 'parking', pos: [x, 6, 0] }), aps = [ap('a', 0), ap('b', 20)], wall = { campus: 'N', floor: 1, a: [10, -5], b: [10, 5], db5: 9 }, lvl = (walls) => apLevels(aps, DEFAULT_RF, { rooms: [], walls })[0][1];
  assert.equal(lvl([{ ...wall, boundary: true }]), lvl([])); assert.ok(Math.abs(lvl([]) - lvl([wall]) - 9) < 1e-9);
});

// ---------- samples already saved in a browser ----------
const [ID, NAME, SCENARIO] = SAMPLES[0];
const saved = (over = {}) => { const model = { rooms: [{ name: 'Old gym' }], devices: [] }; return { id: ID, name: NAME, scenario: SCENARIO, floors: 1, example: true, createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', model, baseline: structuredClone(model), ...over }; };
const old = (...projects) => ({ ...emptyStore(), examplesSeeded: true, projects });
const find = (s, id) => s.projects.find((p) => p.id === id);
test('first visit: all samples are added once', () => {
  const s = emptyStore(); upsertProject(s, demoProject(null, 1));
  assert.equal(updateSamples(s, { firstRun: true, now: 1 }), true); assert.deepEqual(s.projects.map((p) => p.id).sort(), ['demo', ...SAMPLES.map((x) => x[0])].sort());
  const again = JSON.stringify(s); assert.equal(updateSamples(s, { now: 2 }), false); assert.equal(JSON.stringify(s), again);
});
test('an untouched sample is swapped for the new version, keeping its name', () => {
  const s = old(saved({ name: 'My school' })); updateSamples(s, { now: Date.parse('2026-12-22') }); const p = find(s, ID);
  assert.equal(p.name, 'My school'); assert.equal(p.createdAt, '2026-11-01T00:00:00.000Z'); assert.equal(p.example, true); assert.ok(p.model.rooms.length > 10); assert.equal(s.projects.length, 1, 'the two deleted samples stay deleted');
});
test('an edited sample is left exactly as it is, with the new version beside it', () => {
  const edited = saved(); edited.model.devices.push({ id: 'mine' });
  const side = (k) => (k === `openplan.calibration.${ID}` ? '{"readings":[1]}' : null);
  for (const [p, get, why] of [[edited, () => null, 'moved an AP'], [saved({ baseline: undefined }), () => null, 'no baseline to compare with'], [saved(), side, 'calibration readings beside it']]) {
    const s = old(structuredClone(p)), before = JSON.stringify(find(s, ID)); updateSamples(s, { get, now: 5 });
    assert.equal(JSON.stringify(find(s, ID)), before, why); const next = find(s, `${ID}-v${SAMPLE_VERSION}`); assert.match(next.name, /new version/); assert.ok(next.model.rooms.length > 10);
    const n = s.projects.length; updateSamples(s, { get, now: 6 }); assert.equal(s.projects.length, n, 'added once');
  }
});
test('the open sample waits until it is closed', () => {
  const s = old(saved()), before = JSON.stringify(find(s, ID)); updateSamples(s, { openId: ID, now: 5 }); assert.equal(JSON.stringify(find(s, ID)), before);
  updateSamples(s, { now: 6 }); assert.ok(find(s, ID).model.rooms.length > 10);
});
test('an edited demo campus is kept and the new one is added; an untouched one needs nothing', () => {
  const s = old({ ...demoProject(null, 1), model: { rooms: [], devices: [] } }); updateSamples(s, { now: 5 }); assert.deepEqual(find(s, 'demo').model, { rooms: [], devices: [] }); assert.equal(find(s, `demo-v${SAMPLE_VERSION}`).model, null);
  const t = old(demoProject(null, 1)); updateSamples(t, { now: 5 }); assert.deepEqual(t.projects.map((p) => p.id), ['demo']);
});
