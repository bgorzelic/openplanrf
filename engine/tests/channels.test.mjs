import { test } from 'node:test';
import assert from 'node:assert/strict';
import { channelsFor, assignChannels, US, planChannels, stepsApart } from '../src/channels.mjs';
import { clientLink } from '../src/phy.mjs';

test('US 5 GHz channel counts: 20 MHz 9 non-DFS and 25 total; 40 MHz 4 and 12; 80 MHz 2 and 6; 160 MHz 2', () => {
  assert.deepEqual([channelsFor('5', 20, { dfs: false }).length, channelsFor('5', 20).length], [9, 25]);
  assert.deepEqual([channelsFor('5', 40, { dfs: false }).length, channelsFor('5', 40).length], [4, 12]);
  assert.deepEqual([channelsFor('5', 80, { dfs: false }).length, channelsFor('5', 80).length], [2, 6]);
  assert.equal(channelsFor('5', 160).length, 2);
});
test('US 6 GHz: 59 / 29 / 14 / 7 / 3 channels at 20 / 40 / 80 / 160 / 320 MHz, none DFS', () => {
  assert.deepEqual([20, 40, 80, 160, 320].map((w) => channelsFor('6', w).length), [59, 29, 14, 7, 3]);
  assert.ok(Object.values(US['6']).every((t) => t.dfs.length === 0));
});
test('2.4 GHz has only three non-overlapping 20 MHz channels', () => assert.deepEqual(channelsFor('2.4', 20), [1, 6, 11]));
test('the demo campus needs nine channel sets (DSATUR on the engine contention graph; a 9-AP clique in the assembly wing): exactly fits 20 MHz non-DFS, short without DFS at 40 MHz', () => {
  const nine = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'];
  assert.equal(Object.keys(assignChannels(nine, '5', 20, { dfs: false })).length, 9);
  assert.throws(() => assignChannels(nine, '5', 40, { dfs: false }), /need more than the 4 channels/);
  assert.equal(Object.keys(assignChannels(nine, '5', 40)).length, 9);
});
test('channel separation: 36/40 adjacent, 36/44 further, 144/149 adjacent (25 MHz), 40 MHz 38/46 adjacent', () => {
  assert.deepEqual([stepsApart('5', 20, 36, 40), stepsApart('5', 20, 36, 44), stepsApart('5', 20, 144, 149), stepsApart('5', 40, 38, 46)], [1, 2, 1, 1]);
});
test('weighted planner: strongly coupled units avoid sharing and avoid adjacent channels; with too few channels it reuses the weakest link', () => {
  const W = [[0, 100, 100], [100, 0, 100], [100, 100, 0]], p = planChannels(['a', 'b', 'c'], (i, j) => W[i][j], [36, 40, 44, 48, 149]);
  const ch = [...p.channels.values()]; assert.equal(new Set(ch).size, 3);
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) assert.ok(stepsApart('5', 20, ch[i], ch[j]) >= 2, ch.join(','));
  const V = [[0, 100, 1], [100, 0, 100], [1, 100, 0]], q = planChannels(['a', 'b', 'c'], (i, j) => V[i][j], [36, 44], { conflictMw: 0 });
  assert.equal(q.channels.get('a'), q.channels.get('c')); assert.deepEqual(q.conflicts, [['a', 'c']]);
});
test('assigner prefers non-DFS channels and flags the DFS ones it must use', () => {
  const a = assignChannels(['A', 'B', 'C', 'D', 'E', 'F'], '5', 40);
  assert.deepEqual(['A', 'B', 'C', 'D'].map((g) => a[g].dfs), [false, false, false, false]); assert.equal(a.E.dfs, true);
});
test('client classes: Wi-Fi 5 cannot use 6 GHz; Wi-Fi 6E tops out at MCS11 and 160 MHz; Wi-Fi 7 reaches MCS13 and 320 MHz', () => {
  assert.equal(clientLink('Wi-Fi 5 (11ac)', { band: '6', rssi: -50, widthMHz: 40, nss: 2 }).supported, false);
  const e = clientLink('Wi-Fi 6E (11ax, 6 GHz)', { band: '6', rssi: -30, widthMHz: 320, nss: 2 }); assert.deepEqual([e.widthMHz, e.mcs], [160, 11]);
  const w7 = clientLink('Wi-Fi 7 (11be)', { band: '6', rssi: -30, widthMHz: 320, nss: 2 }); assert.deepEqual([w7.widthMHz, w7.mcs], [320, 13]);
  assert.ok(w7.phyMbps > e.phyMbps * 1.4);
});
