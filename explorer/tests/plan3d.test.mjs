import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectFloorPlan } from '../src/floorplan.js';
import { createImportedProject } from '../src/projects.js';
import { drawnRooms, guessType, planBuilding } from '../src/plan3d.js';
import { pointInRoom } from '../../engine/src/rf.mjs';

// Synthetic plan, 40 px to the metre: an L-shaped building of 20 x 14 m with four rooms on a corridor. ways: the front door is drawn.
const S = 40;
function lPlan({ ways = true } = {}) {
  const w = 24 * S, h = 18 * S, data = new Uint8ClampedArray(w * h * 4).fill(255);
  const ink = (x0, z0, x1, z1) => { for (let j = Math.round(z0 * S); j < Math.round(z1 * S); j++) for (let i = Math.round(x0 * S); i < Math.round(x1 * S); i++) data.fill(30, (j * w + i) * 4, (j * w + i) * 4 + 3); };
  const across = (x0, x1, z, t) => ink(x0, z, x1, z + t), down = (x, z0, z1, t) => ink(x, z0, x + t, z1);
  across(2, 22, 2, 0.3); down(21.7, 2, 9.3, 0.3); across(12, 22, 9, 0.3); down(11.7, 9, 16, 0.3); across(2, 12, 15.7, 0.3); // outside
  if (ways) { down(2, 2, 7.4, 0.3); down(2, 8.4, 16, 0.3); } else down(2, 2, 16, 0.3);
  across(2, 5, 7, 0.15); across(5.9, 15, 7, 0.15); across(15.9, 22, 7, 0.15); // doors at 5 and 15
  ink(5, 7, 5.05, 7.95); // one of them drawn open, its leaf into the corridor
  down(10, 2, 7, 0.15); across(2, 7, 9, 0.15); across(7.9, 12, 9, 0.15);
  return { width: w, height: h, data };
}
const design = (o) => detectFloorPlan(lPlan(o), { metresPerPixel: 1 / S, sourceName: 'synthetic-l.png' });
const long = (w) => Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);

test('a detected plan gets closed outside walls, its drawn doors and no stray door leaves', () => {
  const p = planBuilding(design()), ext = p.walls.filter((w) => w.ext);
  assert.equal(p.solid, true);
  assert.ok(Math.abs(ext.reduce((t, w) => t + long(w), 0) - 68) < 3, 'the outside walls go all the way round the L');
  assert.ok(ext.every((w) => w.material === 'brick' && w.db5 > 0 && !w.lossDb && w.boundary));
  assert.ok(p.walls.filter((w) => !w.ext).every((w) => w.lossDb && w.boundary), 'inside walls keep the loss they were detected with');
  assert.equal(p.doors.length, 4, 'three inside doors and the front door');
  assert.ok(p.walls.every((w) => long(w) > 1.2), 'the open door leaf is not a wall');
  assert.ok(!p.notes.some((n) => /entrance/.test(n)));
});

test('a plan without a front door gets one, and says that it is assumed', () => {
  const p = planBuilding(design({ ways: false }));
  assert.equal(p.doors.filter((d) => d.kind === 'double').length, 1);
  assert.ok(p.notes.some((n) => /entrance.*assumed/.test(n)));
});

test('room types name, furnish and set the use of each room; the guess comes from size and shape', () => {
  const d = design(); assert.ok(d.rooms.some((r) => guessType(r) === 'corridor')); d.rooms.forEach((r) => { r.type = guessType(r) === 'corridor' ? 'corridor' : 'exam'; });
  const m = createImportedProject({ name: 'L', design: d }).model, exams = m.rooms.filter((r) => /^Exam room \d/.test(r.name));
  assert.equal(exams.length, d.rooms.length - 1);
  assert.ok(exams.every((r) => r.archetype === 'ward' && r.fixture === 'exam'));
  assert.equal(new Set(m.rooms.map((r) => r.name)).size, m.rooms.length);
  const it = m.devices.find((x) => x.type === 'core-switch');
  assert.ok(m.rooms.some((r) => pointInRoom(r, it.pos[0], it.pos[2])), 'the switches stand inside the building');
});

test('floors repeat the plan, with walls, access points and switches on each', () => {
  const p = createImportedProject({ name: 'Tall', design: design(), floors: 3 }), m = p.model;
  assert.equal(p.floors, 3);
  for (const f of [1, 2, 3]) {
    assert.ok(m.rooms.filter((r) => r.floor === f).every((r) => r.box[1] === (f - 1) * 4)); assert.ok(m.walls.some((w) => w.floor === f && w.ext));
    for (const t of ['ap', 'access-switch']) assert.ok(m.devices.some((d) => d.type === t && d.floor === f));
  }
  const front = (f) => m.doors.filter((d) => d.floor === f).length; assert.equal(front(2), front(1) - 1, 'the way in is on the ground floor only');
  assert.equal(new Set(m.walls.map((w) => w.id)).size, m.walls.length);
  assert.ok(m.import.notes.some((n) => /repeats this one plan/.test(n)));
});

test('a plan whose outside walls were mostly not found keeps its walls and the plain view', () => {
  const d = design(), few = { ...d, walls: d.walls.slice(-1) }, p = planBuilding(few);
  assert.equal(p.solid, false); assert.deepEqual(p.walls.map(({ floor, ...w }) => w), few.walls); assert.deepEqual(p.doors, []);
});

test('drawn boxes follow an L-shaped room and leave generated rooms alone', () => {
  const L = { name: 'L', archetype: 'office', fixture: 'office', floor: 1, box: [0, 0, 0, 10, 4, 10], polygon: [[0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10]], rectangular: false, areaM2: 64 };
  const ring = [[0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10]].map((a, i, q) => ({ a, b: q[(i + 1) % 6], ext: true })), out = drawnRooms([L], ring);
  assert.ok(!out.some((r) => pointInRoom({ box: r.box }, 8, 8)), 'the notch stays open ground');
  assert.equal(out.filter((r) => r.fixture).length, 1, 'furnished once'); assert.equal(out.filter((r) => !r.part).length, 1);
  const plain = [{ box: [0, 0, 0, 5, 4, 5] }]; assert.equal(drawnRooms(plain, ring), plain);
});
