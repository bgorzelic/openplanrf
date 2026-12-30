import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createProject } from '../src/projects.js';
import { placeSource, setSource, removeSource, sourceLine } from '../src/interference-ui.js';
import { rfReport, DEFAULT_RF } from '../../engine/src/rf.mjs';

const clinic = () => createProject({ name: 'c', scenario: 'clinic-campus', now: 1, id: 'c' }).model;
test('adding, switching and removing a source never changes the model it was given, and shares its building', () => {
  const m = clinic(), before = JSON.stringify(m), room = m.rooms.find((r) => r.floor === 1), a = placeSource(m, 'microwave', room), id = a.interferers[0].id;
  assert.equal(JSON.stringify(m), before); assert.equal(a.rooms, m.rooms); assert.equal(a.interferers[0].room, room.name);
  assert.equal(setSource(a, id, { on: false }).interferers[0].on, false); assert.equal(a.interferers[0].on, true); assert.deepEqual(removeSource(a, id), m);
  assert.equal(new Set(placeSource(a, 'video', room).interferers.map((x) => x.id)).size, 2);
});
test('neighbour Wi-Fi lands on the channel of the nearest access point, so there is something to see', () => {
  const m = clinic(), ap = m.devices.find((d) => d.type === 'ap' && !d.outdoor), room = m.rooms.find((r) => r.name === ap.room && r.floor === ap.floor), rep = rfReport(m, DEFAULT_RF), a = placeSource(m, 'wifi', room, rep);
  assert.equal(a.interferers[0].channel, rep.rows.find((r) => r.id === ap.id).channel);
});
test('each source is described with its band, what is assumed, and what it does now', () => {
  const m = placeSource(clinic(), 'microwave', clinic().rooms[0]), s = m.interferers[0]; assert.match(sourceLine(s), /2400.*2500 MHz/); assert.match(sourceLine(s), /20 dBm/);
  const r = placeSource(clinic(), 'radar', null).interferers[0]; assert.match(sourceLine(r), /5600.*5650 MHz/); assert.ok(!/null|undefined/.test(sourceLine(r)));
});
test('sources survive saving and opening a project', () => { const m = placeSource(clinic(), 'microwave', clinic().rooms[0]); assert.deepEqual(JSON.parse(JSON.stringify(m)).interferers, m.interferers); });
