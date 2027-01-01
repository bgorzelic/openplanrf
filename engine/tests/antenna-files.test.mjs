import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAnt, parsePattern, parseMsi, relativeGainDb, antennaFor, hasPattern, samplePattern } from '../src/antenna.mjs';
import { pathGeometry, pathLossDb, DEFAULT_RF, AP_GAIN } from '../src/rf.mjs';

const near = (a, b, t = 1e-6) => assert.ok(Math.abs(a - b) <= t, `${a} is not ${b}`), O = [0, 0, 0], rad = Math.PI / 180;
const at = (azDeg, downDeg, r = 10) => [r * Math.cos(downDeg * rad) * Math.cos(azDeg * rad), -r * Math.sin(downDeg * rad), r * Math.cos(downDeg * rad) * Math.sin(azDeg * rad)];
// Made-up antennas, not any product. h(clockwise from north), v(down from the north horizon, over the nadir, 180 = south horizon), relative dB.
const ant = (h, v) => [...Array.from({ length: 360 }, (_, i) => h(i)), ...Array.from({ length: 360 }, (_, i) => v((i + 270) % 360))].map((x) => x.toFixed(2)).join('\n') + '\n';
const off = (a) => Math.min(a, 360 - a), PANEL = ant((a) => -off(a) / 6, (a) => -off(a) / 6);
// A ceiling unit: even round, 2 dB below its peak at the horizon, the peak 45 degrees down, weak straight up.
const CEILING = ant(() => -2, (a) => (a > 180 ? -2 - 10 * Math.sin((a - 180) * rad) : -2 + 2 * Math.sin(2 * (a > 90 ? 180 - a : a) * rad)));

test('an .ant file becomes an antenna with the gain given for it', () => {
  const a = parseAnt(PANEL, { gainDbi: 9, name: 'panel' });
  assert.equal(a.type, 'directional'); assert.equal(a.name, 'panel'); assert.equal(a.gainDbi, 9); near(a.hBeamDeg, 36, 0.5);
  near(relativeGainDb(a, O, at(0, 0)), 0); near(relativeGainDb(a, O, at(60, 0)), -10, 0.06); near(relativeGainDb(a, O, at(0, 30)), -5, 0.06);
});
test('the first half runs clockwise as the plan does, and the second from straight up over the front to straight down', () => {
  const a = parseAnt(ant((d) => (d < 180 ? -d / 18 : -10 + (d - 180) / 18 * 0.5 + 0), (d) => (d <= 90 ? -d / 9 : d <= 180 ? -10 : d <= 270 ? -10 - (d - 180) / 9 : -20 + (d - 270) * 20 / 90)), { gainDbi: 5 });
  near(relativeGainDb(a, O, at(90, 0)), -5, 0.06); // a quarter turn clockwise: +x to +z, which is down the plan
  near(relativeGainDb(a, O, at(0, 45)), -5, 0.06); near(relativeGainDb(a, O, at(0, -45)), -10, 0.06);
});
test('a ceiling antenna is kept as one that is even round, strongest below; flipping turns it over', () => {
  const a = parseAnt(CEILING, { gainDbi: 6 }), b = parseAnt(CEILING, { gainDbi: 6, flipVertical: true });
  assert.equal(a.type, 'omni'); assert.ok(hasPattern(a)); near(relativeGainDb(a, O, at(0, 45)), 0, 0.06); near(relativeGainDb(a, O, at(120, 45)), 0, 0.06);
  assert.ok(relativeGainDb(a, O, at(0, -80)) < -11); assert.ok(relativeGainDb(b, O, at(0, 80)) < -11); near(relativeGainDb(b, O, at(0, -45)), 0, 0.06);
  assert.equal(a.peakDownDeg, 45); assert.equal(b.peakDownDeg, -45);
});
test('levels are taken from the strongest value, whatever it is written as', () => {
  const up = PANEL.trim().split('\n').map((x) => +x + 7).join('\n'); assert.deepEqual(parseAnt(up, { gainDbi: 9 }).cuts, parseAnt(PANEL, { gainDbi: 9 }).cuts);
});
test('a file that is not an .ant file is refused with the reason', () => {
  assert.throws(() => parseAnt('1\n2\n', { gainDbi: 5 }), /720/); assert.throws(() => parseAnt(PANEL.replace('-1.00', 'x'), { gainDbi: 5 }), /not a number/);
  assert.throws(() => parseAnt(PANEL, {}), /peak gain/); assert.throws(() => parseAnt(PANEL, { gainDbi: 400 }), /peak gain/);
  const lines = PANEL.trim().split('\n'); lines[0] = '-9'; assert.throws(() => parseAnt(lines.join('\n'), { gainDbi: 5 }), /do not meet/);
});
test('parsePattern tells the two formats apart by their text', () => {
  const rows = Array.from({ length: 360 }, (_, a) => `${a} ${off(a) / 6}`).join('\n'), msi = `NAME m\nGAIN 8 dBi\nHORIZONTAL 360\n${rows}\nVERTICAL 360\n${rows}\n`;
  assert.deepEqual(parsePattern(msi, {}), parseMsi(msi)); assert.equal(parsePattern(PANEL, { gainDbi: 9 }).gainDbi, 9);
  assert.throws(() => parsePattern('hello', { gainDbi: 9 }), /720/);
});

const AP = (more) => ({ id: 'a', pos: [10, 2.7, 0], floor: 1, campus: 'N', ...more }), pt = { pos: [0, 1, 0], floor: 1, campus: 'N' };
const loss = (tx, b) => pathLossDb(pathGeometry(pt, tx), b, DEFAULT_RF);
test('a file per band counts on its own band only; the others stay even, at the model gain or the reference gain', () => {
  const five = parseAnt(PANEL, { gainDbi: 9 }), antenna = { byBand: { '5': five }, azimuthDeg: 90 }, plain = AP();
  const rel = relativeGainDb({ ...five, azimuthDeg: 90 }, AP().pos, pt.pos); assert.ok(rel < -10);
  near(loss(AP({ antenna }), '5'), loss(plain, '5') - (9 - AP_GAIN['5']) - rel); near(loss(AP({ antenna }), '6'), loss(plain, '6'));
  near(loss(AP({ antenna, gains: { '5': 6, '6': 7 } }), '6'), loss(plain, '6') - (7 - AP_GAIN['6'])); near(loss(AP({ antenna, gains: { '5': 6, '6': 7 } }), '5'), loss(AP({ antenna }), '5'));
});
test('antennaFor gives the antenna of a band with its aim, and passes a single antenna through', () => {
  const five = parseAnt(PANEL, { gainDbi: 9 }), a = { byBand: { '5': five }, azimuthDeg: 90, tiltDeg: 4 };
  assert.equal(antennaFor(a, '5').tiltDeg, 4); assert.equal(antennaFor(a, '5').gainDbi, 9); assert.equal(antennaFor(a, '6'), null); assert.ok(hasPattern(a)); assert.ok(!hasPattern({ byBand: {} }));
  const one = { type: 'directional' }; assert.equal(antennaFor(one, '6'), one); assert.equal(antennaFor(undefined, '5'), undefined);
  assert.equal(samplePattern(antennaFor(a, '5')).gainDbi, 9);
});
