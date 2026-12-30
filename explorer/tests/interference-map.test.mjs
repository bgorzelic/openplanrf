// Interference sources, open ground and geometry reuse in the heatmap. The radio rules themselves are tested in engine/tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createProject } from '../src/projects.js';
import { heatmap, floorsOf, cellAt, ASSUMPTIONS } from '../src/heatmap.js';
import { addSource } from '../../engine/src/interferers.mjs';
import { DEFAULT_RF } from '../../engine/src/rf.mjs';

const clinic = () => createProject({ name: 'c', scenario: 'clinic-campus', now: 1, id: 'c' }).model;
const maps = (m, o = {}, s = DEFAULT_RF) => heatmap(m, s, floorsOf(m)[0], { cell: 2, ...o });

test('a microwave oven spoils 2.4 GHz near it, less so far away, and leaves 5 GHz alone', () => {
  const m = clinic(), ap = m.devices.find((d) => d.type === 'ap' && !d.outdoor), a = maps(m); m.interferers = [addSource(m, 'microwave', { pos: [ap.pos[0] + 3, 1, ap.pos[2]] })];
  const b = maps(m), far = [...b.bands['2.4'].sinr.keys()].filter((c) => b.room[c] >= 0).sort((p, q) => { const d = (c) => Math.hypot(b.x0 + ((c % b.nx) + 0.5) * 2 - ap.pos[0], b.z0 + (Math.floor(c / b.nx) + 0.5) * 2 - ap.pos[2]); return d(p) - d(q); }), drop = (c) => a.bands['2.4'].sinr[c] - b.bands['2.4'].sinr[c];
  assert.ok(drop(far[0]) > 8, `near ${drop(far[0])}`); assert.ok(drop(far.at(-1)) < drop(far[0]) - 8, `far ${drop(far.at(-1))}`); assert.deepEqual(b.bands['5'].sinr, a.bands['5'].sinr);
  assert.deepEqual(a.bands['2.4'].primary, b.bands['2.4'].primary); // interference changes quality, not signal
  assert.ok(b.bands['2.4'].interference[far[0]] > a.bands['2.4'].interference[far[0]]); assert.equal(b.sources.length, 1); assert.ok(b.bands['2.4'].sourceAirtime.some((x) => x > 0));
  assert.ok(ASSUMPTIONS(DEFAULT_RF, undefined, m).some((t) => /interference source/i.test(t)));
});
test('siteGround predicts the ground around and between buildings without touching the figures for the rooms', () => {
  const m = clinic(), a = maps(m), b = maps(m, { siteGround: 10 }), g = b.rooms.findIndex((r) => r.ground);
  assert.ok(g >= 0 && a.rooms.every((r) => !r.ground)); assert.ok(b.nx >= a.nx + 9 && b.x0 <= a.x0 - 10);
  let n = 0; for (let c = 0; c < b.nc; c++) if (b.room[c] === g) { n++; assert.ok(Number.isFinite(b.bands['5'].primary[c])); } assert.ok(n > 50);
  assert.equal(b.bands['5'].stats.cells, a.bands['5'].stats.cells); assert.ok(Math.abs(b.bands['5'].stats.pct.primary - a.bands['5'].stats.pct.primary) < 1e-9);
  const x = a.x0 + 21, z = a.z0 + 21; assert.equal(b.bands['5'].primary[cellAt(b, x, z)], a.bands['5'].primary[cellAt(a, x, z)]);
});
test('open ground is only on the ground floor', () => { const m = createProject({ name: 's', scenario: 'office', floors: 2, now: 1, id: 's' }).model; assert.ok(heatmap(m, DEFAULT_RF, floorsOf(m)[1], { cell: 2, siteGround: 10 }).rooms.every((r) => !r.ground)); });
test('after one AP moves, the map equals one made from scratch', () => {
  const m = clinic(); maps(m); const ap = m.devices.find((d) => d.type === 'ap'); ap.pos = [ap.pos[0] + 2, ap.pos[1], ap.pos[2]]; const again = maps(m), fresh = maps(structuredClone(m));
  for (const b of ['2.4', '5', '6']) assert.deepEqual(again.bands[b].sinr, fresh.bands[b].sinr);
  m.devices = m.devices.filter((d) => d !== ap); assert.deepEqual(maps(m).bands['5'].primary, maps(structuredClone(m)).bands['5'].primary);
});
test('a source on another campus leaves this campus alone on the map', () => {
  const m = clinic(), ap = m.devices.find((d) => d.type === 'ap' && !d.outdoor), a = maps(m); m.interferers = [{ ...addSource(m, 'microwave', { pos: [ap.pos[0] + 3, 1, ap.pos[2]] }), campus: 'elsewhere' }];
  assert.deepEqual(maps(m).bands['2.4'].sinr, a.bands['2.4'].sinr);
});
