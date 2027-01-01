import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseReadings, buildObservations, calibrate, applyCalibration, clearCalibration, calibrationLabel, scatterNote, P1238_SCATTER, POINT_FLOOR } from '../src/calibration.js';
import { DEFAULT_RF, pathGeometry, pathLossDb, apTxDbm, AP_GAIN, attachWalls } from '../../engine/src/rf.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const load = () => JSON.parse(readFileSync(join(root, 'model.json'), 'utf8'));
const rng = (s) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

// Synthetic readings from a hidden model, produced with the explorer's own loss function: what the fit must recover.
const HIDDEN = { ...DEFAULT_RF, pathN: { '2.4': 3, '5': 3.6, '6': 3 }, levelOff: { '2.4': 0, '5': -3, '6': 0 }, wallScale: 1.5 };
function synthCsv(m, count, seed, truth = HIDDEN, sigma = 2.5) {
  attachWalls(m);
  const r = rng(seed), aps = m.devices.filter((d) => d.type === 'ap'), rows = ['x_m,y_m,floor,band,rssi,ap'];
  while (rows.length <= count) {
    const ap = aps[Math.floor(r() * aps.length)], room = m.rooms.find((q) => q.campus === ap.campus && q.building === ap.building && q.floor === ap.floor && q.name === ap.room);
    const x = ap.pos[0] + (r() - 0.5) * 36, z = ap.pos[2] + (r() - 0.5) * 36;
    const home = m.rooms.find((q) => q.campus === ap.campus && q.building === ap.building && q.floor === ap.floor && x >= q.box[0] && x < q.box[0] + q.box[3] && z >= q.box[2] && z < q.box[2] + q.box[5]);
    if (!home || Math.hypot(x - ap.pos[0], z - ap.pos[2]) < 2) continue;
    const g = pathGeometry({ pos: [x, home.box[1] + 1, z], floor: ap.floor, campus: ap.campus, building: ap.building, room: home.name }, ap, m.rooms);
    const rssi = apTxDbm(ap, m, '5') + AP_GAIN['5'] - pathLossDb(g, '5', truth) + gauss(r) * sigma;
    rows.push([x.toFixed(2), z.toFixed(2), ap.floor, '5', rssi.toFixed(1), ap.id].join(','));
  }
  return rows.join('\n');
}

test('the CSV needs position, band, rssi and an AP that exists; bad rows are named, not swallowed', () => {
  const m = load(), ap = m.devices.find((d) => d.type === 'ap').id;
  const ok = parseReadings(`x_m,y_m,floor,band,rssi,ap\n4,5,1,5,-61,${ap}\n6,5,1,5,-66,${ap}`, m);
  assert.equal(ok.readings.length, 2); assert.deepEqual(ok.rejected, []);
  const bad = parseReadings(`x_m,y_m,floor,band,rssi,ap\n4,5,1,5,-61,${ap}\n4,5,1,5,-61,NO-SUCH-AP\n4,5,1,7,-61,${ap}\n4,5,1,5,40,${ap}`, m);
  assert.equal(bad.readings.length, 1); assert.equal(bad.rejected.length, 3);
  assert.match(bad.rejected.map((x) => x.why).join('|'), /NO-SUCH-AP/);
  assert.throws(() => parseReadings('x_m,y_m,band,rssi\n1,2,5,-60', m), /"ap" column/);
});

test('observations use the heatmap geometry: predicted level equals the engine prediction with default settings', async () => {
  const { predict, DEFAULTS } = await import('../../engine/src/calibrate.mjs');
  const m = load(); attachWalls(m);
  const { readings } = parseReadings(synthCsv(m, 40, 3, DEFAULT_RF), m), { obs } = buildObservations(m, readings, DEFAULT_RF);
  assert.equal(obs.length, 40);
  const ap = Object.fromEntries(m.devices.map((d) => [d.id, d]));
  obs.forEach((o) => {
    const g = pathGeometry(o.pt, ap[o.ap], m.rooms), want = apTxDbm(ap[o.ap], m, '5') + AP_GAIN['5'] - pathLossDb(g, '5', DEFAULT_RF);
    assert.ok(Math.abs(predict(o, DEFAULTS) - want) < 1e-9, `${predict(o, DEFAULTS)} vs ${want}`);
  });
});

