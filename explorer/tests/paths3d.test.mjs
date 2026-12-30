// OpenplanRF 3D paths (engine/src/rf.mjs floorSpans): the straight 3D ray is split where it passes each slab, and each floor counts
// the walls it crosses on its own part of the ray. '3d' is the default; 'plan' keeps the old midpoint split.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apLevels, attachWalls, DEFAULT_RF, floorSpans, pathGeometry, pathLossDb, wallCount, PATH_MODES } from '../../engine/src/rf.mjs';

const pt = (x, y, z, floor) => ({ pos: [x, y, z], floor, campus: 'N' });
const near = (a, b) => Math.abs(a - b) < 1e-9;

test('paths default to 3d, and plan keeps the midpoint split', () => {
  assert.equal(DEFAULT_RF.paths, '3d'); assert.deepEqual(PATH_MODES, ['plan', '3d']);
  assert.deepEqual(floorSpans(pt(0, 1, 0, 1), pt(10, 7, 0, 2), []), [[1, 0, 0.5], [2, 0.5, 1]]);
});

test('3d paths split the ray where it meets the slab, from levels or from the room boxes', () => {
  const lv = Object.defineProperty([], '_levels', { value: [{ floor: 1, elevation_m: 0 }, { floor: 2, elevation_m: 4 }] });
  const s = floorSpans(pt(0, 1, 0, 1), pt(10, 7, 0, 2), lv, '3d'); // from 1 m to 7 m: the slab at 4 m is half way
  assert.equal(s.length, 2); assert.ok(near(s[0][2], 0.5) && near(s[1][1], 0.5));
  const low = floorSpans(pt(0, 3.5, 0, 1), pt(10, 4.5, 0, 2), lv, '3d'); // both ends near the slab: the split is where the ray meets it
  assert.ok(near(low[0][2], 0.5));
  const off = floorSpans(pt(0, 1, 0, 1), pt(10, 5, 0, 2), lv, '3d'); // 1 m to 5 m: slab at 4 m is three quarters of the way
  assert.ok(near(off[0][2], 0.75));
  const rooms = [{ campus: 'N', floor: 1, name: 'a', box: [0, 0, 0, 10, 4, 10] }, { campus: 'N', floor: 2, name: 'b', box: [0, 4, 0, 10, 4, 10] }];
  assert.ok(near(floorSpans(pt(0, 1, 0, 1), pt(10, 5, 0, 2), rooms, '3d')[0][2], 0.75));
});

test('3d paths count the walls of floors in between, which the plan split never sees', () => {
  // Three floors, 4 m each. One wall on floor 2 at x = 5, in the middle of a ray from floor 1 up to floor 3.
  const m = { rooms: [], walls: [{ floor: 2, campus: 'N', a: [5, -5], b: [5, 5], lossDb: { '5': 10, '2.4': 10, '6': 10 } }], levels: [1, 2, 3].map((f) => ({ floor: f, elevation_m: (f - 1) * 4 })) };
  attachWalls(m);
  const a = pt(0, 1, 0, 1), b = pt(10, 11, 0, 3);
  const plan = pathGeometry(a, b, m.rooms), three = pathGeometry(a, b, m.rooms, '3d');
  assert.equal(plan.segs.length, 0); assert.equal(three.segs.length, 1);
  assert.ok(near(pathLossDb(three, '5', DEFAULT_RF) - pathLossDb(plan, '5', DEFAULT_RF), 10));
  assert.equal(plan.floors, 2); assert.equal(three.floors, 2); // the per-floor loss is the same in both modes
});

test('3d paths count room-box walls on the part of the ray that is on that floor', () => {
  // Floor 1: rooms split at x = 2. Floor 2: rooms split at x = 8. From (0, 1 m) on floor 1 to (10, 7 m) on floor 2 the slab is at x = 5:
  // the floor-1 wall at x = 2 is before it and the floor-2 wall at x = 8 after it, so 3d counts both. Move the floor-1 wall to x = 7
  // (past the slab, where the ray is already upstairs) and 3d no longer counts it, while plan, which splits at x = 5 too, agrees here.
  const box = (floor, x0, w, name) => ({ campus: 'N', floor, name, box: [x0, (floor - 1) * 4, -5, w, 4, 10] });
  const rooms = (x1) => [box(1, -1, x1 + 1, 'w1'), box(1, x1, 12 - x1, 'e1'), box(2, -1, 9, 'w2'), box(2, 8, 4, 'e2')];
  const a = pt(0, 1, 0, 1), b = pt(10, 7, 0, 2);
  assert.equal(wallCount(a, b, rooms(2), '3d'), 2);
  assert.equal(wallCount(a, b, rooms(7), '3d'), 1);
  const up = pt(10, 5, 0, 2); // receiver 1 m above the slab: the ray reaches it at x = 7.5, past the floor-1 wall at x = 7
  assert.equal(wallCount(a, up, rooms(7), '3d'), 2); assert.equal(wallCount(a, up, rooms(7), 'plan'), 1);
});

test('same-floor paths are identical in both modes', () => {
  const m = { rooms: [], walls: [{ floor: 1, campus: 'N', a: [5, -3], b: [5, 3], lossDb: { '5': 12 } }] }, ap = (id, x) => ({ id, type: 'ap', campus: 'N', building: 'A', floor: 1, room: null, archetype: 'classroom', pos: [x, 3, 0] });
  const aps = [ap('a', 0), ap('b', 10)];
  assert.deepEqual(apLevels(aps, { ...DEFAULT_RF, paths: '3d' }, m), apLevels(aps, DEFAULT_RF, m));
});
