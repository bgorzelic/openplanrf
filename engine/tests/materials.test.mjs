import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slabLossDb, permittivity, P2040 } from '../src/materials.mjs';

// Reference values computed independently from the same P.2040-4 equations (scratchpad calc/p2040.py), normal incidence
const REF = [
  ['plasterboard', 0.0125, 2.4, 1.07], ['plasterboard', 0.0125, 5.5, 1.01], ['plasterboard', 0.025, 5.5, 1.98],
  ['brick', 0.1, 2.4, 3.03], ['brick', 0.1, 5.5, 3.63], ['brick', 0.1, 6.5, 4.09],
  ['concrete', 0.1, 5.5, 14.03], ['concrete', 0.2, 5.5, 26.48], ['concrete', 0.2, 6.5, 29.97],
  ['glass', 0.006, 5.5, 3.28], ['wood', 0.04, 5.5, 1.45],
];
test('slab loss reproduces the independent P.2040 calculation within 0.05 dB', () => {
  for (const [m, d, f, want] of REF) assert.ok(Math.abs(slabLossDb(m, d, f) - want) < 0.05, `${m} ${d} m ${f} GHz: ${slabLossDb(m, d, f).toFixed(2)} vs ${want}`);
});
test('permittivity follows a f^b and the conductivity term', () => { const e = permittivity('concrete', 5.5); assert.equal(e.re, 5.24); assert.ok(Math.abs(e.im + (17.98 * 0.0462 * 5.5 ** 0.7822) / 5.5) < 1e-12); });
test('thicker lossy slab loses more; metal blocks', () => {
  assert.ok(slabLossDb('concrete', 0.2, 5.5) > slabLossDb('concrete', 0.1, 5.5)); assert.ok(slabLossDb('metal', 0.001, 5.5) > 60);
});
test('TE and TM agree at normal incidence; oblique incidence differs', () => {
  assert.ok(Math.abs(slabLossDb('brick', 0.1, 5.5, 0, 'TE') - slabLossDb('brick', 0.1, 5.5, 0, 'TM')) < 1e-9);
  assert.ok(Math.abs(slabLossDb('brick', 0.1, 5.5, 45, 'TE') - slabLossDb('brick', 0.1, 5.5, 45, 'TM')) > 0.1);
});
test('every material row carries its valid range', () => { for (const [k, m] of Object.entries(P2040)) assert.equal(m.range.length, 2, k); });
