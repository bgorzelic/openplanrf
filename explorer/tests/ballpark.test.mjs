// The ballpark template: Rickwood Field as measured and drawn in 1993 (HABS AL-897, public domain), with an invented Wi-Fi design.
import { test } from 'node:test';
import * as THREE from 'three';
import assert from 'node:assert/strict';
import { createProject, buildModel, scenarioPlan, SCENARIOS } from '../src/projects.js';
import { guessIntake } from '../src/intake.js';
import { roomMarks } from '../src/building.js';
import { runRules } from '../src/rules.js';
import { heatmap, floorsOf } from '../src/heatmap.js';
import { weakestByRoom } from '../src/coverage.js';
import { primaryCoverage } from '../src/coverage-check.js';
import { assessRooms } from '../src/room-diagnosis.js';
import { furnish } from '../src/furnish.js';
import { groundY, seatRows } from '../../engine/src/seating.mjs';
import { rfReport, pointInRoom, DEFAULT_RF } from '../../engine/src/rf.mjs';
import { standBlocks } from '../src/stands.js';
import { buildFloor, buildPark } from '../src/scene3d.js';
import { roofPanels, roofPosts, lightTowers, infield } from '../src/ballpark.js';

const FT = 0.3048, m = buildModel(scenarioPlan('ballpark', 1)), stands = m.rooms.filter((r) => r.seating), field = m.rooms.find((r) => r.archetype === 'field'), look = m.campuses.N.buildings.A.look;
const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) / FT;

