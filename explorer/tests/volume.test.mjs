import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sliceHeights, volumeLayer, maskedSlice, volumeScale, packVolume } from '../src/volume-core.js';
import { heatmap, floorsOf, DEFAULT_REQ } from '../src/heatmap.js';
import { LOOKS } from '../src/looks.js';

const demo = JSON.parse(readFileSync(new URL('../model.json', import.meta.url)));
const floor = (key) => floorsOf(demo).find((f) => f.key === key);

test('slices run evenly from just above the floor to just under the ceiling', () => {
  assert.deepEqual(sliceHeights(4), [0.3, 1.175, 2.05, 2.925, 3.8]);
  for (const ceiling of [0.5, 2.4, 3, 4, 8, 20]) {
    const h = sliceHeights(ceiling), gaps = h.slice(1).map((v, i) => v - h[i]);
    assert.ok(h.length >= 3 && h.length <= 8, `${ceiling} m: ${h.length} slices`); assert.equal(h[0], 0.3);
    assert.ok(Math.max(...gaps) - Math.min(...gaps) < 0.002, 'even spacing, which the texture lookup assumes');
    if (ceiling >= 1) assert.ok(h.at(-1) < ceiling);
  }
});

test('only layers that interpolate get a volume', () => {
  for (const id of ['primary', 'secondary', 'snr', 'sinr', 'rate', 'margin']) assert.equal(volumeLayer(id)?.id, id);
  for (const id of ['channel', 'cochannel', 'heard', 'req', 'nope']) assert.equal(volumeLayer(id), null, id);
});

test('a slice is the heat map at that height, and nothing is drawn outside a room or above its ceiling', () => {
  const f = floor('N-A-1'), res = heatmap(demo, undefined, f, { clientH: 1 }), at = (h, y = 0) => maskedSlice(res, '5', 'primary', h, y);
  at(1).forEach((v, c) => (res.room[c] < 0 ? assert.ok(Number.isNaN(v)) : assert.equal(v, res.bands['5'].primary[c])));
  assert.ok(at(1).some(Number.isFinite));
  assert.ok(at(4.1).every(Number.isNaN), 'above a 4 m ceiling'); assert.ok(at(1, 4).every(Number.isNaN), 'rooms that are not on this level');
});

test('height changes the prediction: under an AP the signal is stronger nearer the ceiling', () => {
  const f = floor('N-A-1'), ap = demo.devices.find((d) => d.type === 'ap' && d.campus === 'N' && d.building === 'A' && d.floor === 1);
  const level = (h) => { const r = heatmap(demo, undefined, f, { clientH: h }), c = Math.floor((ap.pos[2] - r.z0) / r.cell) * r.nx + Math.floor((ap.pos[0] - r.x0) / r.cell); return r.bands['5'].primary[c]; };
  assert.ok(level(2.05) > level(0.3) + 1);
});

test('volume colours step in 5 dB either side of the requirement, which sits in the middle, in both looks', () => {
  const res = heatmap(demo, undefined, floor('N-A-1'));
  for (const look of ['light', 'dark']) {
    const s = volumeScale(res, '5', 'primary', look), req = DEFAULT_REQ.primary;
    assert.equal(s.stepped, true); assert.equal((req - s.lo) / (s.hi - s.lo), 0.5); assert.equal(s.colors.length, 7);
    const shaderBand = (dbm) => Math.max(0, Math.min(5, Math.floor(((dbm - s.lo) / (s.hi - s.lo)) * 8 - 1))); // colour() in volume.js
    [-11, -7.5, -2.5, 2.5, 7.5, 11].forEach((x, i) => assert.equal(s.colors[shaderBand(req + x)], LOOKS[look].volume[i], `${look} ${x}`));
    const rate = volumeScale(res, '5', 'rate', look); assert.equal(rate.stepped, false); assert.equal(rate.lo, 0); assert.ok(rate.hi > 100); assert.equal(rate.colors.length, 7, 'the shader takes seven');
  }
});

test('packing: clamped bytes, a zero mask where nothing is predicted, heights stacked in order', () => {
  const d = packVolume([Float32Array.of(-87, -67, NaN), Float32Array.of(-47, -20, -120)], { lo: -87, hi: -47 });
  assert.deepEqual([...d], [0, 255, 128, 255, 0, 0, 255, 255, 255, 255, 0, 255]);
});
