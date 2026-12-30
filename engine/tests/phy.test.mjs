import { test } from 'node:test';
import assert from 'node:assert/strict';
import { phyRateMbps, thermalNoiseDbm, maxMcs, linkReport, airtimeLoad, MCS, reqSinrDb, mcsForSinr, aciRejectionDb, ACR_VHT } from '../src/phy.mjs';
const near = (a, b, e = 0.6) => assert.ok(Math.abs(a - b) <= e, `${a} vs ${b}`);

test('PHY rates match published HE/EHT values (IEEE 802.11ax/be tables)', () => {
  near(phyRateMbps(11, { widthMHz: 20, nss: 1 }), 143.4);   // HE 20 MHz MCS11 1SS 0.8 us GI
  near(phyRateMbps(11, { widthMHz: 80, nss: 2 }), 1200.9);  // HE 80 MHz MCS11 2SS
  near(phyRateMbps(13, { widthMHz: 20, nss: 1 }), 172.1);   // EHT 20 MHz MCS13 1SS
  near(phyRateMbps(13, { widthMHz: 160, nss: 2 }), 2882.4); // EHT 160 MHz MCS13 2SS
});
test('cross-check against the A1 spec sheet in work/claude/intel-hardware.md: 2.4 GHz 286 Mbps and 5 GHz 1200 Mbps', () => {
  near(phyRateMbps(11, { widthMHz: 20, nss: 2 }), 286, 1);   // sheet: 2.4 GHz 2x2 20 MHz, 286 Mbps
  near(phyRateMbps(11, { widthMHz: 80, nss: 2 }), 1200, 1.5); // sheet: 5 GHz 11ax 1200 Mbps
});
test('thermal noise: -174 dBm/Hz plus bandwidth plus noise figure', () => {
  near(thermalNoiseDbm(20, 0), -101.0, 0.05); near(thermalNoiseDbm(20, 7), -94.0, 0.05); near(thermalNoiseDbm(40, 7), -91.0, 0.1);
});
test('MCS thresholds widen by 3 dB per doubling of channel width', () => {
  assert.equal(maxMcs(-64, { widthMHz: 20 }), 7); assert.equal(maxMcs(-64, { widthMHz: 40 }), 4); // MCS5 needs -63 dBm at 40 MHz, so -64 reaches MCS4
  assert.equal(maxMcs(-90), -1);
});
test('SINR drops with a same-channel interferer and can lower the MCS', () => {
  const clean = linkReport({ rssi: -60, widthMHz: 20, nss: 2 }), dirty = linkReport({ rssi: -60, widthMHz: 20, nss: 2, interferersDbm: [-68] });
  assert.ok(dirty.sinrDb < clean.sinrDb - 3 && dirty.mcs <= clean.mcs && dirty.phyMbps <= clean.phyMbps);
  near(clean.snrDb, 34, 0.1);
});
test('margin models clients that beat the spec minimum', () => {
  assert.ok(maxMcs(-67, { widthMHz: 20, margin: 6 }) > maxMcs(-67, { widthMHz: 20, margin: 0 }));
});
test('airtime load: more clients or demand means a higher load, unusable cell is infinite', () => {
  assert.equal(airtimeLoad({ clients: 30, perClientMbps: 2, usableMbps: 60 }), 1);
  assert.ok(airtimeLoad({ clients: 30, perClientMbps: 2, usableMbps: 0 }) === Infinity);
});
test('MCS from SINR: with NF 7 and no interference it equals the sensitivity rule; raising NF never raises the MCS', () => {
  for (let r = -95.25; r <= -40; r += 0.5) for (const w of [20, 40, 80]) { // off the integer thresholds: the sensitivity rule widens 3 dB per doubling, thermal noise 3.01
    assert.equal(linkReport({ rssi: r, widthMHz: w, margin: 6 }).mcs, maxMcs(r, { widthMHz: w, margin: 6 }), `${r} dBm ${w} MHz`);
    let prev = 99; for (let nf = 3; nf <= 25; nf++) { const m = linkReport({ rssi: r, widthMHz: w, margin: 6, nf }).mcs; assert.ok(m <= prev); prev = m; }
  }
  near(reqSinrDb(0), 12, 0.05); near(reqSinrDb(11, 6), 36, 0.05);
});
test('more interference never raises the MCS (the old code subtracted SINR loss from RSSI and rewarded a higher noise floor)', () => {
  const a = linkReport({ rssi: -60, nf: 7, interferersDbm: [-85] }), b = linkReport({ rssi: -60, nf: 17, interferersDbm: [-85] });
  assert.ok(b.mcs <= a.mcs && b.sinrDb < a.sinrDb);
});
test('VHT rates: published 802.11ac values, below HE at the same MCS and signal', () => {
  near(phyRateMbps(8, { widthMHz: 20, nss: 2, std: 'ac' }), 156); near(phyRateMbps(9, { widthMHz: 80, nss: 2, std: 'ac' }), 780); near(phyRateMbps(9, { widthMHz: 40, nss: 1, std: 'ac' }), 180);
  for (const r of [-75, -65, -55, -45]) { const ac = linkReport({ rssi: r, std: 'ac' }), ax = linkReport({ rssi: r, std: 'ax' }); assert.ok(ac.phyMbps <= ax.phyMbps, `${r}`); if (ax.phyMbps > 0) assert.ok(ac.phyMbps < ax.phyMbps); }
  assert.equal(linkReport({ rssi: -30, widthMHz: 20, std: 'ac' }).mcs, 8); assert.equal(linkReport({ rssi: -30, widthMHz: 40, std: 'ac' }).mcs, 9);
  assert.equal(mcsForSinr(60, { std: 'be' }), 13); assert.equal(mcsForSinr(60, { std: 'ax' }), 11);
});
test('adjacent-channel rejection: the VHT table encodes one MCS-independent attenuation, 25 dB adjacent and 41 dB further at 6 dB margin', () => {
  for (let i = 0; i < 10; i++) { assert.equal(ACR_VHT.adjacent[i] + MCS[i][3], -66); assert.equal(ACR_VHT.nonadjacent[i] + MCS[i][3], -50); }
  near(aciRejectionDb(1), 25, 0.05); near(aciRejectionDb(2), 41, 0.05); assert.equal(aciRejectionDb(0), 0);
});
test('table sanity: 14 MCS entries, ascending modulation and sensitivity', () => {
  assert.equal(MCS.length, 14); for (let i = 1; i < MCS.length; i++) assert.ok(MCS[i][3] > MCS[i - 1][3]);
});
