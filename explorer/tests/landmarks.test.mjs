import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SCENARIOS, createProject, scenarioPlan } from '../src/projects.js';
import { MASONRY, isOutdoorRoom } from '../src/building.js';
import { siteCoverage } from '../src/coverage.js';
import { runRules } from '../src/rules.js';
import { isLandmark, LAND, buildLand, buildLandmark } from '../src/period.js';

const REAL = SCENARIOS.filter((s) => s.real), model = (id) => createProject({ name: 'x', scenario: id, floors: 1, now: 1, id: 'p' }).model;
const building = (m) => Object.values(Object.values(m.campuses)[0].buildings)[0];

test('the famous buildings keep their own number of floors, whatever is asked for', () => {
  assert.deepEqual(REAL.map((s) => s.id), ['white-house', 'independence-hall', 'iolani-palace', 'ballpark']);
  for (const s of REAL) for (const n of [1, 9]) assert.equal(scenarioPlan(s.id, n).floors, s.floors, s.id);
});
test('each one says that its Wi-Fi is invented, and its equipment rooms say it too', () => {
  for (const s of REAL) { assert.match(s.blurb, /The Wi-Fi is invented\.$/); const it = model(s.id).rooms.filter((r) => /IT room/.test(r.name)); assert.ok(it.length, s.id); assert.ok(it.every((r) => /\(invented\)/.test(r.name)), s.id); }
  assert.match(REAL[0].blurb, /approximate, not a survey/);
});
test('each one passes every design rule and covers at least 98% of its floor area', () => {
  for (const s of REAL) { const m = model(s.id); assert.deepEqual(runRules(m).filter((r) => r.status === 'fail' || r.status === 'warn').map((r) => r.detail), [], s.id); assert.ok(siteCoverage(m).pct >= 98, s.id); }
});
test('inside walls are brick, and a veranda is open to the air with a brick wall behind it', () => {
  const m = model('iolani-palace'), f = m.walls.filter((w) => w.floor === 2), hall = m.rooms.find((r) => r.name === 'Front lanai 2').box, on = (w, z) => w.a[1] === w.b[1] && Math.abs(w.a[1] - z) < 0.05 && Math.min(w.a[0], w.b[0]) < hall[0] + hall[3] - 0.05 && Math.max(w.a[0], w.b[0]) > hall[0] + 0.05;
  assert.ok(f.some((w) => !w.ext && Object.entries(MASONRY).every(([k, v]) => typeof v === 'object' || w[k] === v)), 'brick inside'); assert.ok(f.some((w) => on(w, hall[2])), 'a wall behind the veranda'); assert.ok(!f.some((w) => on(w, hall[2] + hall[5])), 'none in front of it');
  assert.ok(!isOutdoorRoom(m.rooms.find((r) => r.name === 'Front lanai 2')), 'a veranda counts as part of the building');
});
test('every famous building has a drawing of its own, made of finite shapes', () => {
  for (const s of REAL.filter((q) => q.id !== 'ballpark')) { // the ballpark is drawn by scene3d.js; ballpark.test.mjs covers it
    const look = building(model(s.id)).look, floors = Array.from({ length: s.floors }, () => ({ shell: new THREE.Group(), cut: new THREE.Group() })), land = new THREE.Group(); assert.ok(isLandmark(look), s.id);
    buildLandmark(floors, 'light', look.landmark, scenarioPlan(s.id, s.floors).floorHeight); buildLand(land, 'light', look.landmark); const box = new THREE.Box3(); let n = 0;
    for (const g of floors) g.shell.traverse((o) => { if (!o.isMesh) return; n++; assert.ok(o.geometry.attributes.position.array.every(Number.isFinite), s.id); if (o.isInstancedMesh) { assert.ok(o.instanceMatrix.array.every(Number.isFinite), s.id); o.computeBoundingBox(); box.union(o.boundingBox); } });
    assert.ok(n > 3, s.id); assert.ok(box.max.y > 15 && box.max.y <= LAND[look.landmark].top + 45, `${s.id}: ${box.max.y}`);
  }
  assert.ok(!isLandmark({}) && !isLandmark(undefined));
});
