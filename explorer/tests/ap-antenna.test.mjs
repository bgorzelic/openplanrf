import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { withPattern, withAim, sameModelIds, patternSummary } from '../src/ap-antenna.js';
import { withApModel } from '../src/ap-models.js';
import { parseAnt } from '../../engine/src/antenna.mjs';
import { heatmap, floorsOf, ASSUMPTIONS } from '../src/heatmap.js';
import { primaryCoverage } from '../src/coverage-check.js';
import { buildObservations, calibrationFingerprint } from '../src/calibration.js';
import { patternText } from '../src/radio3d.js';
import { DEFAULT_RF } from '../../engine/src/rf.mjs';
import { buildReport } from '../src/report.js';

const model = JSON.parse(readFileSync(new URL('../model.json', import.meta.url), 'utf8')), one = model.devices.find((d) => d.type === 'ap');
const even = parseAnt(Array(720).fill('-0').join('\n'), { gainDbi: 7.3, name: 'made-up.ant' }); // even in every direction, 2 dB above the reference at 5 GHz
const all = model.devices.filter((d) => d.type === 'ap').map((d) => d.id), dev = (m) => m.devices.find((d) => d.id === one.id);

test('a pattern goes on one band of the chosen access points and can be taken off again', () => {
  const before = JSON.stringify(model), m = withPattern(model, [one.id], '5', even); assert.equal(JSON.stringify(model), before);
  assert.deepEqual(Object.keys(dev(m).antenna.byBand), ['5']); assert.deepEqual(dev(withPattern(m, [one.id], '6', even)).antenna.byBand['5'], even);
  assert.deepEqual(withPattern(m, [one.id], '5', null), model);
});
test('an access point that already has a whole-antenna pattern refuses a file, so its aim is not lost unseen', () => {
  const m = { ...model, devices: model.devices.map((d) => (d.id === one.id ? { ...d, antenna: { type: 'directional', gainDbi: 12, hBeamDeg: 60, vBeamDeg: 60 } } : d)) };
  assert.throws(() => withPattern(m, [one.id], '5', even), /already has/);
  assert.throws(() => withPattern(model, [model.devices.find((d) => d.type === 'access-switch').id], '5', even), /not an access point/); assert.throws(() => withPattern(model, [one.id], '7', even), /band/);
});
test('the aim is turned into a whole circle and kept with the files', () => {
  const a = dev(withAim(withPattern(model, [one.id], '5', even), [one.id], { azimuthDeg: -90, tiltDeg: 10 })).antenna; assert.equal(a.azimuthDeg, 270); assert.equal(a.tiltDeg, 10); assert.ok(a.byBand['5']);
  assert.throws(() => withAim(model, [one.id], { azimuthDeg: 0, tiltDeg: 0 }), /no pattern file/); assert.throws(() => withAim(withPattern(model, [one.id], '5', even), [one.id], { azimuthDeg: NaN, tiltDeg: 0 }), /number/);
});
test('the heatmap, the coverage check and a calibration reading all follow the file, on its band only', () => {
  const m = withPattern(model, all, '5', even), f = floorsOf(model).find((x) => x.campus === one.campus && x.building === one.building && x.floor === one.floor), o = { cell: 3, bands: ['5', '6'] };
  const a = heatmap(model, undefined, f, o), b = heatmap(m, undefined, f, o); let n = 0;
  for (const [band, step] of [['5', 2], ['6', 0]]) a.bands[band].primary.forEach((v, i) => { if (Number.isFinite(v)) { n++; assert.ok(Math.abs(b.bands[band].primary[i] - v - step) < 1e-3, `${band} GHz cell ${i}`); } }); assert.ok(n > 100);
  const cov = (x) => primaryCoverage(x, { target: -50 }).map((q) => q.pct); assert.notDeepEqual(cov(m), cov(model));
  const r = { row: 1, ap: one.id, band: '5', rssi: -50, floor: one.floor, x: one.pos[0] + 3, y: one.pos[2] }, fixed = (x, band) => buildObservations(x, [{ ...r, band }], DEFAULT_RF).obs[0].fixedDb;
  assert.ok(Math.abs(fixed(model, '5') - fixed(m, '5') - 2) < 1e-9); assert.ok(Math.abs(fixed(model, '6') - fixed(m, '6')) < 1e-9);
  assert.notEqual(calibrationFingerprint(model), calibrationFingerprint(m));
});
test('a model and a file work together, and a saved design keeps both', () => {
  const m = withPattern(withApModel(model, [one.id], 'Juniper AP47'), [one.id], '5', even), back = JSON.parse(JSON.stringify(m));
  assert.deepEqual(back, m); assert.equal(dev(back).gains['6'], 6); assert.deepEqual(sameModelIds(m, one.id), [one.id]); assert.equal(sameModelIds(model, one.id).length, all.length);
  assert.ok(dev(withApModel(m, [one.id], null)).antenna.byBand['5']);
});
test('the words say which bands have a file and which way the file points', () => {
  assert.equal(patternSummary(dev(model)), null);
  const low = parseAnt([...Array(360).fill(-3), ...Array.from({ length: 360 }, (_, i) => (i === 180 ? 0 : -3))].join('\n'), { gainDbi: 6, name: 'down.ant' });
  assert.match(patternSummary(dev(withPattern(model, [one.id], '5', low)))[0], /5 GHz: down\.ant, peak 6 dBi, strongest 90° below the horizon/);
  const a = { byBand: { '5': low } }; assert.match(patternText(a, '5'), /Peak gain 6 dBi/); assert.match(patternText(a, '6'), /even in every direction/); assert.doesNotMatch(patternText(a, '5'), /even all the way round/);
  assert.match(ASSUMPTIONS(undefined, undefined, withPattern(model, [one.id], '5', low)).join('\n'), /cuts from a pattern file/);
  assert.match(buildReport(withPattern(model, [one.id], '5', low)), /pattern file/);
});