test('with no calibration set, path loss is exactly what it was', () => {
  const m = load(); attachWalls(m);
  const ap = m.devices.find((d) => d.type === 'ap'), pt = { pos: [10, 1, 10], floor: ap.floor, campus: ap.campus, building: ap.building, room: 'A101' };
  const g = pathGeometry(pt, ap, m.rooms);
  assert.equal(pathLossDb(g, '5', DEFAULT_RF), pathLossDb(g, '5', { ...DEFAULT_RF, pathN: { '5': 3 }, levelOff: { '5': 0 }, wallScale: 1 }));
});

test('the fit recovers a hidden model, applying it lowers held-out error, and the result is labelled calibrated', () => {
  const m = load(), { readings } = parseReadings(synthCsv(m, 300, 5), m), res = calibrate(m, readings, DEFAULT_RF);
  assert.ok(res.heldOut.calibrated.rmse < res.heldOut.uncalibrated.rmse - 1, `${res.heldOut.calibrated.rmse} vs ${res.heldOut.uncalibrated.rmse}`);
  assert.ok(res.after.rmse < res.before.rmse);
  assert.equal(res.calibrated, true); assert.ok(res.n >= POINT_FLOOR);
  assert.ok(Math.abs(res.params.wallScale - 1.5) < 0.4, `wallScale ${res.params.wallScale}`);
  const s = applyCalibration({ ...DEFAULT_RF }, res);
  assert.ok(s.pathN && s.levelOff && s.wallScale && s.calInfo);
  assert.match(calibrationLabel(s), /Calibrated.*300 readings.*5 GHz.*held-out/i);
  const back = clearCalibration(s);
  assert.deepEqual(back, DEFAULT_RF); assert.match(calibrationLabel(back), /uncalibrated/i);
});

test('too few readings: the numbers are shown but the label stays uncalibrated, with the reason', () => {
  const m = load(), { readings } = parseReadings(synthCsv(m, 60, 9), m), res = calibrate(m, readings, DEFAULT_RF);
  assert.equal(res.calibrated, false);
  assert.ok(res.reasons.some((x) => new RegExp(`${POINT_FLOOR}`).test(x)), res.reasons.join(' | '));
  const s = applyCalibration({ ...DEFAULT_RF }, res);
  assert.match(calibrationLabel(s), /uncalibrated/i);
});

test('a band with too few readings is not fitted and never relabelled', () => {
  const m = load(), csv = synthCsv(m, 200, 4), ap = m.devices.find((d) => d.type === 'ap').id;
  const { readings } = parseReadings(csv + `\n5,5,1,2.4,-60,${ap}\n6,5,1,2.4,-63,${ap}`, m), res = calibrate(m, readings, DEFAULT_RF);
  assert.ok(res.notes.some((x) => /2\.4/.test(x) && /not fitted/i.test(x)));
  assert.equal(res.params.n['2.4'], 3); assert.equal(res.params.offset['2.4'], 0);
  const label = calibrationLabel(applyCalibration({ ...DEFAULT_RF }, res));
  assert.match(label, /5 GHz/); assert.ok(!/2\.4 GHz/.test(label), label);
});

test('the uncalibrated label quotes the sourced indoor scatter, and a calibrated label does not', () => {
  assert.deepEqual([P1238_SCATTER.min, P1238_SCATTER.max], [10, 17]);
  assert.match(scatterNote(), /10 to 17 dB.*P\.1238-9/);
  assert.match(calibrationLabel({ ...DEFAULT_RF }), /Uncalibrated.*10 to 17 dB/);
  const m = load(), { readings } = parseReadings(synthCsv(m, 300, 5), m), res = calibrate(m, readings, DEFAULT_RF);
  assert.equal(res.calibrated, true); assert.doesNotMatch(calibrationLabel(applyCalibration({ ...DEFAULT_RF }, res)), /10 to 17 dB/);
  const thin = calibrate(m, parseReadings(synthCsv(m, 40, 5), m).readings, DEFAULT_RF);
  assert.match(calibrationLabel(applyCalibration({ ...DEFAULT_RF }, thin)), /not enough to claim calibration.*10 to 17 dB/);
});

