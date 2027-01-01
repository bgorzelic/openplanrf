import { test } from 'node:test';
import assert from 'node:assert/strict';
import { predict, metrics, fit, crossValidate, parseSurveyCsv, evaluate, DEFAULTS, FSPL1 } from '../src/calibrate.mjs';

// seeded RNG so the tests are deterministic
const rng = (s) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
const TRUTH = { n: { '5': 3.5, '2.4': 3, '6': 3 }, wall: { drywall: 3.5, block: 10, glass: 2, door: 3, metal: 12 }, offset: { '5': 0, '2.4': 0, '6': 0 } };

function synth(count, sigma, seed, truth = TRUTH) {
  const r = rng(seed), out = [];
  for (let i = 0; i < count; i++) {
    const o = { band: '5', tx: 8, gain: 5.3, dist_m: 2 + r() * 38, walls: { drywall: Math.floor(r() * 5), block: Math.floor(r() * 3), glass: Math.floor(r() * 2) } };
    out.push({ ...o, rssi: predict(o, truth) + gauss(r) * sigma, block: `${Math.floor(r() * 12)}` });
  }
  return out;
}

test('predict: free space at 1 m and log-distance slope', () => {
  const p = DEFAULTS, o = { band: '5', tx: 10, gain: 5, dist_m: 1, walls: {} };
  assert.ok(Math.abs(predict(o, p) - (10 + 5 - FSPL1['5'])) < 1e-9);
  const a = predict({ ...o, dist_m: 10 }, p), b = predict({ ...o, dist_m: 100 }, p);
  assert.ok(Math.abs((a - b) - 10 * p.n['5']) < 1e-9, 'one decade is 10n dB');
});
test('predict: walls add their own loss by material', () => {
  const o = { band: '5', tx: 10, gain: 0, dist_m: 5, walls: { drywall: 2, block: 1 } };
  const base = predict({ ...o, walls: {} }, DEFAULTS);
  assert.ok(Math.abs(base - predict(o, DEFAULTS) - (2 * DEFAULTS.wall.drywall + DEFAULTS.wall.block)) < 1e-9);
});
test('metrics: known values', () => {
  const m = metrics([0, 0, 0, 0], [1, -1, 3, -7]);
  assert.ok(Math.abs(m.rmse - Math.sqrt((1 + 1 + 9 + 49) / 4)) < 1e-9); assert.ok(Math.abs(m.mae - 3) < 1e-9);
  assert.ok(Math.abs(m.bias - 1) < 1e-9); assert.equal(m.within5, 0.75);
});
test('fit recovers the hidden model from noisy synthetic readings (pipeline check, not real-world accuracy)', () => {
  const obs = synth(400, 3, 7); const p = fit(obs);
  assert.ok(Math.abs(p.n['5'] - 3.5) < 0.25, `n=${p.n['5']}`);
  assert.ok(Math.abs(p.wall.block - 10) < 1.5, `block=${p.wall.block}`);
  assert.ok(Math.abs(p.wall.drywall - 3.5) < 1.2, `drywall=${p.wall.drywall}`);
});
test('calibration beats the defaults on points it never saw, and approaches the noise floor', () => {
  const train = synth(300, 3, 11), test = synth(200, 3, 99); const p = fit(train);
  const cal = evaluate(test, p), raw = evaluate(test, DEFAULTS);
  assert.ok(cal.rmse < raw.rmse - 1, `calibrated ${cal.rmse.toFixed(2)} vs uncalibrated ${raw.rmse.toFixed(2)}`);
  assert.ok(cal.rmse < 3.6, `holdout rmse ${cal.rmse.toFixed(2)} should be near the 3 dB noise`);
});
test('spatial cross-validation holds out whole blocks and reports both numbers', () => {
  const cv = crossValidate(synth(360, 3, 5), 4);
  assert.ok(cv.calibrated.n > 300 && cv.calibrated.rmse < cv.uncalibrated.rmse);
  assert.ok(cv.calibrated.within5 > 0.8);
});
test('with almost no data the fit does not invent precision: error stays near the raw model', () => {
  const few = synth(4, 3, 3); const p = fit(few); const test = synth(200, 3, 77);
  assert.ok(evaluate(test, p).rmse < evaluate(test, DEFAULTS).rmse + 2, 'a 4-point fit must not be much worse than no fit');
});
test('survey CSV parser: accepts good rows, rejects implausible RSSI and unknown bands', () => {
  const ok = parseSurveyCsv('# note\nx_m,y_m,floor,band,rssi\n1,2,1,5,-61\n30,2,1,2.4,-70');
  assert.equal(ok.length, 2); assert.equal(ok[0].rssi, -61); assert.equal(ok[0].block, '0_0'); assert.equal(ok[1].block, '3_0');
  assert.throws(() => parseSurveyCsv('x_m,y_m,band,rssi\n1,1,5,12'), /plausible/);
  assert.throws(() => parseSurveyCsv('x_m,y_m,band,rssi\n1,1,7,-60'), /band/);
  assert.throws(() => parseSurveyCsv('x_m,y_m,band\n1,1,5'), /rssi/);
});

