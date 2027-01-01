import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyProfile } from '../tools/verify-profile.mjs';

// Synthetic datasheet text, not any real product.
const sources = [
  { id: 's1', text: 'Max transmit power: 2.4 GHz  23 dBm\n5 GHz 26 dBm\nAntenna gain 4.0 dBi' },
  { id: 's2', text: 'Power consumption: 21.5 W (802.3at)' },
];
const v = (value, source, quote) => ({ value, source, quote });

test('a value whose quote is in the cited source and whose number is in the quote is verified', () => {
  const draft = { radios: [{ maxTxDbm: v(23, 's1', '2.4 GHz  23 dBm') }] };
  const report = verifyProfile(draft, sources);
  assert.deepEqual(report, [['radios.0.maxTxDbm', 'verified', '23']]);
  assert.equal(draft.radios[0].maxTxDbm.value, 23);
});

test('a wrongly cited source is corrected to the source that holds the quote', () => {
  const draft = { power: { maxDrawW: v(21.5, 's1', 'consumption: 21.5 W') } };
  verifyProfile(draft, sources);
  assert.equal(draft.power.maxDrawW.source, 's2');
});

test('a quote not in any source is rejected and the value nulled with a note', () => {
  const draft = { power: { maxDrawW: v(25, 's2', 'Power consumption: 25 W') } };
  const [[, status]] = verifyProfile(draft, sources);
  assert.equal(status, 'REJECTED');
  assert.equal(draft.power.maxDrawW.value, null);
  assert.equal(draft.power.maxDrawW.source, null);
  assert.match(draft.power.maxDrawW.note, /not confirmed/);
});

test('a number that only appears inside another number is not supported (4 is not in "2.4 GHz")', () => {
  const draft = { gain: v(4, 's1', '2.4 GHz  23 dBm') };
  assert.equal(verifyProfile(draft, sources)[0][1], 'REJECTED');
  const ok = { gain: v(4, 's1', 'Antenna gain 4.0 dBi') };
  assert.equal(verifyProfile(ok, sources)[0][1], 'verified');
});

test('a text value needs its words in the quote', () => {
  assert.equal(verifyProfile({ t: v('internal omni', 's1', 'Antenna gain') }, sources)[0][1], 'REJECTED');
});

test('null values are reported empty, and the sources list is not walked', () => {
  const draft = { sixGhz: { afc: { value: null, source: null } }, sources: [{ value: 1, source: 's1' }] };
  assert.deepEqual(verifyProfile(draft, sources), [['sixGhz.afc', 'empty', '']]);
});

test('a yes or no value is confirmed by its quote being in a source, because the words true and false never are', () => {
  const draft = { sixGhz: { lowPowerIndoor: v(true, 's2', 'Power consumption') } };
  assert.deepEqual(verifyProfile(draft, sources), [['sixGhz.lowPowerIndoor', 'verified', 'true (quote found; a person must read it)']]);
  assert.equal(draft.sixGhz.lowPowerIndoor.value, true);
  assert.equal(verifyProfile({ sixGhz: { lowPowerIndoor: v(true, 's2', 'not in there') } }, sources)[0][1], 'REJECTED');
});
