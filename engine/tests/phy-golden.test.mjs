// The JavaScript PHY against the published values the Rust kernel is also tested on (engine/rf-kernel/fixtures/phy-golden.json).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { phyRateMbps, MCS, vhtValid, mcsForSinr, stdMaxMcs } from '../src/phy.mjs';

const golden = JSON.parse(readFileSync(new URL('../rf-kernel/fixtures/phy-golden.json', import.meta.url)));
const STD = { vht: 'ac', he: 'ax', eht: 'be' };

test('published VHT, HE and EHT rates match', () => {
  for (const r of golden.rates.filter((x) => STD[x.gen])) {
    const got = phyRateMbps(r.mcs, { widthMHz: r.width, nss: r.nss, gi: r.gi, std: STD[r.gen] });
    assert.ok(Math.abs(got - r.mbps) < 0.06, `${r.gen} ${r.width} MHz ${r.nss}ss MCS${r.mcs}: ${got} vs ${r.mbps}`);
  }
});

test('published invalid VHT combinations are rejected', () => {
  for (const r of golden.invalid) assert.equal(vhtValid(r.width, r.nss, r.mcs), false, `${r.width} MHz ${r.nss}ss MCS${r.mcs}`);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].filter((n) => vhtValid(20, n, 9)), [3, 6]);
});

test('published sensitivities match, including EHT MCS13 at -46 dBm', () => {
  for (const r of golden.sensitivity) {
    const got = MCS[r.mcs][3] + 3 * Math.log2(r.width / 20);
    assert.equal(got, r.dbm, `${r.gen} ${r.width} MHz MCS${r.mcs}`);
  }
});

test('MCS selection never picks an undefined VHT rate', () => {
  assert.equal(stdMaxMcs('ac', 20, 3), 9); assert.equal(stdMaxMcs('ac', 20, 2), 8);
  assert.equal(mcsForSinr(60, { std: 'ac', widthMHz: 20, nss: 1 }), 8);
  assert.equal(mcsForSinr(60, { std: 'ac', widthMHz: 20, nss: 3 }), 9);
  assert.equal(mcsForSinr(60, { std: 'ac', widthMHz: 80, nss: 6 }), 8, '80 MHz, 6 streams has no MCS9');
  // 80 MHz, 3 streams at an SINR that reaches MCS6 but not MCS7 falls back to MCS5, since MCS6 is undefined there.
  const s6 = MCS[6][3] + 94; assert.equal(mcsForSinr(s6 + 0.1, { std: 'ac', widthMHz: 80, nss: 3 }), 5);
});