// Modelled wall loss and other fixed loss arrive pre-computed (the explorer owns the geometry); the fit scales the walls only.
test('predict: wallDb is scaled by wallScale and fixedDb is subtracted as is; defaults change nothing', () => {
  const o = { band: '5', tx: 10, gain: 0, dist_m: 5, walls: {} };
  assert.equal(predict({ ...o, wallDb: 6, fixedDb: 2 }, DEFAULTS), predict(o, DEFAULTS) - 8);
  assert.equal(predict({ ...o, wallDb: 6 }, { ...DEFAULTS, wallScale: 1.5 }), predict(o, DEFAULTS) - 9);
  assert.equal(predict(o, { ...DEFAULTS, wallScale: undefined }), predict(o, DEFAULTS));
});
test('fit recovers a wall scale, an exponent and an offset from readings that carry modelled wall loss', () => {
  const truth = { ...TRUTH, n: { ...TRUTH.n, '5': 3.4 }, wallScale: 1.6, offset: { '5': -4, '2.4': 0, '6': 0 } };
  const r = rng(11), obs = [];
  for (let i = 0; i < 300; i++) {
    const o = { band: '5', tx: 8, gain: 5.3, dist_m: 2 + r() * 30, walls: {}, wallDb: Math.floor(r() * 5) * 3.5, fixedDb: 0 };
    obs.push({ ...o, rssi: predict(o, truth) + gauss(r) * 2, block: `${Math.floor(r() * 12)}` });
  }
  const p = fit(obs, DEFAULTS, { freeOffsets: true });
  assert.ok(Math.abs(p.wallScale - 1.6) < 0.25, `wallScale=${p.wallScale}`);
  // exponent and offset trade off over a 2-32 m range, so check what they produce together, not each alone
  assert.ok(evaluate(obs, p).rmse < 2.5, `rmse=${evaluate(obs, p).rmse}`);
  const cv = crossValidate(obs, 5, { freeOffsets: true });
  assert.ok(cv.calibrated.rmse < cv.uncalibrated.rmse, 'held-out error drops');
});
test('the fit is the best one: clean readings give back the exponent, the offset and the wall scale, each alone', () => {
  for (const [n, off, scale] of [[3.4, -4, 1.6], [2.2, -6, 1], [3, -8, 1]]) {
    const truth = { ...TRUTH, n: { ...TRUTH.n, '5': n }, wallScale: scale, offset: { ...TRUTH.offset, '5': off } }, r = rng(11);
    const obs = Array.from({ length: 300 }, () => { const o = { band: '5', tx: 8, gain: 5.3, dist_m: 2 + r() * 28, walls: {} }; o.wallDb = Math.floor(o.dist_m / 7 + r()) * 3.5; return { ...o, rssi: predict(o, truth) }; });
    const p = fit(obs, DEFAULTS, { freeOffsets: true });
    assert.ok(Math.abs(p.n['5'] - n) < 0.01, `n ${p.n['5']} for ${n}`); assert.ok(Math.abs(p.offset['5'] - off) < 0.05, `offset ${p.offset['5']} for ${off}`); assert.ok(Math.abs(p.wallScale - scale) < 0.01, `scale ${p.wallScale} for ${scale}`);
    assert.deepEqual(fit(obs, DEFAULTS, { freeOffsets: true }), p, 'the same readings give the same fit');
  }
});
test('the fit stays inside its ranges, is the best point there, and leaves alone what the readings cannot tell', () => {
  const truth = { ...TRUTH, n: { ...TRUTH.n, '5': 5.6 }, offset: { ...TRUTH.offset, '5': -3 } }, r = rng(5), obs = Array.from({ length: 200 }, () => { const o = { band: '5', tx: 8, gain: 5.3, dist_m: 2 + r() * 30, walls: {} }; return { ...o, rssi: predict(o, truth) }; });
  const p = fit(obs, DEFAULTS, { freeOffsets: true }), rmse = evaluate(obs, p).rmse; assert.equal(p.n['5'], 5);
  for (const d of [-0.05, 0.05]) assert.ok(evaluate(obs, { ...p, offset: { ...p.offset, '5': p.offset['5'] + d } }).rmse > rmse, 'with the exponent at its edge, the offset is still the best one');
  assert.equal(p.wallScale, DEFAULTS.wallScale); assert.deepEqual(p.wall, DEFAULTS.wall); assert.equal(p.n['6'], DEFAULTS.n['6']); assert.equal(p.offset['6'], 0);
  const one = Array.from({ length: 30 }, () => ({ band: '5', tx: 8, gain: 5.3, dist_m: 10, walls: {}, rssi: -70 })), q = fit(one, DEFAULTS, { freeOffsets: true }); // one distance: exponent and offset cannot be told apart
  assert.ok(evaluate(one, q).rmse < 1e-3); assert.ok(q.n['5'] > DEFAULTS.n['5'] - 1 && q.n['5'] < DEFAULTS.n['5'] + 1, `n ${q.n['5']}`); assert.deepEqual(fit([], DEFAULTS), DEFAULTS);
});
