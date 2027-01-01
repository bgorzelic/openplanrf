import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DFS_RULES, channelRule, maxTxDbm, regionOf, riskDb } from '../src/dfs.mjs';
import { US } from '../src/channels.mjs';
import { planAllBands } from '../src/channelplan.mjs';
import { rfReport, DEFAULT_RF } from '../src/rf.mjs';
import { addSource } from '../src/interferers.mjs';

const site = (nx, nz, o = {}) => { const rooms = [], devices = [];
  for (let i = 0; i < nx * nz; i++) { const x = (i % nx) * 9, z = Math.floor(i / nx) * 9; rooms.push({ campus: 'N', building: 'A', floor: 1, name: `R${i}`, archetype: 'classroom', box: [x, 0, z, 9, 4, 9], ...o }); devices.push({ id: `AP-${i}`, type: 'ap', campus: 'N', building: 'A', floor: 1, room: `R${i}`, archetype: o.archetype ?? 'classroom', group: String.fromCharCode(65 + (i % 12)), pos: [x + 4.5, 3, z + 4.5] }); }
  return { rooms, devices }; };
const isDfs = (c, w = 20) => US['5'][w].dfs.includes(c);

test('the US rule by frequency agrees with the US channel table at every width', () => {
  for (const w of [20, 40, 80, 160]) { for (const c of US['5'][w].std) assert.deepEqual([channelRule('US', c, w).allowed, channelRule('US', c, w).dfs], [true, false], `${c}/${w}`); for (const c of US['5'][w].dfs) assert.deepEqual([channelRule('US', c, w).allowed, channelRule('US', c, w).dfs], [true, true], `${c}/${w}`); }
});
test('Europe is not the US: no full-power channels above 5725 MHz, 36 to 64 indoors only, ten minutes of listening near weather radar', () => {
  assert.equal(channelRule('EU', 149, 20).allowed, false); assert.equal(channelRule('EU', 144, 20).allowed, false);
  assert.equal(channelRule('EU', 36, 20).allowed, true); assert.equal(channelRule('EU', 36, 20, { outdoor: true }).allowed, false); assert.equal(channelRule('EU', 100, 20, { outdoor: true }).allowed, true);
  assert.equal(channelRule('EU', 120, 20).checkS, 600); assert.equal(channelRule('EU', 100, 20).checkS, 60); assert.equal(channelRule('US', 120, 20).checkS, 60); assert.throws(() => channelRule('XX', 36, 20), /no radar rules/);
});
test('every region names its source, and a site without one is marked as assumed', () => {
  for (const r of Object.values(DFS_RULES)) assert.match(r.source, /https:.*accessed/s);
  assert.deepEqual(regionOf({}), { region: 'US', assumed: true }); assert.deepEqual(regionOf({ site: { region: 'EU' } }), { region: 'EU', assumed: false });
});
test('risk is higher near weather radar and outdoors, and nil on a channel without radar rules', () => {
  const r = (c, o) => riskDb(channelRule('US', c, 20), o); assert.equal(r(36), 0); assert.equal(r(36, { outdoor: true }), 0); assert.ok(r(52) > 0 && r(120) > r(52) && r(52, { outdoor: true }) > r(52));
});
test('a site that fits without DFS gets none even when it is allowed; a dense one uses some, and every one has a safe channel', () => {
  assert.equal(planAllBands(site(2, 2), { dfs: true }).dfs.count, 0);
  const p = planAllBands(site(8, 6), { dfs: true, width5: 40 }), on = p.aps.filter((a) => isDfs(a.ch5, 40)); assert.ok(on.length > 0); assert.equal(p.dfs.count, on.length);
  for (const a of p.aps) { if (isDfs(a.ch5, 40)) assert.ok(US['5'][40].std.includes(a.dfs.safe)); else assert.equal(a.dfs, undefined); }
  assert.deepEqual(p.dfs.noSafe, []); assert.equal(p.dfs.region, 'US'); assert.equal(p.dfs.assumed, true); assert.equal(planAllBands(site(2, 2)).dfs, undefined);
});
test('a known radar keeps the plan off its channels', () => {
  const m = site(8, 6), before = planAllBands(m, { dfs: true }).aps; assert.ok(before.length); m.interferers = [addSource(m, 'radar', { lowMHz: 5250, highMHz: 5350 })];
  assert.ok(planAllBands(m, { dfs: true, width5: 40 }).aps.every((a) => ![54, 62].includes(a.ch5)));
});
test('outdoors in Europe there is no safe channel, and the plan says so instead of inventing one', () => {
  const p = planAllBands(site(3, 2, { archetype: 'courtyard' }), { dfs: true, s: {}, region: 'EU' }); assert.ok(p.aps.every((a) => a.ch5 >= 100 && a.ch5 <= 140 && a.dfs.safe === null)); assert.equal(p.dfs.noSafe.length, 6);
});
test('in the what-if, an AP that hears radar moves to the safe channel it was given', () => {
  const m = site(8, 6), s = { ...DEFAULT_RF, dfs: true, width: 40 }, a = rfReport(m, s), on = a.rows.filter((r) => isDfs(r.channel, 40)); assert.ok(on.length); assert.ok(on.every((r) => US['5'][40].std.includes(r.safe)));
  m.interferers = [addSource(m, 'radar', { lowMHz: 5250, highMHz: 5350 })]; const b = rfReport(m, s);
  for (const r of a.rows) { const n = b.rows.find((x) => x.id === r.id); assert.equal(n.channel, [54, 62].includes(r.channel) ? r.safe : r.channel); }
});
test('US power limit per channel: 1 W, or 250 mW on the radar channels, less the antenna gain over 6 dBi; the stricter part of a channel counts', () => {
  for (const [ch, w, gain, want] of [[36, 20, 5.3, 30], [149, 20, 20, 16], [64, 20, 6, 24], [64, 20, 17, 13], [100, 20, 20, 10], [144, 20, 0, 24], [142, 40, 12, 18]]) assert.equal(maxTxDbm('US', ch, w, gain), want, `channel ${ch}`);
  assert.equal(maxTxDbm('EU', 36, 20, 0), null, 'no figure is made up for a region without one');
});