test('with 10 dB shadowing in the readings the held-out error stays near that noise, and a thin set is never called calibrated', () => {
  const m = load(), sigma = P1238_SCATTER.min;
  const thin = calibrate(m, parseReadings(synthCsv(m, 80, 9, HIDDEN, sigma), m).readings, DEFAULT_RF);
  assert.equal(thin.calibrated, false); assert.ok(thin.n < POINT_FLOOR);
  const big = calibrate(m, parseReadings(synthCsv(m, 400, 9, HIDDEN, sigma), m).readings, DEFAULT_RF);
  // Honest error: no model can beat the noise on points it never saw, so a held-out figure far below sigma would mean in-sample error leaked in.
  assert.ok(big.heldOut.calibrated.rmse > sigma * 0.8, `held-out ${big.heldOut.calibrated.rmse}`);
  assert.ok(big.heldOut.calibrated.rmse < sigma * 1.5, `held-out ${big.heldOut.calibrated.rmse}`);
  assert.ok(big.heldOut.calibrated.rmse >= big.after.rmse - 0.5, 'held-out error is not reported below the in-sample error');
});

test('applied calibration is bound to geometry and RF settings; old or changed fits are stale', async () => {
  const { calibrationFingerprint, effectiveCalibration } = await import('../src/calibration.js');
  const m = load(), settings = { ...DEFAULT_RF };
  const patch = { pathN: { 5: 3 }, levelOff: { 5: 2 }, wallScale: 1.2, calInfo: { calibrated: true, fitFingerprint: calibrationFingerprint(m, settings) } };
  assert.deepEqual(effectiveCalibration(patch, m, settings), patch);
  const moved = structuredClone(m); moved.devices.find((d) => d.type === 'ap').pos[0] += 1;
  const room = structuredClone(m); room.rooms[0].box[3] += 1;
  const wall = structuredClone(m); wall.walls = [{ campus: 'N', floor: 1, a: [0, 0], b: [1, 2], material: 'brick' }];
  for (const [design, rf] of [[moved, settings], [room, settings], [wall, settings], [m, { ...settings, power: 3 }], [m, { ...settings, width: 40 }]]) {
    const stale = effectiveCalibration(patch, design, rf);
    assert.equal(stale.calInfo.calibrated, false);
    assert.equal(stale.calInfo.stale, true);
    assert.equal(stale.pathN, undefined);
    assert.match(calibrationLabel(stale), /stale/i);
  }
  assert.equal(effectiveCalibration({ ...patch, calInfo: { calibrated: true } }, m, settings).calInfo.stale, true);
  assert.deepEqual(effectiveCalibration(patch, m, { ...settings, ...patch }), patch, 'applied values are not fingerprint inputs');
});

test('calibration observations include the same active signal offset as the heatmap', async () => {
  const { predict, DEFAULTS } = await import('../../engine/src/calibrate.mjs');
  const m = load(), settings = { ...DEFAULT_RF, rssi: -67, power: 3 };
  const { readings } = parseReadings(synthCsv(m, 40, 3, DEFAULT_RF), m);
  const { obs } = buildObservations(m, readings, settings);
  const aps = new Map(m.devices.map((d) => [d.id, d]));
  for (const o of obs) {
    const ap = aps.get(o.ap), g = pathGeometry(o.pt, ap, m.rooms, settings.paths);
    const expected = apTxDbm(ap, m, o.band) + AP_GAIN[o.band] + settings.power - pathLossDb(g, o.band, settings) + settings.rssi - DEFAULT_RF.rssi;
    assert.ok(Math.abs(predict(o, DEFAULTS) - expected) < 1e-9);
  }
});

test('calibrated view distinguishes surveyed floor and band from extrapolation', async () => {
  const { calibrationViewLabel } = await import('../src/calibration.js');
  const floor = { campus: 'N', building: 'A', floor: 1 }, rf = { calInfo: { calibrated: true, fitAreas: [{ ...floor, band: '5' }] } };
  assert.match(calibrationViewLabel(rf, floor, '5'), /calibrated to survey/);
  for (const [f, band, height] of [[{ ...floor, campus: 'S' }, '5', 1], [{ ...floor, floor: 2 }, '5', 1], [floor, '6', 1], [floor, '5', 1.5]]) assert.match(calibrationViewLabel(rf, f, band, height), /extrapolated/);
  assert.match(calibrationViewLabel({ calInfo: { stale: true } }, floor, '5'), /stale/);
});