test('the foul lines come out at the length the drawing gives, at a right angle', () => {
  const { home, left, right } = field.diamond; assert.ok(Math.abs(far(home, left) - 325) < 6, `left ${far(home, left)}`); assert.ok(Math.abs(far(home, right) - 332) < 6, `right ${far(home, right)}`);
  const c = ((left[0] - home[0]) * (right[0] - home[0]) + (left[1] - home[1]) * (right[1] - home[1])) / (far(home, left) * far(home, right) * FT * FT); assert.ok(Math.abs(c) < 0.02, String(c));
  assert.ok(pointInRoom(field, ...home));
});
test('it holds about as many people as the real one did', () => {
  const seats = stands.reduce((n, r) => n + r.seating.seats, 0); assert.ok(seats > 7500 && seats < 11500, String(seats));
});
test('the box seats run up to the walk the grandstand starts from, and its last deck is at the drawn height', () => {
  const up = stands.filter((r) => r.seating.aisleM), low = stands.filter((r) => !r.seating.aisleM); assert.equal(up.length, 8); assert.equal(low.length, 6);
  for (const r of low) assert.ok(Math.abs(seatRows(r).at(-1).y - 1.85) < 0.01, r.name);
  for (const r of up) { const [b0, b1] = [r.polygon[2], r.polygon[3]], mid = [(b0[0] + b1[0]) / 2, (b0[1] + b1[1]) / 2], f = r.seating.front[0], q = [mid[0] + (f[0] - mid[0]) * 0.02, mid[1] + (f[1] - mid[1]) * 0.02]; assert.ok(Math.abs(groundY(r, ...q) - 6.2) < 0.35, `${r.name}: ${groundY(r, ...q)}`); }
});
test('every stand access point hangs below the roof', () => {
  const aps = m.devices.filter((d) => d.mount === 'stand'); assert.ok(aps.length >= 25); for (const a of aps) assert.ok(a.pos[1] > 7.5 && a.pos[1] < look.roof.eaveM, `${a.id} at ${a.pos[1]}`);
  assert.equal(m.devices.filter((d) => d.type === 'ap' && d.room === field.name).length, 0, 'nobody plays with a phone');
});
test('a full house works: every rule passes, no access point fails and the seats are lit', () => {
  assert.deepEqual(runRules(m).filter((r) => ['warn', 'fail'].includes(r.status)).map((r) => `${r.id}: ${r.detail}`), []);
  assert.equal(rfReport(m, DEFAULT_RF).rows.filter((r) => r.verdict === 'fail').length, 0);
  const res = heatmap(m, DEFAULT_RF, floorsOf(m)[0], { bands: ['5'], cell: 1 }), P = res.bands['5'].primary; let n = 0, ok = 0;
  for (let c = 0; c < res.nc; c++) if (res.rooms[res.room[c]]?.seating) { n++; if (P[c] >= -67) ok++; } assert.ok(ok / n > 0.98, `${((100 * ok) / n).toFixed(1)}%`);
});
test('the infield is drawn to the rule book, on the plan and in 3D', () => {
  const { bases, mound, dirt } = infield(field.diamond); assert.equal(bases.length, 4); for (let i = 0; i < 4; i++) assert.ok(Math.abs(far(bases[i], bases[(i + 1) % 4]) - 90) < 1);
  assert.ok(Math.abs(far(bases[0], mound) - 60.5) < 0.1); assert.ok(dirt.length > 10); for (const p of dirt) assert.ok(pointInRoom(field, ...p) || far(p, bases[0]) < 20);
  assert.ok(roomMarks(field).filter((k) => k.line).length >= 4);
});
test('the roof covers the grandstand and no box seat, on posts, with the light towers over it', () => {
  const tri = roofPanels(look.roof); assert.ok(tri.length && tri.length % 9 === 0 && tri.every(Number.isFinite)); const ys = tri.filter((_, i) => i % 3 === 1); assert.ok(Math.abs(Math.min(...ys) - look.roof.eaveM) < 1e-6 && Math.abs(Math.max(...ys) - look.roof.ridgeM) < 1e-6);
  const posts = roofPosts(look.roof); assert.ok(posts.length > 30); for (const p of posts) assert.ok(p.every(Number.isFinite) && p[5] > 0);
  const t = lightTowers(look.lights); assert.ok(t.frame.length && t.lamps.length); assert.ok(Math.max(...t.lamps.map((l) => l[4])) < 25.5);
});
test('the template says what it is, and a brief that asks for a ballpark gets it', () => {
  const s = SCENARIOS.find((q) => q.id === 'ballpark'); assert.match(s.blurb, /Rickwood Field/); assert.match(s.blurb, /invented/i); assert.equal(guessIntake('a small ballpark', SCENARIOS).scenario, 'ballpark'); assert.equal(guessIntake('A 20,000-seat stadium', SCENARIOS).scenario, 'stadium');
  const p = createProject({ name: 'b', scenario: 'ballpark', floors: 1, now: 1, id: 'b' }); assert.deepEqual(JSON.parse(JSON.stringify(p.model)).rooms.find((r) => r.diamond).diamond, field.diamond);
});
test('an outdoor area with no devices expected is not asked for signal; one with devices still is', () => {
  const lot = (clients) => { const x = structuredClone(m); Object.assign(x.rooms.find((r) => r.name === 'Parking'), { clients }); return { rule: runRules(x).find((r) => r.id === 'coverage').status, cells: primaryCoverage(x, { target: -67 })[0].cells }; };
  const off = lot(0), on = lot(20); assert.equal(off.rule, 'pass'); assert.ok(on.cells > off.cells + 2000, 'the car park now counts'); // whether it then passes depends on how many antennas the stands have
});
test('a stand is drawn whole: the walk in front, every row and the deck behind, each at the height people stand at', () => {
  for (const r of stands) {
    const b = standBlocks(r), rows = seatRows(r), s = r.seating, deck = s.aisleM; assert.ok(b.length >= rows.length + (deck ? 4 : 0), r.name);
    for (const [x, z, w, d, y, h] of b) { assert.ok(w > 0 && d > 0 && d <= 1.01, `${r.name} ${d}`); assert.ok(pointInRoom(r, x, z), r.name); assert.ok(Math.abs(y + h - groundY(r, x, z)) < 1e-9, `${r.name}: ${y + h} against ${groundY(r, x, z)}`); }
  }
});
test('outdoor areas with a shape are drawn in that shape, and the infield lies on the field', () => {
  const g = new THREE.Group(); g.userData = {}; buildFloor(g, { rooms: m.rooms, walls: m.walls, doors: m.doors, wallH: 4, look: 'light' });
  const flat = g.children.filter((o) => o.userData.area), names = new Set(flat.flatMap((o) => o.userData.area)); for (const n of ['Playing field', 'Parking', 'Entrance court']) assert.ok(names.has(n), n);
  const mesh = flat.find((o) => o.userData.area.includes('Playing field')), p = mesh.geometry.attributes.position; let inside = 0; // no corner of it lies away from the field
  for (let i = 0; i < p.count; i++) if (Math.min(...field.polygon.map((q) => Math.hypot(q[0] - p.getX(i), q[1] - p.getZ(i)))) < 0.01) inside++; assert.equal(inside, p.count);
  assert.ok(g.children.some((o) => o.userData.infield));
});
test('the roof hides with the building front, and posts and light towers stand', () => {
  const g = new THREE.Group(), shell = new THREE.Group(); buildPark(g, shell, look, 'dark'); assert.ok(shell.children.length >= 1); assert.ok(g.children.length >= 3);
  assert.ok(look.fence.line.every((p) => pointInRoom(field, p[0] + (field.diamond.home[0] - p[0]) * 0.01, p[1] + (field.diamond.home[1] - p[1]) * 0.01)), 'the fence runs along the edge of the field');
  const none = new THREE.Group(); buildPark(none, none, {}, 'dark'); assert.equal(none.children.length, 0);
});
test('the coverage figures count the places people use, and an area with nobody expected is still painted', () => {
  const res = heatmap(m, DEFAULT_RF, floorsOf(m)[0], { bands: ['5'], cell: 2 }), at = res.rooms.findIndex((r) => r.name === 'Playing field'), B = res.bands['5']; assert.ok(B.stats.pct.primary > 95, String(B.stats.pct.primary));
  assert.ok(res.room.some((r, c) => r === at && Number.isFinite(B.primary[c]))); const names = weakestByRoom(res, '5').map((r) => r.name); assert.ok(!names.includes('Playing field') && !names.includes('Parking') && names.includes('Entrance court'));
  assert.ok(primaryCoverage(m, { target: -67 })[0].pct > 95); assert.deepEqual(assessRooms(res, '5').filter((r) => r.idle).map((r) => r.name).sort(), ['Parking', 'Playing field']);
});
test('parked cars stay inside the car park, whatever its shape', () => {
  const lot = m.rooms.find((r) => r.name === 'Parking'), cars = furnish(lot); assert.ok(cars.length > 30); for (const c of cars) assert.ok(pointInRoom(lot, c.x, c.z));
});
