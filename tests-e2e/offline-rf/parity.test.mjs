import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DEFAULTS, FSPL1, predict } from '../../engine/src/calibrate.mjs';

const cwd = fileURLToPath(new URL('.', import.meta.url));
const fixturePath = 'fixtures/five-ap.json';
const fixture = JSON.parse(readFileSync(new URL(fixturePath, import.meta.url)));
const cargoArgs = ['run', '--quiet', '--locked', '--'];
const run = () => execFileSync('cargo', [...cargoArgs, fixturePath], { cwd, encoding: 'utf8' });

test('exports a repeatable row-major uncalibrated grid with five AP layers', () => {
  const result = run();
  assert.equal(result, run());
  const grid = JSON.parse(result);
  assert.equal(grid.calibration, 'uncalibrated');
  assert.deepEqual(grid.grid, fixture.grid);
  assert.equal(grid.aps.length, 5);
  assert.deepEqual(grid.aps.map(ap => ap.id), fixture.aps.map(ap => ap.id));
  for (const ap of grid.aps) assert.equal(ap.rssi_dbm.length, 24);
});

test('agrees with Openplan under matching assumptions and independently specified crossings', () => {
  const grid = JSON.parse(run());
  assert.equal(fixture.reference_loss_db, FSPL1[fixture.band]);
  assert.equal(fixture.path_loss_exponent, DEFAULTS.n[fixture.band]);
  const cases = [
    [0, 1, 1, {}, 0],              // unobstructed
    [0, 3, 1, {}, 0],              // through doorway
    [0, 3, 0, { drywall: 1 }, 0],   // off-axis ray hits wall
    [0, 5, 1, { block: 1 }, 0],     // doorway plus second partition
    [4, 4, 2, {}, 13],             // directly through slab
  ];
  for (const [apIndex, col, row, walls, fixedDb] of cases) {
    const [x, y, z] = fixture.grid.origin_m;
    const point = [x + col * fixture.grid.step_m, y + row * fixture.grid.step_m, z];
    const ap = fixture.aps[apIndex];
    const expected = predict({
      band: fixture.band, tx: ap.tx_dbm, gain: ap.gain_dbi, walls, fixedDb,
      dist_m: Math.hypot(...point.map((value, axis) => value - ap.position_m[axis])),
    }, DEFAULTS);
    const actual = grid.aps[apIndex].rssi_dbm[row * fixture.grid.columns + col];
    assert.ok(Math.abs(actual - expected) < 1e-9, `${ap.id} [${col}, ${row}]: ${actual} vs ${expected}`);
  }
});

test('rejects invalid input without writing a partial grid', () => {
  const result = spawnSync('cargo', [...cargoArgs, 'fixtures/missing.json'], { cwd, encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.equal(result.stdout, '');
});