test('an empty cell is a missing value, never 0, and a file with holes does not bend the fit', () => {
  const m = load(), ap = m.devices.find((d) => d.type === 'ap').id, H = 'x_m,y_m,floor,band,rssi,ap\n';
  for (const row of [`4,5,1,5,,${ap}`, `,5,1,5,-60,${ap}`, `4,,1,5,-60,${ap}`, `4,5,1,5, ,${ap}`]) { const r = parseReadings(H + row, m); assert.equal(r.readings.length, 0, row); assert.equal(r.rejected.length, 1, row); }
  const lines = synthCsv(m, 300, 5).split('\n'), holes = lines.map((l, i) => (i && i % 20 === 0 ? l.split(',').map((c, j) => (j === 4 ? '' : c)).join(',') : l)).join('\n');
  const { readings, rejected } = parseReadings(holes, m); assert.equal(rejected.length, 15); assert.equal(readings.length, 285);
  assert.ok(calibrate(m, readings, DEFAULT_RF).heldOut.calibrated.rmse < 4);
});

test('survey files as spreadsheets and tools write them: quotes, capitals, semicolons, tabs, notes with commas, any line ending', () => {
  const m = load(), ap = m.devices.find((d) => d.type === 'ap').id, want = [{ x: 4.5, y: 5, floor: 1, band: '2.4', rssi: -61.5, ap }];
  const files = {
    plain: `x_m,y_m,floor,band,rssi,ap\n4.5,5,1,2.4,-61.5,${ap}`, 'mark and CRLF': `\uFEFFx_m,y_m,floor,band,rssi,ap\r\n4.5,5,1,2.4,-61.5,${ap}\r\n`, 'CR only': `x_m,y_m,floor,band,rssi,ap\r4.5,5,1,2.4,-61.5,${ap}\r`,
    quoted: `"x_m","y_m","floor","band","rssi","ap"\n"4.5","5","1","2.4","-61.5","${ap}"`, capitals: `X_M,Y_M,Floor,Band,RSSI,AP\n4.5,5,1,2.4,-61.5,${ap}`, 'empty last column': `x_m,y_m,floor,band,rssi,ap,,\n4.5,5,1,2.4,-61.5,${ap},,`,
    semicolons: `x_m;y_m;floor;band;rssi;ap\n4,5;5;1;2,4;-61,5;${ap}`, tabs: `x_m\ty_m\tfloor\tband\trssi\tap\n4.5\t5\t1\t2.4\t-61.5\t${ap}`, 'note first': `note,x_m,y_m,floor,band,rssi,ap\n"lobby, ""east""",4.5,5,1,2.4,-61.5,${ap}`,
    comments: `# from a tool; "with, marks\nx_m,y_m,floor,band,rssi,ap\n"# x_m, y_m: metres"\n4.5,5,1,2.4,-61.5,${ap}`,
  };
  for (const [name, csv] of Object.entries(files)) { const r = parseReadings(csv, m); assert.deepEqual(r.rejected, [], name); assert.deepEqual(r.readings.map(({ row, ...x }) => x), want, name); }
  assert.deepEqual(parseReadings(`x_m,y_m,floor,band,rssi,ap\n# note\n\n4,5,1,5,-61,NOPE`, m).rejected.map((r) => r.row), [4], 'the line in the file');
});

test('a reading with no floor is on its access point\'s floor, and a floor the building lacks is refused', () => {
  const m = load(), up = m.devices.find((d) => d.type === 'ap' && d.floor === 2);
  assert.equal(parseReadings(`x_m,y_m,band,rssi,ap\n4,5,5,-61,${up.id}`, m).readings[0].floor, 2);
  assert.match(parseReadings(`x_m,y_m,floor,band,rssi,ap\n4,5,9,5,-61,${up.id}`, m).rejected[0].why, /floor "9"/);
});
