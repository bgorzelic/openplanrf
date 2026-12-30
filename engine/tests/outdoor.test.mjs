import { test } from 'node:test';
import assert from 'node:assert/strict';
import { p1411, p2109, fsplDb, ninv, foliageDb, foliageGammaDbPerM, outdoorRangeM } from '../src/outdoor.mjs';

// Reference values computed independently from the same ITU equations (research note, 2026-10-30)
const near = (a, b, tol = 0.15) => Math.abs(a - b) <= tol;
test('P.1411 LoS at 100 m matches the reference: 80.6 / 87.9 / 89.4 dB', () => {
  for (const [f, want] of [[2.44, 80.6], [5.5, 87.9], [6.5, 89.4]]) assert.ok(near(p1411(100, f).lossDb, want), `${f}: ${p1411(100, f).lossDb}`);
});
test('P.1411 NLoS at 5.5 GHz, 50/100/250 m, per environment', () => {
  const ref = { highrise: [96.1, 107.4, 122.2], suburban: [98.7, 112.3, 130.3], residential: [85.3, 94.3, 106.3] };
  for (const [env, vals] of Object.entries(ref)) [50, 100, 250].forEach((d, i) => assert.ok(near(p1411(d, 5.5, { los: false, env }).lossDb, vals[i]), `${env} ${d}: ${p1411(d, 5.5, { los: false, env }).lossDb}`));
});
test('P.1411 is never below free space, and falls back to free space under the table range', () => {
  assert.ok(near(p1411(2, 5.5).lossDb, fsplDb(2, 5.5), 1e-9)); for (const d of [5, 20, 100, 400]) assert.ok(p1411(d, 5.5, { los: false }).lossDb >= fsplDb(d, 5.5));
});
test('P.2109 building entry loss matches the reference table (p10 / p50 / p90)', () => {
  const ref = { traditional: { 2.44: [5.8, 15.2, 27.7], 5.5: [6.0, 16.5, 30.2], 6.5: [6.1, 16.8, 30.7] }, thermal: { 2.44: [16.6, 30.6, 47.9], 5.5: [16.6, 31.8, 51.6], 6.5: [16.7, 32.3, 52.7] } };
  for (const [type, byF] of Object.entries(ref)) for (const [f, vals] of Object.entries(byF)) [0.1, 0.5, 0.9].forEach((p, i) => assert.ok(near(p2109(+f, { type, p }), vals[i]), `${type} ${f} p${p}: ${p2109(+f, { type, p })}`));
});
test('inverse normal is accurate', () => { assert.ok(near(ninv(0.9), 1.2816, 1e-4)); assert.ok(near(ninv(0.5), 0, 1e-12)); assert.ok(near(ninv(0.025), -1.96, 1e-3)); });
test('foliage: grows with depth toward Am, gamma rises with frequency', () => {
  assert.ok(foliageDb(5, 5.5, 46) < foliageDb(20, 5.5, 46)); assert.ok(foliageDb(500, 5.5, 46) <= 46); assert.ok(foliageGammaDbPerM(5.5) > foliageGammaDbPerM(2.44)); assert.ok(near(foliageGammaDbPerM(5.5), 1.1, 1e-9));
});
test('outdoor range is uplink-limited by default and shrinks with a stricter target', () => {
  const a = outdoorRangeM(), b = outdoorRangeM({ targetDbm: -60 }); assert.equal(a.limitedBy, 'uplink'); assert.ok(b.rangeM < a.rangeM); assert.ok(a.rangeM > 20 && a.rangeM < 120, String(a.rangeM));
});
