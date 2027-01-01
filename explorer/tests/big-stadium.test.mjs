// The big stadium template: an invented bowl of two tiers, and what a design that size needed (DFS channels in the design, a coarser map).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildModel, createProject, scenarioPlan, SCENARIOS } from '../src/projects.js';
import { guessIntake } from '../src/intake.js';
import { runRules } from '../src/rules.js';
import { heatmap, floorsOf, viewCell, ASSUMPTIONS, DEFAULT_HM } from '../src/heatmap.js';
import { buildReport } from '../src/report.js';
import { roofPanels, roofPosts, lightTowers } from '../src/ballpark.js';
import { groundY, seatRows } from '../../engine/src/seating.mjs';
import { rfReport, usesDfs, DEFAULT_RF, POOLS } from '../../engine/src/rf.mjs';
import { planAllBands } from '../../engine/src/channelplan.mjs';

const m = buildModel(scenarioPlan('big-stadium', 1)), stands = m.rooms.filter((r) => r.seating), upper = stands.filter((r) => /upper/.test(r.name)), lower = stands.filter((r) => /lower/.test(r.name)), aps = m.devices.filter((d) => d.type === 'ap'), look = m.campuses.N.buildings.A.look, f = floorsOf(m)[0];
const report = rfReport(m, DEFAULT_RF), nonDfs = new Set(POOLS[20].std);

test('it is a bowl of about 60,000 seats in two rings of eight stands', () => {
  assert.equal(lower.length, 8); assert.equal(upper.length, 8); const seats = stands.reduce((n, r) => n + r.seating.seats, 0); assert.ok(seats > 55000 && seats < 65000, String(seats));
  for (const r of stands) assert.ok(r.seating.seats > 0 && r.seating.rowM >= 0.8, r.name);
});
test('the upper tier starts above the last row of the lower one, so nobody sits in a wall', () => {
  const top = Math.max(...lower.map((r) => seatRows(r).at(-1).y)); for (const r of upper) assert.ok(seatRows(r)[0].y > top, `${r.name}: ${seatRows(r)[0].y} against ${top}`);
});
test('a full house works: every rule passes and no access point fails or is on watch', () => {
  assert.deepEqual(runRules(m).filter((r) => ['warn', 'fail'].includes(r.status)).map((r) => `${r.id}: ${r.detail}`), []);
  assert.deepEqual(report.rows.filter((r) => r.verdict !== 'ok').map((r) => r.id), []);
});
test('the design needs the DFS channels, and says so on the model rather than in the what-if settings', () => {
  assert.equal(m.dfs, true); assert.equal(DEFAULT_RF.dfs, false); assert.ok(usesDfs(DEFAULT_RF, m)); assert.ok(!usesDfs(DEFAULT_RF, {})); assert.ok(usesDfs({ dfs: true }, {}));
  assert.ok(report.rows.some((r) => !nonDfs.has(r.channel)), 'some access points are on DFS channels');
  const { dfs, ...without } = m, r = rfReport(without, DEFAULT_RF); assert.ok(r.rows.every((x) => nonDfs.has(x.channel))); assert.ok(r.summary.fail > aps.length / 6, `${r.summary.fail} fail on nine channels`);
});
test('the channel planner follows the design flag', () => {
  const small = { ...m, devices: m.devices.filter((d) => d.type !== 'ap' || d.room === 'West lower stand') }, used = (x) => planAllBands(x).aps.map((a) => a.ch5);
  assert.ok(used(small).some((c) => !nonDfs.has(c))); assert.ok(used({ ...small, dfs: false }).every((c) => nonDfs.has(c)));
});
test('every seat antenna hangs over its tier and under the roof', () => {
  for (const a of aps.filter((d) => d.mount === 'stand')) { const r = stands.find((q) => q.name === a.room), last = seatRows(r).at(-1).y; assert.ok(a.pos[1] > last + 2 && a.pos[1] < look.roof.eaveM, `${a.id} at ${a.pos[1]}`); }
  for (const n of ['Pitch', ...m.rooms.filter((r) => /walkway/.test(r.name)).map((r) => r.name)]) assert.equal(aps.filter((a) => a.room === n).length, 0, n);
});
test('the roof goes all the way round, on posts, below the lamps', () => {
  const { front, back } = look.roof; assert.deepEqual(front[0], front.at(-1)); assert.deepEqual(back[0], back.at(-1)); assert.ok(roofPanels(look.roof).every(Number.isFinite)); assert.ok(roofPosts(look.roof).length > 30);
  assert.ok(Math.min(...lightTowers(look.lights).lamps.map((l) => l[4])) > look.roof.ridgeM);
  for (const r of upper) for (const p of r.polygon) assert.ok(groundY(r, ...p) < look.roof.eaveM);
});
test('a floor this big is drawn in 2 m cells, says so, and 2 m agrees with 1 m over stands; a school keeps 1 m', () => {
  const school = buildModel(scenarioPlan('school', 2)); assert.equal(viewCell(m, f), 2); assert.equal(viewCell(school, floorsOf(school)[0]), 1);
  assert.equal(heatmap(m, DEFAULT_RF, f, { bands: ['5'], report }).cell, 2);
  const park = buildModel(scenarioPlan('ballpark', 1)), at = (cell) => heatmap(park, DEFAULT_RF, floorsOf(park)[0], { bands: ['5'], cell }), a = at(2), b = at(1); // the smaller stands, where 1 m is quick
  assert.ok(Math.abs(a.bands['5'].stats.pct.primary - b.bands['5'].stats.pct.primary) < 0.5);
  assert.match(ASSUMPTIONS(DEFAULT_RF, {}, m).join(' '), /2 m cells/); assert.match(ASSUMPTIONS(DEFAULT_RF, {}, school).join(' '), /1 m cells/); assert.match(ASSUMPTIONS(DEFAULT_RF, DEFAULT_HM).join(' '), /1 m cells/);
});
test('the report labels the channels the design really uses', () => {
  const small = (id) => buildReport(buildModel(scenarioPlan(id, 1))), a = small('ballpark'), b = small('office'); assert.match(a, /Baseline: 20 MHz, with DFS/); assert.match(a, /DFS allowed/); assert.doesNotMatch(a, /20 MHz, non-DFS/); assert.match(b, /Baseline: 20 MHz, non-DFS/);
});
test('the template says it is invented, and a brief for a big stadium gets it', () => {
  const s = SCENARIOS.find((q) => q.id === 'big-stadium'); assert.match(s.blurb, /invented/i); assert.ok(!s.real);
  for (const t of ['a big stadium', 'A 60,000-seat stadium']) assert.equal(guessIntake(t, SCENARIOS).scenario, 'big-stadium', t);
  for (const t of ['a stadium', 'A 20,000-seat stadium']) assert.equal(guessIntake(t, SCENARIOS).scenario, 'stadium', t);
  const p = createProject({ name: 'b', scenario: 'big-stadium', floors: 1, now: 1, id: 'b' }); assert.equal(JSON.parse(JSON.stringify(p.model)).dfs, true, 'the flag is saved with the project');
});
