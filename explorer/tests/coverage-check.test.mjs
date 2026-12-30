import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runRules } from '../src/rules.js';
import { primaryCoverage } from '../src/coverage-check.js';
import { heatmap, floorsOf, DEFAULT_REQ } from '../src/heatmap.js';
import { DEFAULT_RF } from '../../engine/src/rf.mjs';
import { SCENARIOS, scenarioPlan, buildModel, createProject } from '../src/projects.js';

const demo = () => JSON.parse(readFileSync(new URL('../model.json', import.meta.url), 'utf8'));
const build = (id, floors = SCENARIOS.find((s) => s.id === id).floors) => buildModel(scenarioPlan(id, floors));
const rule = (m) => runRules(m).find((r) => r.id === 'coverage');

// Room by room against the Plan view's own primary layer. The stub report skips the channel plan, which the best AP's level does not depend on.
function agrees(m, name, rf = DEFAULT_RF) {
  const got = new Map(primaryCoverage(m, { target: DEFAULT_REQ.primary, rf }).map((f) => [f.key, f])), report = { rows: m.devices.filter((d) => d.type === 'ap').map((d) => ({ id: d.id, channel: 36, duty: 0 })) };
  for (const f of floorsOf(m)) {
    const h = heatmap(m, rf, f, { bands: ['5'], report }), P = h.bands['5'].primary, want = new Map();
    for (let c = 0; c < h.nc; c++) { if (h.room[c] < 0) continue; const k = h.rooms[h.room[c]].name, t = want.get(k) ?? want.set(k, [0, 0]).get(k); t[0]++; if (P[c] >= DEFAULT_REQ.primary) t[1]++; }
    assert.deepEqual(got.get(f.key).rooms.map((r) => [r.name, r.cells, r.ok]), got.get(f.key).rooms.map((r) => [r.name, ...want.get(r.name)]), `${name} ${f.key}`);
    assert.equal(got.get(f.key).rooms.length, want.size);
    assert.ok(Math.abs(got.get(f.key).pct - h.bands['5'].stats.pct.primary) < 1e-9, `${name} ${f.key}`);
  }
}
test('coverage matches the Plan view: indoor, mixed outdoor and multi-floor designs', () => {
  agrees(demo(), 'demo'); agrees(build('distribution-yard'), 'yard'); agrees(build('hospital', 2), 'hospital'); agrees(build('hotel', 3), 'hotel');
});
test('coverage matches the Plan view with drawn walls and a directional antenna', () => {
  const m = build('distribution-yard');
  m.walls = [{ campus: 'N', building: 'A', floor: 1, a: [14, 6], b: [14, 30], material: 'concrete', db5: 12 }];
  const ap = m.devices.find((d) => d.type === 'ap' && d.outdoor); ap.antenna = { type: 'directional', hBeamDeg: 30, vBeamDeg: 30, gainDbi: 17, fbDb: 30, slaDb: 30, azimuthDeg: 180, tiltDeg: 5 };
  agrees(m, 'walls + directional');
});

test('coverage matches the Plan view under other RF settings: power, signal offset, losses, 3D paths, calibration', () => {
  for (const [n, rf] of [['lab', { power: 3, rssi: DEFAULT_RF.rssi - 4, wallDb: 6, floorDb: 18, paths: '3d' }], ['calibrated', { pathN: { 5: 2.6 }, levelOff: { 5: -5 }, wallScale: 1.4 }]])
    for (const id of ['distribution-yard', 'hospital']) agrees(build(id, id === 'hospital' ? 2 : 1), `${id} ${n}`, { ...DEFAULT_RF, ...rf });
});

// The yard's racking hall with its APs taken out: a large room nobody covers.
const bareHall = () => { const m = build('distribution-yard'), gone = new Set(m.devices.filter((d) => d.type === 'ap' && d.room === 'Racking hall').map((d) => d.id)); return { ...m, devices: m.devices.filter((d) => !gone.has(d.id)), links: m.links.filter((l) => !gone.has(l.a)) }; };
test('an uncovered hall is flagged as a warning, which does not block a push', () => {
  const r = rule(bareHall());
  assert.equal(r.status, 'warn'); assert.ok(r.offenders.includes('room:N-A-1 Racking hall'), r.offenders.join()); assert.match(r.detail, /Racking hall \(floor 1\) \d+% covered/);
});
test('putting the APs back clears the warning, so the answer follows edits', () => {
  assert.equal(rule(bareHall()).status, 'warn'); assert.equal(rule(build('distribution-yard')).status, 'pass');
});
test('well-covered designs pass; a design without APs has nothing to judge', () => {
  for (const m of [demo(), build('school'), build('office'), build('clinic-campus'), build('distribution-yard'), build('school-grounds')]) assert.equal(rule(m).status, 'pass');
  assert.equal(rule(createProject({ name: 'Empty', scenario: 'blank', now: 0 }, null).model).status, 'info');
});

test('formal coverage follows active RF power, primary threshold, and labels the scenario', () => {
  const m = build('clinic-campus');
  assert.equal(rule(m).status, 'pass');
  const active = runRules(m, { rf: { ...DEFAULT_RF, power: -25 }, primary: -60, clientH: 1.5, scenario: 'Low power test' }).find((r) => r.id === 'coverage');
  assert.equal(active.status, 'warn');
  assert.match(active.title, /-60 dBm/);
  assert.match(active.detail, /Low power test/);
  assert.match(active.detail, /1.5 m/);
  assert.match(rule(m).detail, /default RF settings/);
});

test('primary coverage cache ignores RF fields that cannot change primary signal', () => {
  const m = build('clinic-campus'), target = DEFAULT_REQ.primary;
  const baseline = primaryCoverage(m, { target });
  assert.equal(primaryCoverage(m, { target, rf: { ...DEFAULT_RF, noiseRise: 5, width: 40 } }), baseline);
  assert.notEqual(primaryCoverage(m, { target, rf: { ...DEFAULT_RF, power: -20 } }), baseline);
  assert.notEqual(primaryCoverage(m, { target, clientH: 1.5 }), baseline);
});
