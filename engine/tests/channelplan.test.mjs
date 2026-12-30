import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { planAllBands, planText, pick24, toEngineAps, zigbeeAdvice } from '../src/channelplan.mjs';
import { clearChannels } from '../src/spectrum.mjs';
import { placeAps } from '../src/placement.mjs';

const m = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'explorer', 'model.json'), 'utf8'));
const FLOORS = [...new Set(m.devices.filter((d) => d.type === 'ap').map((d) => d.floor))].sort(); // the demo campus has three floors

test('every AP on every floor gets 5 and 6 GHz channels; about a third keep 2.4 GHz on 1/6/11', () => {
  const p = planAllBands(m), n = p.aps.length;
  assert.ok(p.aps.every((a) => Number.isInteger(a.ch5) && Number.isInteger(a.ch6)));
  const on24 = p.aps.filter((a) => a.ch24 !== undefined); assert.ok(Math.abs(on24.length - n / 3) <= 1); assert.ok(on24.every((a) => [1, 6, 11].includes(a.ch24)));
  assert.deepEqual([...new Set(p.aps.map((a) => a.floor))].sort(), FLOORS);
});
test('6 GHz at 40 MHz (29 US channels) carries the campus with no same-channel pair heard above -82 dBm', () => {
  const p = planAllBands(m); assert.equal(p.bands['6'].conflicts.length, 0); assert.ok(p.bands['6'].used <= 29);
});
test('more channels never make it worse: 20 MHz with DFS has no more conflicts than without', () => {
  assert.ok(planAllBands(m, { dfs: true }).bands['5'].conflicts.length <= planAllBands(m, { dfs: false }).bands['5'].conflicts.length);
});
test('40 MHz without DFS (4 channels) produces conflicts on this campus, and they are reported with their level and floor relation', () => {
  const b = planAllBands(m, { width5: 40, dfs: false }).bands['5']; assert.equal(b.poolSize, 4); assert.ok(b.conflicts.length > 0);
  assert.ok(b.conflicts.every((c) => c.dbm >= -85 && typeof c.sameFloor === 'boolean'));
});
test('2.4 GHz picks spread across every floor', () => {
  const aps = toEngineAps(m.devices.filter((d) => d.type === 'ap')), ids = pick24(aps), floors = new Set(aps.filter((a) => ids.has(a.id)).map((a) => a.floor));
  assert.deepEqual([...floors].sort(), FLOORS);
});
test('works on auto-placed APs from rooms, all floors', () => {
  const r = placeAps(m.rooms.map((x) => ({ name: x.name, archetype: x.archetype, floor: x.floor, box: x.box })));
  const p = planAllBands({ aps: r.aps, rooms: m.rooms, radio: m.radio }); assert.equal(p.aps.length, r.aps.length); assert.ok(p.aps.every((a) => Number.isInteger(a.ch5)));
  assert.match(planText(p), /floor 2/);
});
test('Zigbee and Thread advice: with Wi-Fi on 1, 6 and 11 the clear channels are 15, 20, 25 and 26, and 25 and 26 have the most room', () => {
  const z = planAllBands(m).zigbee, w = [1, 6, 11].map((ch) => ({ band: '2.4', ch }));
  assert.deepEqual(z.wifiChannels, [1, 6, 11]);
  assert.deepEqual(z.clear.map((c) => c.ch).sort((a, b) => a - b), clearChannels('zigbee', w).map((c) => c.ch)); assert.deepEqual(z.clear.map((c) => c.ch).sort((a, b) => a - b), [15, 20, 25, 26]);
  assert.deepEqual(z.clear.map((c) => [c.ch, c.roomMHz]), [[26, 7], [25, 2], [15, 1], [20, 1]]);
  assert.equal(z.clear.length + z.shared.length, clearChannels('zigbee', []).length); assert.ok(z.shared.every((c) => c.wifi.length > 0));
  assert.deepEqual(z.shared.filter((c) => c.wifi.includes(6)).map((c) => c.ch), [16, 17, 18, 19]);
});
test('Zigbee and Thread advice follows the channels the plan really uses: fewer Wi-Fi channels give more choices, none gives no advice', () => {
  const one = toEngineAps(m.devices.filter((d) => d.type === 'ap')).slice(0, 1), p1 = planAllBands({ aps: one, rooms: m.rooms, radio: m.radio });
  assert.deepEqual(p1.zigbee.wifiChannels, [p1.aps[0].ch24]); assert.equal(p1.zigbee.clear.length, 12);
  assert.deepEqual(zigbeeAdvice([1, 6, 1]).clear.map((c) => c.ch), [26, 25, 24, 23, 22, 21, 20, 15]);
  assert.ok(zigbeeAdvice([11]).clear.length > zigbeeAdvice([1, 11]).clear.length && zigbeeAdvice([1, 11]).clear.length > zigbeeAdvice([1, 6, 11]).clear.length);
  for (const u of [[1], [6], [1, 11], [1, 6, 11]]) for (const c of zigbeeAdvice(u).clear) { const w = u.map((ch) => ({ band: '2.4', ch })), has = (g) => clearChannels('zigbee', w, { guardMHz: g }).some((x) => x.ch === c.ch); assert.ok(has(c.roomMHz) && !has(c.roomMHz + 1), `${u}: channel ${c.ch}`); }
  assert.equal(zigbeeAdvice([]), null); // planAllBands itself throws on a model with no APs (pick24), as it did before, so no plan reaches this through it today
});
test('the advice changes no Wi-Fi channel: the plan is the same with and without it', () => {
  const p = planAllBands(m), { zigbee, ...rest } = p; assert.ok(zigbee);
  assert.deepEqual(Object.keys(rest), ['aps', 'bands']); assert.ok(p.aps.every((a) => Object.keys(a).every((k) => ['id', 'floor', 'room', 'building', 'ch5', 'ch6', 'ch24'].includes(k))));
  assert.doesNotMatch(planText(p), /Zigbee|Thread/);
});

test('a building with no APs yet gets an empty plan, not an error', () => {
  assert.equal(pick24([]).size, 0);
  assert.doesNotThrow(() => planAllBands({ devices: [], rooms: [] }));
});
