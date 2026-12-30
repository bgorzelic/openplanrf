import { test } from 'node:test';
import assert from 'node:assert/strict';
import { relativeGainDb, gainToward, samplePattern, parseMsi, PRESETS } from '../src/antenna.mjs';
import { apLevels, DEFAULT_RF } from '../src/rf.mjs';

const near = (a, b, t = 1e-6) => assert.ok(Math.abs(a - b) <= t, `${a} is not ${b}`);
const at = (azDeg, elDownDeg, r = 10) => { const e = elDownDeg * Math.PI / 180, z = azDeg * Math.PI / 180; return [r * Math.cos(e) * Math.cos(z), -r * Math.sin(e), r * Math.cos(e) * Math.sin(z)]; };
const O = [0, 0, 0];

test('a mast omni is even all the way round and weak straight below', () => {
  const m = PRESETS['omni-mast'];
  for (const az of [0, 90, 200]) near(relativeGainDb(m, O, at(az, 0)), 0);
  near(relativeGainDb(m, O, at(40, m.vBeamDeg / 2)), -3); near(relativeGainDb(m, O, at(40, 90)), -m.slaDb);
  near(gainToward(m, O, at(0, 0), 9), m.gainDbi);
});
test('the mast omni beam is as narrow as its gain requires (McDonald, Balanis eq. 2-33a)', () => {
  const m = PRESETS['omni-mast'], d = 101.5 / (m.vBeamDeg - 0.0027 * m.vBeamDeg ** 2); near(10 * Math.log10(d), m.gainDbi, 0.1);
});
test('the plain omni preset still has no pattern', () => assert.equal(relativeGainDb(PRESETS.omni, O, at(0, 80)), 0));

// A made-up antenna: 1 dB of loss per 6 degrees off the front, both cuts, as a Planet/MSI file writes it.
const cut = (f) => Array.from({ length: 360 }, (_, a) => `${a} ${f(Math.min(a, 360 - a)).toFixed(3)}`).join('\n');
const MSI = `NAME Test panel\nFREQUENCY 5500\nGAIN 10 dBd\nTILT ELECTRICAL\nHORIZONTAL 360\n${cut((d) => d / 6)}\nVERTICAL 360\n${cut((d) => d / 6)}\n`;
test('an MSI file becomes an antenna, dBd turned into dBi', () => {
  const a = parseMsi(MSI); assert.equal(a.name, 'Test panel'); near(a.gainDbi, 12.15); assert.equal(a.type, 'directional'); near(a.hBeamDeg, 36, 0.5);
  near(relativeGainDb(a, O, at(0, 0)), 0); near(relativeGainDb(a, O, at(60, 0)), -10, 1e-3); near(relativeGainDb(a, O, at(0, 30)), -5, 1e-3); near(relativeGainDb(a, O, at(180, 0)), -30, 1e-3);
});
test('a file with a missing cut or a broken number is refused', () => {
  assert.throws(() => parseMsi('NAME x\nGAIN 3 dBi\nHORIZONTAL 360\n0 0\n'), /HORIZONTAL/); assert.throws(() => parseMsi(MSI.replace('0 0.000', '0 abc')), /number/); assert.throws(() => parseMsi(MSI.replace('GAIN 10 dBd', '')), /GAIN/);
});
test('samplePattern gives unit directions already turned to the aim, peak on boresight', () => {
  const a = { ...PRESETS['sector-60'], azimuthDeg: 90, tiltDeg: 0 }, p = samplePattern(a, { stepDeg: 10 });
  assert.equal(p.db.length, p.nAz * p.nEl); assert.equal(p.dir.length, p.db.length * 3);
  let k = 0; for (let i = 0; i < p.db.length; i++) { near(Math.hypot(p.dir[3 * i], p.dir[3 * i + 1], p.dir[3 * i + 2]), 1, 1e-6); if (p.db[i] > p.db[k]) k = i; }
  near(p.db[k], 0, 1e-6); near(p.dir[3 * k + 2], 1, 1e-6); // azimuth 90 is +z
  assert.ok(samplePattern(null).db.every((x) => x === 0));
});
test('a directional AP also hears others through its pattern, so two APs hear each other equally', () => {
  const mk = (id, x, antenna) => ({ id, type: 'ap', campus: 'N', floor: 1, room: null, archetype: 'field', pos: [x, 8, 0], antenna });
  const L = apLevels([mk('a', 0, { ...PRESETS['patch-30'], azimuthDeg: 180, tiltDeg: 0 }), mk('b', 40, null)], DEFAULT_RF, { rooms: [] }, '5');
  near(L[0][1], L[1][0]); const omni = apLevels([mk('a', 0, null), mk('b', 40, null)], DEFAULT_RF, { rooms: [] }, '5'); assert.ok(L[0][1] < omni[0][1] - 10);
});
