import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assessRooms, diagnoseRoom, diagnosisText } from '../src/room-diagnosis.js';
import { heatmap, floorsOf, GAIN_DBI, DEFAULT_REQ } from '../src/heatmap.js';
import { DEFAULT_RF, apTxDbm } from '../../engine/src/rf.mjs';

const demo = JSON.parse(readFileSync(new URL('../model.json', import.meta.url), 'utf8'));
// Two rooms in a row, one AP in the left one, wall segments on the way to the right one.
const small = (walls) => ({ campuses: {}, links: [], rooms: [
  { name: 'Left', campus: 'N', building: 'A', floor: 1, archetype: 'classroom', box: [0, 0, 0, 10, 3, 8] },
  { name: 'Right', campus: 'N', building: 'A', floor: 1, archetype: 'classroom', box: [10, 0, 0, 10, 3, 8] }],
devices: [{ id: 'N-A-AP-1', type: 'ap', campus: 'N', building: 'A', floor: 1, room: 'Left', archetype: 'classroom', group: 'A', pos: [2, 2.7, 4] }], ...(walls ? { walls } : {}) });
const seg = (x, material, db) => ({ campus: 'N', floor: 1, a: [x, -1], b: [x, 9], material, lossDb: { 2.4: db, 5: db, 6: db } });
const run = (m, s = {}, o = {}) => heatmap(m, { ...DEFAULT_RF, ...s }, floorsOf(m)[0], { bands: ['5'], ...o });

test('every room of every demo floor: the loss parts rebuild the predicted level, on both path models', () => {
  let links = 0;
  for (const paths of ['plan', '3d']) for (const f of floorsOf(demo).slice(0, 3)) {
    const s = { ...DEFAULT_RF, paths, power: 2 }, res = heatmap(demo, s, f, { bands: ['5'], cell: 2 });
    for (const r of assessRooms(res, '5')) for (const l of diagnoseRoom(res, '5', r.index, demo).links) {
      const ap = demo.devices.find((d) => d.id === l.id), L = l.lossDb; links++;
      assert.ok(Math.abs(apTxDbm(ap, demo, '5') + s.power + GAIN_DBI['5'] - (L.walls + L.floors + L.rest) - l.dbm) < 1e-3, `${r.name} ${l.id}`);
    }
  }
  assert.ok(links > 50);
});

test('room counts add up to the floor figures, weakest room first', () => {
  const res = heatmap(demo, DEFAULT_RF, floorsOf(demo)[0], { bands: ['5'], cell: 2 }), rs = assessRooms(res, '5'), B = res.bands['5'], sum = (f) => rs.reduce((t, r) => t + f(r), 0);
  assert.equal(sum((r) => r.cells), B.stats.cells);
  assert.ok(Math.abs((100 * sum((r) => r.passed)) / B.stats.cells - B.stats.pct.all) < 1e-9);
  assert.ok(Math.abs(100 - (100 * sum((r) => r.miss.primary)) / B.stats.cells - B.stats.pct.primary) < 1e-9);
  for (let i = 1; i < rs.length; i++) assert.ok(rs[i].pct >= rs[i - 1].pct);
});

test('it names the walls on the path, heaviest first, at the weakest point of the room', () => {
  const m = small([seg(8, 'plasterboard', 4), seg(10, 'concrete', 30), seg(12, 'glass', 6)]), res = run(m), d = diagnoseRoom(res, '5', 1, m), [l] = d.links;
  assert.equal(d.name, 'Right'); assert.equal(d.links.length, 1); assert.equal(l.id, 'N-A-AP-1');
  assert.deepEqual(l.worstWalls.map((w) => [w.material, w.db]), [['concrete', 30], ['glass', 6], ['plasterboard', 4]]);
  assert.equal(l.wallCount, 3); assert.ok(Math.abs(l.lossDb.walls - 40) < 1e-9);
  const B = res.bands['5']; for (let c = 0; c < res.nc; c++) if (res.room[c] === 1) assert.ok(B.primary[c] >= B.primary[d.at.cell]);
  const text = diagnosisText(d, DEFAULT_REQ).join(' ');
  assert.match(text, /Heaviest: concrete 30\.0 dB, glass 6\.0 dB, plasterboard 4\.0 dB/); assert.match(text, /No second AP is available/);
});

test('calibrated wall scale and shortfall are carried through', () => {
  const m = small([seg(10, 'concrete', 30)]), d = diagnoseRoom(run(m, { wallScale: 0.5 }), '5', 1, m);
  assert.ok(Math.abs(d.links[0].lossDb.walls - 15) < 1e-9); assert.equal(d.links[0].worstWalls[0].db, 15);
  const res = run(m), low = diagnoseRoom(res, '5', 1, m);
  assert.ok(Math.abs(low.shortfall.primary.worst - (DEFAULT_REQ.primary - res.bands['5'].primary[low.at.cell])) < 1e-6);
});

test('a room nothing serves says so', () => {
  const m = small(), res = run(m, {}, { channels: { 5: new Map([['N-A-AP-1', null]]) } }), d = diagnoseRoom(res, '5', 0, m);
  assert.deepEqual([d.at, d.links, d.servers, d.miss.cochannel], [null, [], [], 0]);
  assert.match(diagnosisText(d, DEFAULT_REQ).join(' '), /No AP serves this room/);
});
