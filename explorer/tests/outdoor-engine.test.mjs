import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apLevels, DEFAULT_RF } from '../../engine/src/rf.mjs';
import { p1411, p2109 } from '../../engine/src/outdoor.mjs';

const S = { ...DEFAULT_RF }, EIRP5 = 8 + 5.3;
const ap = (id, x, z, room, extra = {}) => ({ id, type: 'ap', campus: 'N', building: 'A', floor: 1, room, archetype: 'classroom', pos: [x, 3, z], ...extra });
const rooms = [{ campus: 'N', building: 'A', floor: 1, name: 'Quad', archetype: 'quad', box: [0, 0, 0, 100, 4, 100] }, { campus: 'N', building: 'A', floor: 1, name: 'Hall', archetype: 'classroom', box: [40, 0, 40, 20, 4, 20] }, { campus: 'N', building: 'A', floor: 1, name: 'Room', archetype: 'classroom', box: [0, 0, 120, 10, 4, 10] }];
const lvl = (a, b) => apLevels([a, b], S, { rooms }, '5')[0][1];

test('outdoor to outdoor in the open uses P.1411 LoS', () => {
  const a = ap('a', 5, 5, 'Quad'), b = ap('b', 35, 5, 'Quad'); assert.ok(Math.abs(lvl(a, b) - (EIRP5 - p1411(30, 5.5).lossDb)) < 1e-6);
});
test('a building between two outdoor points makes the path NLoS (suburban), weaker than LoS', () => {
  const a = ap('a', 30, 50, 'Quad'), b = ap('b', 70, 50, 'Quad'); assert.ok(Math.abs(lvl(a, b) - (EIRP5 - p1411(40, 5.5, { los: false, env: 'suburban' }).lossDb)) < 1e-6);
});
test('outdoor to indoor adds P.2109 building entry loss (median, traditional)', () => {
  const a = ap('a', 5, 115, 'Quad'), b = ap('b', 5, 125, 'Room'), d = Math.hypot(0, 10);
  assert.ok(Math.abs(lvl(b, a) - (EIRP5 - p1411(d, 5.5).lossDb - p2109(5.5))) < 1e-6);
});
test('thermally efficient buildings and a pessimistic percentile cost more', () => {
  const a = ap('a', 5, 115, 'Quad'), b = ap('b', 5, 125, 'Room');
  const base = apLevels([b, a], S, { rooms }, '5')[0][1], te = apLevels([b, a], { ...S, buildingType: 'thermal' }, { rooms }, '5')[0][1], p90 = apLevels([b, a], { ...S, belP: 0.9 }, { rooms }, '5')[0][1];
  assert.ok(te < base - 10); assert.ok(p90 < base - 10);
});
test('indoor-only models are untouched (no outdoor rooms)', () => {
  const r2 = rooms.filter((r) => r.archetype !== 'quad'), a = ap('a', 0, 120, 'Room'), b = ap('b', 8, 128, 'Room');
  const v = apLevels([a, b], S, { rooms: r2 }, '5')[0][1]; assert.ok(Math.abs(v - (EIRP5 - (47.3 + 30 * Math.log10(Math.hypot(8, 8))))) < 1e-6);
});
