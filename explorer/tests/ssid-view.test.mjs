import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heatmap, floorsOf, ssidChoices, DEFAULT_IOT, IOT_LAYER, layerOf, colorize, legend } from '../src/heatmap.js';
import { DEFAULT_RF } from '../../engine/src/rf.mjs';

// Synthetic: one 20 x 6 m room, AP-1 at the west end carries Corp and IoT, AP-2 at the east end carries Corp only.
const room = { campus: 'N', building: 'A', floor: 1, name: 'Hall', archetype: 'other', box: [0, 0, 0, 20, 4, 6] };
const ap = (id, x, ssids) => ({ id, type: 'ap', campus: 'N', building: 'A', floor: 1, room: 'Hall', archetype: 'other', pos: [x, 3, 3], group: 'A', ...(ssids ? { ztp: { ssids } } : {}) });
const model = (aps) => ({ rooms: [room], devices: aps, ssids: [{ name: 'Corp', bands: ['5', '6'] }, { name: 'IoT', bands: ['2.4', '5'] }] });
const m = model([ap('AP-1', 2, ['Corp', 'IoT']), ap('AP-2', 18, ['Corp'])]), f = floorsOf(m)[0];
const cell = (r, x) => Math.floor(x / r.cell) + Math.floor(3 / r.cell) * r.nx;

test('ssidChoices lists each SSID with its bands, and is null without SSID data on the APs', () => {
  assert.deepEqual(ssidChoices(m), [{ name: 'Corp', bands: ['5', '6'] }, { name: 'IoT', bands: ['2.4', '5'] }]);
  assert.equal(ssidChoices(model([ap('AP-1', 2)])), null);
  assert.equal(ssidChoices({ ...m, ssids: [] }), null);
});

test('an SSID limits the bands to the ones it is offered on', () => {
  const r = heatmap(m, DEFAULT_RF, f, { ssid: 'IoT' });
  assert.deepEqual(Object.keys(r.bands).sort(), ['2.4', '5']);
  assert.equal(r.bands['5'].ssid, 'IoT');
  assert.deepEqual(r.bands['5'].serves, [true, false]);
  assert.deepEqual(Object.keys(heatmap(m, DEFAULT_RF, f, { ssid: 'IoT', bands: ['5', '6'] }).bands), ['5']);
});

test('only APs carrying the SSID serve it: the far end of the hall loses its server but keeps hearing AP-2 as interference', () => {
  const all = heatmap(m, DEFAULT_RF, f, { bands: ['5'] }).bands['5'], iot = heatmap(m, DEFAULT_RF, f, { ssid: 'IoT', bands: ['5'] }).bands['5'];
  const east = cell(heatmap(m, DEFAULT_RF, f, { bands: ['5'] }), 18.5);
  assert.equal(all.best[east], 1, 'AP-2 is the best server when every AP counts');
  assert.equal(iot.best[east], 0, 'AP-1 serves IoT there');
  assert.ok(iot.primary[east] < all.primary[east] - 10, 'the IoT signal at the east end is far weaker');
  assert.ok(iot.stats.pct.primary < all.stats.pct.primary);
});

test('an AP without a ztp.ssids list carries no SSID when one is selected; an unknown SSID throws', () => {
  const r = heatmap(model([ap('AP-1', 2, ['Corp']), ap('AP-2', 18)]), DEFAULT_RF, f, { ssid: 'Corp', bands: ['5'] }).bands['5'];
  assert.deepEqual(r.serves, [true, false]);
  assert.throws(() => heatmap(m, DEFAULT_RF, f, { ssid: 'Nope' }), /unknown SSID "Nope"/);
});

test('IoT class: the link is the weaker of downlink and uplink, and a low-power client is uplink-limited', () => {
  const r = heatmap(m, DEFAULT_RF, f, { ssid: 'IoT', iot: { txDbm: 4, reqDbm: -50 }, bands: ['2.4'] }), B = r.bands['2.4'];
  assert.equal(r.opts.iot.band, DEFAULT_IOT.band);
  assert.equal(r.opts.req.iot, -50);
  for (let c = 0; c < r.nc; c++) if (r.room[c] >= 0) assert.equal(B.iotLink[c], Math.min(B.primary[c], B.iotUp[c]));
  const s = B.stats.iot;
  assert.ok(s.up < s.down, `uplink ${s.up} below downlink ${s.down} for a 4 dBm client`);
  assert.equal(s.link, Math.min(s.up, s.down));
});

test('uplink is the client power at the best AP: raising the client power by 10 dB raises the uplink by 10 dB', () => {
  const lo = heatmap(m, DEFAULT_RF, f, { ssid: 'IoT', iot: { txDbm: 4 }, bands: ['2.4'] }).bands['2.4'], hi = heatmap(m, DEFAULT_RF, f, { ssid: 'IoT', iot: { txDbm: 14 }, bands: ['2.4'] }).bands['2.4'];
  const c = cell(heatmap(m, DEFAULT_RF, f, { bands: ['2.4'] }), 5.5);
  assert.ok(Math.abs(hi.iotUp[c] - lo.iotUp[c] - 10) < 1e-3);
});

test('the IoT class applies to its own band only, and without the option nothing is added', () => {
  const r = heatmap(m, DEFAULT_RF, f, { ssid: 'IoT', iot: {} }), plain = heatmap(m, DEFAULT_RF, f, { ssid: 'IoT' });
  assert.ok(r.bands['2.4'].iotLink && !r.bands['5'].iotLink);
  assert.ok(!plain.bands['2.4'].iotLink && !plain.bands['2.4'].stats.iot);
});

test('the IoT layer draws on the same stepped bands and legend as the other signal layers', () => {
  const r = heatmap(m, DEFAULT_RF, f, { ssid: 'IoT', iot: {}, bands: ['2.4'] });
  assert.equal(layerOf('iotLink'), IOT_LAYER);
  const { px } = colorize(r, '2.4', 'iotLink'); for (let c = 0; c < r.nc; c++) if (r.room[c] >= 0) assert.equal(px[c * 4 + 3], 255);
  assert.match(legend(r, '2.4', 'iotLink').title, /IoT link/);
});
