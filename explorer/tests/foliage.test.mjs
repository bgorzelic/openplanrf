import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apLevels, DEFAULT_RF } from '../../engine/src/rf.mjs';
import { foliageDb, FOLIAGE_AM_DB } from '../../engine/src/outdoor.mjs';
import { heatmap, floorsOf } from '../src/heatmap.js';

const S = { ...DEFAULT_RF };
const ap = (id, x, z, room = 'Quad') => ({ id, type: 'ap', campus: 'N', building: 'A', floor: 1, room, archetype: 'quad', pos: [x, 3, z] });
const rooms = [{ campus: 'N', building: 'A', floor: 1, name: 'Quad', archetype: 'quad', box: [0, 0, 0, 100, 4, 100] }];
const grove = (x0, x1) => ({ campus: 'N', polygon: [[x0, 0], [x1, 0], [x1, 20], [x0, 20]], name: 'Trees' });

test('a path through 10 m of canopy loses the P.833 amount; a path beside it loses nothing', () => {
  const a = ap('a', 5, 10), b = ap('b', 45, 10), bare = apLevels([a, b], S, { rooms }, '5')[0][1];
  const through = apLevels([a, b], S, { rooms, foliage: [grove(20, 30)] }, '5')[0][1], beside = apLevels([a, b], S, { rooms, foliage: [{ ...grove(20, 30), polygon: [[20, 40], [30, 40], [30, 60], [20, 60]] }] }, '5')[0][1];
  assert.ok(Math.abs(bare - through - foliageDb(10, 5.5, FOLIAGE_AM_DB['5'])) < 1e-6); assert.equal(beside, bare);
});
test('deeper canopy costs more, saturating toward Am; 2.4 GHz loses less than 5 GHz', () => {
  const a = ap('a', 5, 10), b = ap('b', 95, 10), L = (x1, band = '5') => apLevels([a, b], S, { rooms, foliage: [grove(10, x1)] }, band)[0][1];
  assert.ok(L(20) > L(60)); const l24 = apLevels([a, b], S, { rooms }, '2.4')[0][1] - L(60, '2.4'), l5 = apLevels([a, b], S, { rooms }, '5')[0][1] - L(60, '5'); assert.ok(l24 < l5);
});
test('a polygon-specific Am overrides the default', () => {
  const a = ap('a', 5, 10), b = ap('b', 45, 10), bare = apLevels([a, b], S, { rooms }, '5')[0][1], v = apLevels([a, b], S, { rooms, foliage: [{ ...grove(20, 30), amDb: 10 }] }, '5')[0][1];
  assert.ok(Math.abs(bare - v - foliageDb(10, 5.5, 10)) < 1e-6);
});
test('indoor-only paths ignore foliage', () => {
  const r = [{ campus: 'N', building: 'A', floor: 1, name: 'Room', archetype: 'classroom', box: [0, 0, 0, 50, 4, 20] }], a = ap('a', 5, 10, 'Room'), b = ap('b', 45, 10, 'Room');
  assert.equal(apLevels([a, b], S, { rooms: r, foliage: [grove(20, 30)] }, '5')[0][1], apLevels([a, b], S, { rooms: r }, '5')[0][1]);
});
test('heatmap sees foliage even when it runs before any RF report', () => {
  const m = { rooms, devices: [{ ...ap('a', 5, 10), type: 'ap' }], links: [], campuses: { N: { buildings: { A: { name: 'A' } } } }, foliage: [grove(20, 60)] };
  const f = floorsOf(m)[0], h = heatmap(m, S, f), m2 = { ...m, foliage: [] }, h2 = heatmap(m2, S, f);
  assert.ok(h.bands['5'].stats?.median?.primary < h2.bands['5'].stats?.median?.primary || JSON.stringify(h.bands['5'].stats) !== JSON.stringify(h2.bands['5'].stats));
});
