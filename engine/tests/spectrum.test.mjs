import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RADIOS, NR_BANDS, SOURCES, WIFI_EIRP, radio, wifiSpan, wifiEirpDbm, wifiOverlaps, clearChannels, overlaps, overlapMHz, nrArfcnToMHz, mhzToNrArfcn } from '../src/spectrum.mjs';
import { channelsFor, centreMHz, stepsApart, planChannels } from '../src/channels.mjs';
import { LPI_CLIENT_DBM } from '../src/rf.mjs';

const near = (a, b, tol = 0.05) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);
const W = [1, 6, 11].map((ch) => ({ band: '2.4', ch }));

test('every radio and 5G band names known sources, and a radio with no channel list says why', () => {
  for (const r of RADIOS) { assert.ok(r.sources.length && r.sources.every((s) => SOURCES[s]), r.id); if (!r.channels.length) assert.ok(r.gap, r.id); }
  for (const b of NR_BANDS) { assert.ok(SOURCES[b.source], b.name); assert.ok(b.ul || b.dl, b.name); for (const x of [b.ul, b.dl]) if (x) assert.ok(x[0] < x[1], b.name); }
  assert.equal(new Set(RADIOS.map((r) => r.id)).size, RADIOS.length); assert.equal(new Set(NR_BANDS.map((b) => b.name)).size, NR_BANDS.length);
  assert.ok(Object.values(SOURCES).every((s) => /^https:\/\//.test(s.url)));
});
test('every channel lies inside its radio\'s band', () => {
  for (const r of RADIOS) for (const c of r.channels) assert.ok(r.ranges.some(([a, b]) => c.lowMHz >= a && c.highMHz <= b), `${r.id} ${c.ch}`);
});
test('Zigbee 15, 20, 25 and 26 are the channels clear of Wi-Fi 1, 6 and 11', () => {
  assert.deepEqual(clearChannels('zigbee', W).map((c) => c.ch), [15, 20, 25, 26]);
  assert.deepEqual(clearChannels('zigbee', W, { guardMHz: 2 }).map((c) => c.ch), [25, 26]);
  assert.deepEqual(clearChannels('zigbee', [{ band: '5', ch: 36 }]).length, 16);
});
test('Bluetooth LE advertising channels: 37, 38, 39 at 2402, 2426, 2480 MHz, on none of Wi-Fi 1, 6, 11 except the edge of 1', () => {
  const ble = radio('ble').channels, adv = ble.filter((c) => c.role === 'advertising');
  assert.deepEqual(adv.map((c) => [c.ch, c.mhz]), [[37, 2402], [38, 2426], [39, 2480]]);
  assert.deepEqual([0, 10, 11, 36].map((n) => ble.find((c) => c.ch === n).mhz), [2404, 2424, 2428, 2478]);
  assert.equal(new Set(ble.map((c) => c.ch)).size, 40);
  assert.deepEqual(adv.map((c) => wifiOverlaps(c)['2.4']), [[1], [], []]);
});
test('channel ends match the published plans', () => {
  const ends = (id, role) => { const c = radio(id).channels.filter((x) => !role || x.role === role); return [c.length, c[0].mhz, c.at(-1).mhz]; };
  assert.deepEqual(ends('dect'), [5, 1921.536, 1928.448]); assert.deepEqual(ends('zigbee'), [16, 2405, 2480]); assert.deepEqual(ends('154-915'), [10, 906, 924]);
  assert.deepEqual(ends('lorawan', 'downlink'), [8, 923.3, 927.5]); assert.equal(radio('lorawan').channels[63].mhz, 914.9); assert.equal(radio('lorawan').channels[71].mhz, 914.2);
  assert.deepEqual(ends('wigig'), [6, 58320, 69120]);
});
test('6 GHz power: the client ceiling the engine already uses comes out of the density rule', () => {
  for (const [w, dbm] of Object.entries(LPI_CLIENT_DBM)) near(wifiEirpDbm('6-lpi-client', +w), dbm, 0.1);
  near(wifiEirpDbm('6-lpi-ap', 20), 18); near(wifiEirpDbm('6-lpi-ap', 320), 30); near(wifiEirpDbm('6-gvp-ap', 20), 24); near(wifiEirpDbm('6-standard-ap', 20), 36); near(wifiEirpDbm('6-vlp', 160), 14);
  assert.throws(() => wifiEirpDbm('nope', 20)); assert.ok(Object.values(WIFI_EIRP).every((c) => c.psd < c.max));
});
test('ultra-wideband channel 5 is inside 6 GHz Wi-Fi, channel 9 is not', () => {
  const [c5, c9] = radio('uwb').channels; assert.ok(wifiOverlaps(c5)['6'].length > 20); assert.deepEqual(wifiOverlaps(c9), { 2.4: [], 5: [], 6: [] });
});
test('overlap: touching edges share nothing; a channel of unknown width counts by its centre', () => {
  assert.equal(overlaps({ lowMHz: 1, highMHz: 2 }, { lowMHz: 2, highMHz: 3 }), false); assert.equal(overlapMHz({ lowMHz: 1, highMHz: 4 }, { lowMHz: 2, highMHz: 9 }), 2);
  assert.equal(overlaps({ lowMHz: 5, highMHz: 5 }, { lowMHz: 2, highMHz: 9 }), true); assert.equal(overlaps({ lowMHz: 2, highMHz: 9 }, { lowMHz: 9, highMHz: 9 }), false);
});
test('5G channel numbers convert both ways', () => {
  assert.equal(nrArfcnToMHz(600000), 3000); assert.equal(nrArfcnToMHz(636667), 3550.005); assert.equal(mhzToNrArfcn(3550), 636667); assert.equal(mhzToNrArfcn(2496), 499200);
  assert.equal(nrArfcnToMHz(2016667), null); assert.equal(mhzToNrArfcn(28000), null);
});
test('extra Wi-Fi channels stay out of a plan unless asked for', () => {
  assert.deepEqual([20, 40, 80, 160].map((w) => channelsFor('5', w, { extra: true }).length), [28, 14, 7, 3]); assert.equal(channelsFor('5', 20).includes(177), false);
  assert.equal(centreMHz('6', 2), 5935); assert.equal(wifiSpan('5', 177).highMHz, 5895); assert.deepEqual([wifiSpan('5', 163, 160).lowMHz, wifiSpan('5', 163, 160).highMHz], [5735, 5895]);
  assert.equal(channelsFor('6', 320, { extra: true }).length, 6); assert.equal(stepsApart('6', 320, 31, 63), 0); assert.equal(stepsApart('6', 320, 31, 95), 1);
  const p = planChannels(['a', 'b'], () => 1, channelsFor('6', 320, { extra: true }), { band: '6', width: 320 }); assert.ok(stepsApart('6', 320, ...p.channels.values()) > 0);
});
test('the 5G bands agree with the ones in the Rust kernel', () => {
  const rows = [...readFileSync(new URL('../rf-kernel/src/nr.rs', import.meta.url), 'utf8').matchAll(/name: "(n\d+)", low_mhz: ([\d.]+), high_mhz: ([\d.]+)/g)]; assert.ok(rows.length >= 5);
  for (const [, name, lo, hi] of rows) assert.deepEqual(NR_BANDS.find((b) => b.name === name).dl, [+lo, +hi], name);
});
