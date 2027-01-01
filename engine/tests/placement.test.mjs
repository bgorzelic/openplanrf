import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { placeAps, refine, inside, roomPolygon, DEFAULTS } from '../src/placement.mjs';

const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const room = (name, archetype, polygon, floor = 1, extra = {}) => ({ name, archetype, polygon, floor, ...extra });

test('a rectangular classroom gets one AP at its centre', () => {
  const r = placeAps([room('101', 'classroom', rect(0, 0, 8, 8))]); assert.equal(r.aps.length, 1); assert.deepEqual([r.aps[0].x, r.aps[0].y], [4, 4]);
});
test('an L-shaped room whose centroid falls outside still gets an AP inside it', () => {
  const L = [[0, 0], [10, 0], [10, 2], [2, 2], [2, 10], [0, 10]]; const r = placeAps([room('L', 'classroom', L)]);
  assert.ok(inside([r.aps[0].x, r.aps[0].y], L));
});
test('auditorium sized by clients: 500 / 50 = 10 APs, all inside and at least the minimum spacing apart', () => {
  const p = rect(0, 0, 30, 25), r = placeAps([room('Aud', 'auditorium', p)]);
  assert.equal(r.aps.length, 10); for (const a of r.aps) assert.ok(inside([a.x, a.y], p));
  for (const a of r.aps) for (const b of r.aps) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 4);
});
test('auditorium APs go on the two long side walls plus one catwalk AP, never on the ceiling over the seats', () => {
  const p = rect(0, 0, 16, 19), r = placeAps([room('Aud', 'auditorium', p)]), side = r.aps.filter((a) => a.mount === 'side wall'), cat = r.aps.filter((a) => a.mount === 'catwalk');
  assert.equal(r.aps.length, 10); assert.equal(cat.length, 1); assert.equal(side.length, 9);
  for (const a of side) assert.ok(a.x < 1 || a.x > 15, `${a.id} at x ${a.x} is not on a side wall`);
  assert.ok(Math.abs(cat[0].x - 8) < 0.01 && cat[0].y < 19 / 2, 'catwalk AP sits over the front half, centred');
});
test('the clients-per-AP setting drives the count: 70 needs 8 APs, 35 needs 15', () => { for (const [clientsPerAp, n] of [[70, 8], [35, 15]]) assert.equal(placeAps([room('Aud', 'auditorium', rect(0, 0, 30, 25))], { clientsPerAp }).aps.length, n); });
test('a 60 m corridor gets APs every ~25 m; storage gets none', () => {
  const r = placeAps([room('C1', 'corridor', rect(0, 0, 60, 3)), room('S1', 'storage', rect(0, 5, 3, 3))]);
  assert.equal(r.aps.filter((a) => a.archetype === 'corridor').length, 2); assert.ok(r.skipped.some((s) => s.room === 'S1'));
});
test('a warehouse high bay gets area-based APs, inside the room; so does a large storage hall, but not a storeroom', () => {
  const p = rect(0, 0, 36, 24), r = placeAps([room('High bay', 'warehouse', p)]);
  assert.equal(r.aps.length, Math.ceil((36 * 24) / DEFAULTS.areaPerApM2.other));
  for (const a of r.aps) assert.ok(inside([a.x, a.y], p), `${a.id} inside the high bay`);
  assert.equal(placeAps([room('Store', 'storage', p)]).aps.length, r.aps.length);
  assert.equal(placeAps([room('Store', 'storage', rect(0, 0, 14, 14))]).aps.length, 0); // 196 m2, under the 200 m2 line
});
test('small adjacent offices share one AP', () => {
  const r = placeAps([room('O1', 'office', rect(0, 0, 4, 4)), room('O2', 'office', rect(4, 0, 4, 4)), room('O3', 'office', rect(8, 0, 4, 4))]);
  assert.equal(r.aps.length, 1); assert.match(r.aps[0].why, /3 small office/);
});
test('classrooms stacked on two floors are staggered apart', () => {
  const r = placeAps([room('101', 'classroom', rect(0, 0, 8, 8), 1), room('201', 'classroom', rect(0, 0, 8, 8), 2)]);
  const [a, b] = r.aps; assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 3); assert.equal(r.summary.staggered, 1);
});
test('campus model rooms (boxes) on every floor: auto-placement lands near the generated design', () => {
  const m = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'explorer', 'model.json'), 'utf8'));
  const r = placeAps(m.rooms.map((x) => ({ name: x.name, archetype: x.archetype, floor: x.floor, box: x.box })));
  const design = m.devices.filter((d) => d.type === 'ap'), floors = [...new Set(design.map((d) => String(d.floor)))].sort();
  assert.ok(roomPolygon({ box: [0, 0, 0, 8, 4, 8] }).length === 4); assert.deepEqual(Object.keys(r.summary.perFloor).sort(), floors);
  assert.ok(r.summary.total >= design.length * 0.75 && r.summary.total <= design.length * 1.3, `${r.summary.total} vs ${design.length} designed`);
});
test('refinement adds an AP where the coverage function reports a gap, then stops', () => {
  const p = rect(0, 0, 40, 10), res = placeAps([room('Hall', 'other', p)]);
  const cov = (aps) => { const out = []; for (let x = 0.5; x < 40; x++) for (let y = 0.5; y < 10; y++) out.push({ x, y, floor: 1, ok: aps.some((a) => Math.hypot(a.x - x, a.y - y) < 6) }); return out; };
  const before = res.aps.length; refine(res, [room('Hall', 'other', p)], cov); assert.ok(res.aps.length > before); assert.ok(cov(res.aps).filter((c) => !c.ok).length < cov(res.aps.slice(0, before)).filter((c) => !c.ok).length);
});
test('refinement never mounts an AP in a storage room: it moves to the nearest uncovered cell in an allowed room', () => {
  const corr = room('C1', 'corridor', rect(0, 0, 12, 3)), store = room('S1', 'storage', rect(12, 0, 4, 3)), rooms = [corr, store];
  const res = { aps: [{ id: 'AP-1', floor: 1, x: 0, y: 1.5 }], summary: {} };
  const cov = (aps) => { const out = []; for (let x = 0.5; x < 16; x++) for (let y = 0.5; y < 3; y++) out.push({ x, y, floor: 1, ok: aps.some((a) => Math.hypot(a.x - x, a.y - y) < 4) }); return out; };
  refine(res, rooms, cov, { rounds: 1, minGapM2: 1 }); const a = res.aps[1];
  assert.equal(a.room, 'C1'); assert.ok(inside([a.x, a.y], corr.polygon)); assert.match(a.why, /moved out of S1/);
});
test('outdoor quad next to a building: outdoor AP model, wall mounts on the building side, area covered within the radius', () => {
  const bldg = room('101', 'classroom', rect(0, 0, 40, 10)), quad = room('Quad', 'quad', rect(0, 10, 40, 30)), r = placeAps([bldg, quad]);
  const out = r.aps.filter((a) => a.outdoor); assert.ok(out.length >= 1); assert.ok(out.every((a) => /OUTDOOR/.test(a.model)));
  assert.ok(out.some((a) => a.mount === 'wall' && Math.abs(a.y - 10) < 2.6)); assert.equal(r.summary.outdoor, out.length);
  for (let x = 1; x < 40; x += 3) for (let y = 11; y < 40; y += 3) assert.ok(out.some((a) => Math.hypot(a.x - x, a.y - y) <= 41), `${x},${y}`);
});
test('an outdoor field far from buildings gets pole mounts, and a smaller coverage radius means more APs', () => {
  const f = room('Field', 'field', rect(200, 200, 100, 60)), a = placeAps([f], { directional: {} }), b = placeAps([f], { coverageRadiusFn: null, coverageRadiusM: 20, directional: {} });
  assert.ok(a.aps.every((x) => x.mount === 'pole' && x.z === 8)); assert.ok(b.aps.length > a.aps.length);
});
test('indoor APs carry the indoor model; summary counts models', () => {
  const r = placeAps([room('101', 'classroom', rect(0, 0, 8, 8)), room('Quad', 'quad', rect(0, 8, 20, 20))]);
  assert.match(r.aps.find((a) => !a.outdoor).model, /^REF-AP /); assert.equal(Object.values(r.summary.perModel).reduce((x, y) => x + y, 0), r.aps.length);
});
test('a coverage function can replace the assumed radius', () => {
  const r = placeAps([room('Field', 'field', rect(0, 0, 100, 60))], { coverageRadiusFn: () => 60, directional: {} }); assert.ok(r.aps[0].why.includes('60 m'));
});
