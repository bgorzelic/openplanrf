import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pathGeometry, pathLossDb, DEFAULT_RF, AP_GAIN } from '../src/rf.mjs';
import { PRESETS } from '../src/antenna.mjs';

const at = (x, more = {}) => ({ id: `a${x}`, pos: [x, 2.7, 0], floor: 1, campus: 'N', ...more }), pt = { pos: [0, 1, 0], floor: 1, campus: 'N' };
const loss = (rx, tx, band) => pathLossDb(pathGeometry(rx, tx), band, DEFAULT_RF), near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
const gains = { '2.4': 3, '5': 6.5, '6': 8 };

test("an access point's own peak gain replaces the reference gain, band by band", () => {
  for (const b of ['2.4', '5', '6']) near(loss(pt, at(10, { gains }), b), loss(pt, at(10), b) - (gains[b] - AP_GAIN[b]));
});
test('a band with no published gain keeps the reference gain', () => {
  const some = at(10, { gains: { '5': 6.5 } });
  near(loss(pt, some, '6'), loss(pt, at(10), '6')); near(loss(pt, some, '5'), loss(pt, at(10), '5') - 1.2);
});
test('between two access points the gain counts at both ends', () => {
  near(loss(at(0, { gains }), at(10, { gains }), '5'), loss(at(0), at(10), '5') - 2 * (6.5 - AP_GAIN['5']));
});
test('an antenna with a pattern uses its own gain, not the model gain', () => {
  const antenna = { ...PRESETS['omni-mast'] };
  near(loss(pt, at(10, { antenna, gains }), '5'), loss(pt, at(10, { antenna }), '5'));
});
test('an access point without gains gives the same geometry as before', () => {
  assert.equal('peak' in pathGeometry(pt, at(10)), false);
});
