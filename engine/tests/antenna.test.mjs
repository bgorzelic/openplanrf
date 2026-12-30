import { test } from 'node:test';
import assert from 'node:assert/strict';
import { relativeGainDb, gainToward, aim, PRESETS } from '../src/antenna.mjs';
import { apLevels, DEFAULT_RF } from '../src/rf.mjs';
import { placeAps } from '../src/placement.mjs';

const sector = { ...PRESETS['sector-60'], azimuthDeg: 0, tiltDeg: 0 };
test('pattern: 0 dB on boresight, -3 dB at half the beamwidth, floored at the front-to-back ratio behind', () => {
  assert.equal(relativeGainDb(sector, [0, 5, 0], [10, 5, 0]), 0);
  assert.ok(Math.abs(relativeGainDb(sector, [0, 5, 0], [10, 5, 10 * Math.tan(Math.PI / 6)]) + 3) < 1e-9);
  assert.equal(relativeGainDb(sector, [0, 5, 0], [-10, 5, 0]), -sector.fbDb);
});
test('down-tilt: a point below the beam axis at the tilt angle is on boresight', () => {
  const a = { ...sector, tiltDeg: 30 }; assert.ok(Math.abs(relativeGainDb(a, [0, 10, 0], [10 / Math.tan(Math.PI / 6), 0, 0])) < 1e-9);
});
test('omni antennas have no pattern; gainToward returns the omni peak', () => { assert.equal(relativeGainDb({ type: 'omni' }, [0, 0, 0], [1, 0, 1]), 0); assert.equal(gainToward(null, [0, 0, 0], [1, 0, 0], 5.3), 5.3); });
test('aim points at the target with a tilt toward the middle distance', () => { const a = aim([0, 9, 0], [40, 0]); assert.equal(a.azimuthDeg, 0); assert.ok(Math.abs(a.tiltDeg - Math.atan2(8, 20) * 180 / Math.PI) < 0.1); });
test('engine: a directional AP is stronger in front and weaker behind than an omni AP at the same spot', () => {
  const mk = (antenna) => ({ id: 'tx', type: 'ap', campus: 'N', floor: 1, room: null, archetype: 'field', pos: [0, 8, 0], antenna });
  const front = { id: 'f', type: 'ap', campus: 'N', floor: 1, room: null, archetype: 'field', pos: [40, 8, 0] }, back = { ...front, id: 'b', pos: [-40, 8, 0] };
  const L = (ant) => apLevels([front, back, mk(ant)], { ...DEFAULT_RF, wallDb: 0 }, { rooms: [] }, '5');
  const omni = L(null), dir = L({ ...sector, azimuthDeg: 0, tiltDeg: 0 });
  assert.ok(dir[0][2] > omni[0][2] + 5); assert.ok(dir[1][2] < omni[1][2] - 10);
});
test('placement: fields and stadiums get perimeter directional APs aimed at the centre', () => {
  const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  const r = placeAps([{ name: 'Field', archetype: 'field', polygon: rect(0, 0, 100, 60), floor: 1 }, { name: 'Stadium', archetype: 'stadium', polygon: rect(200, 0, 120, 90), floor: 1 }]);
  const f = r.aps.filter((a) => a.room === 'Field'), st = r.aps.filter((a) => a.room === 'Stadium');
  assert.ok(f.every((a) => a.antenna?.preset === 'sector-60')); assert.ok(st.every((a) => a.antenna?.preset === 'patch-30')); assert.ok(st.length >= Math.ceil(2000 / 70));
  for (const a of f) { const want = Math.atan2(30 - a.y, 50 - a.x) * 180 / Math.PI; assert.ok(Math.abs(((a.antenna.azimuthDeg - want + 540) % 360) - 180) < 1, a.id); }
  assert.ok(placeAps([{ name: 'Field', archetype: 'field', polygon: rect(0, 0, 100, 60), floor: 1 }], { directional: {} }).aps.every((a) => !a.antenna));
});
