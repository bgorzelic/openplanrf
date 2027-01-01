import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { apLevels, attachWalls, DEFAULT_RF, wallBandScale, pathGeometry, pathLossDb, rfReport, segmentLossDb } from '../../engine/src/rf.mjs';
import { heatmap } from '../src/heatmap.js';
import { primaryCoverage } from '../src/coverage-check.js';

const ap = (id, x, z, floor = 1) => ({ id, type: 'ap', campus: 'N', building: 'A', floor, room: null, archetype: 'classroom', pos: [x, (floor - 1) * 4 + 3, z] });
const S = { ...DEFAULT_RF };

test('a wall segment between two APs costs its loss; one beside them costs nothing', () => {
  const aps = [ap('a', 0, 0), ap('b', 10, 0)];
  const clear = apLevels(aps, S, { rooms: [], walls: [{ floor: 1, campus: 'N', a: [5, 3], b: [5, 8], lossDb: { '5': 12 } }] })[0][1];
  const blocked = apLevels(aps, S, { rooms: [], walls: [{ floor: 1, campus: 'N', a: [5, -3], b: [5, 3], lossDb: { '5': 12 } }] })[0][1];
  assert.ok(Math.abs(clear - blocked - 12) < 1e-9);
});
test('per-band loss: explicit lossDb per band wins; otherwise the 5 GHz figure scales by material', () => {
  const m = { rooms: [], walls: [{ floor: 1, campus: 'N', a: [5, -3], b: [5, 3], db5: 10, material: 'concrete' }] }, aps = [ap('a', 0, 0), ap('b', 10, 0)];
  const l5 = apLevels(aps, S, m, '5')[0][1], none5 = apLevels(aps, S, { rooms: [] , walls: [{ floor: 1, campus: 'N', a: [50, 50], b: [51, 51], db5: 10 }] }, '5')[0][1];
  assert.ok(Math.abs(none5 - l5 - 10) < 1e-9);
  const g = pathGeometry(aps[0], aps[1], (attachWalls(m), m.rooms));
  assert.ok(Math.abs(pathLossDb(g, '2.4', S) - pathLossDb({ ...g, segs: [] }, '2.4', S) - 10 * wallBandScale('2.4', 'concrete')) < 1e-9);
});
test('segments replace room-box counting only when the model has segments; models without them are unchanged', () => {
  const m = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'model.json'), 'utf8'));
  const drawn = JSON.stringify(rfReport(m, S).summary); delete m.walls; m.rooms = [...m.rooms]; const before = JSON.stringify(rfReport(m, S).summary); assert.notEqual(before, drawn, 'the demo has generated walls, and they are used');
  const m2 = structuredClone(m); m2.walls = []; assert.equal(JSON.stringify(rfReport(m2, S).summary), before);
});
test('across floors: each half of the path counts its own floor\'s walls', () => {
  const m = { rooms: [], walls: [{ floor: 1, campus: 'N', a: [2, -3], b: [2, 3], lossDb: { '5': 7 } }, { floor: 2, campus: 'N', a: [8, -3], b: [8, 3], lossDb: { '5': 5 } }] };
  attachWalls(m); const g = pathGeometry(ap('a', 0, 0, 1), ap('b', 10, 0, 2), m.rooms); assert.deepEqual(g.segs.map((w) => w.lossDb['5']).sort(), [5, 7]);
});
test('indexed lookup stays fast with 1000 segments', () => {
  const walls = []; for (let i = 0; i < 1000; i++) walls.push({ floor: 1, campus: 'N', a: [i % 50 * 4, Math.floor(i / 50) * 4], b: [i % 50 * 4 + 3, Math.floor(i / 50) * 4], db5: 3 });
  const aps = []; for (let i = 0; i < 60; i++) aps.push(ap(`a${i}`, (i % 10) * 20, Math.floor(i / 10) * 13)); const t0 = performance.now(); apLevels(aps, S, { rooms: [], walls }); assert.ok(performance.now() - t0 < 1500);
});
test('a wall measured at 5 GHz only keeps its own figure on the other bands, scaled by its material', () => {
  const w = (material, db) => ({ material, lossDb: { '2.4': null, 5: db, 6: null } });
  for (const [m, db, like] of [['drywallPartition', 10.1, 'plasterboard'], ['heavyConcrete', 44.8, 'concrete'], ['limeBrick', 7.8, 'brick'], ['chipBoard', 0.84, 'chipboard']]) {
    const L = (b) => segmentLossDb(w(m, db), b, S); assert.equal(L('5'), db); assert.ok(L('6') > db && L('2.4') < db && L('2.4') > db / 3, `${m} ${L('2.4')} ${L('6')}`); assert.ok(Math.abs(L('6') - db * wallBandScale('6', like)) < 1e-9);
  }
});
test('separate campuses hear nothing of each other, even when both are drawn from the same corner', () => {
  const room = (campus) => ({ campus, building: 'A', floor: 1, name: 'R', archetype: 'classroom', box: [0, 0, 0, 10, 3, 10] }), a = (campus) => ({ id: `${campus}-1`, type: 'ap', campus, building: 'A', floor: 1, room: 'R', archetype: 'classroom', pos: [5, 2.7, 5], group: 'A' });
  const one = { rooms: [room('N')], devices: [a('N')] }, two = { rooms: [room('N'), room('S')], devices: [a('N'), a('S')] }, f = { campus: 'N', building: 'A', floor: 1 };
  assert.equal(rfReport(two, S).rows[0].sinr, rfReport(one, S).rows[0].sinr);
  const h1 = heatmap(one, S, f), h2 = heatmap(two, S, f); for (const b of ['2.4', '5', '6']) { assert.deepEqual(h2.bands[b].stats, h1.bands[b].stats, b); assert.deepEqual([...h2.bands[b].sinr], [...h1.bands[b].sinr]); }
  const far = { rooms: [room('N'), room('S')], devices: [a('S')] }; assert.equal(primaryCoverage(far, { target: -67 }).find((x) => x.campus === 'N').pct, 0, 'an access point elsewhere covers nothing here');
});
