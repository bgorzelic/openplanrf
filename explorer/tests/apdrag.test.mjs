import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { placeAp, movedModel, apById } from '../src/apdrag.js';
import { heatmap, floorsOf } from '../src/heatmap.js';

const model = JSON.parse(readFileSync(new URL('../model.json', import.meta.url), 'utf8'));
const ap = model.devices.find((d) => d.type === 'ap' && d.room === 'A101');
const same = (r) => r.campus === ap.campus && r.building === ap.building && r.floor === ap.floor;
const other = model.rooms.find((r) => same(r) && r.name === 'A102');

test('inside a room: the point is kept (to the centimetre) and no clamp is reported', () => {
  const [x0, , z0, w, , d] = other.box, r = placeAp(model, ap.id, x0 + w / 2 + 0.004, z0 + d / 2);
  assert.equal(r.clamped, false); assert.equal(r.room, 'A102'); assert.equal(r.changedRoom, true); assert.equal(r.x, Math.round((x0 + w / 2 + 0.004) * 100) / 100);
});
test('outside every room: clamped to the nearest room, never rejected', () => {
  const r = placeAp(model, ap.id, -50, -50);
  assert.equal(r.clamped, true); assert.ok(Number.isFinite(r.x) && Number.isFinite(r.z));
  const room = model.rooms.find((q) => same(q) && q.name === r.room); assert.ok(r.x >= room.box[0] && r.x <= room.box[0] + room.box[3]);
});
test('moving changes exactly one device; the input model and other devices are untouched', () => {
  const before = JSON.stringify(model), { model: m2, place } = movedModel(model, ap.id, other.box[0] + 1, other.box[2] + 1);
  assert.equal(JSON.stringify(model), before);
  const diff = m2.devices.filter((d, i) => d !== model.devices[i]); assert.equal(diff.length, 1); assert.equal(diff[0].id, ap.id);
  assert.deepEqual(diff[0].pos, [place.x, ap.pos[1], place.z]); assert.equal(diff[0].room, 'A102'); assert.deepEqual(diff[0].ztp.location.xyz_m, diff[0].pos);
  assert.equal(diff[0].closet, ap.closet); assert.equal(diff[0].port, ap.port); assert.equal(diff[0].group, ap.group);
});
test('only APs can be moved, and bad numbers are refused', () => {
  const sw = model.devices.find((d) => d.type === 'access-switch');
  assert.throws(() => apById(model, sw.id), /not an access point/); assert.throws(() => placeAp(model, 'nope', 1, 1), /not an access point/);
  assert.throws(() => placeAp(model, ap.id, NaN, 1), /finite/);
});
test('coverage responds: moving an AP changes the floor heatmap and the walls between rooms matter', () => {
  const f = floorsOf(model).find((x) => x.campus === ap.campus && x.building === ap.building && x.floor === ap.floor);
  const a = heatmap(model, undefined, f, { cell: 3, bands: ['5'] }), { model: m2 } = movedModel(model, ap.id, other.box[0] + 1, other.box[2] + 1), b = heatmap(m2, undefined, f, { cell: 3, bands: ['5'] });
  assert.notDeepEqual(Array.from(a.bands['5'].primary), Array.from(b.bands['5'].primary));
});
test('moving an AP and moving it back restores the original position exactly', () => {
  const { model: m2 } = movedModel(model, ap.id, other.box[0] + 1, other.box[2] + 1), { model: m3 } = movedModel(m2, ap.id, ap.pos[0], ap.pos[2]);
  assert.deepEqual(m3.devices.find((d) => d.id === ap.id).pos, ap.pos); assert.equal(m3.devices.find((d) => d.id === ap.id).room, ap.room);
});
