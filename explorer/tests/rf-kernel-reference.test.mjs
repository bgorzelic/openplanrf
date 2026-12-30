// The Rust RF kernel (engine/rf-kernel) is tested against a grid this predictor produced. If rf.js changes what it predicts for
// the five-AP synthetic scene, that committed grid is stale: this test fails until it is regenerated and the kernel re-checked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildReference, serialize, loadScene, REFERENCE_PATH, REFERENCE_3D_PATH, BAND_MHZ } from '../../engine/rf-kernel/tools/openplan-reference.mjs';

test('rf-kernel reference grid matches what the explorer predictor produces today', () => {
  const fresh = serialize(buildReference(loadScene()));
  assert.equal(readFileSync(REFERENCE_PATH, 'utf8'), fresh, 'stale: run `node engine/rf-kernel/tools/openplan-reference.mjs`, then `cargo test` in engine/rf-kernel');
});

test('rf-kernel reference is labelled uncalibrated and covers five APs on three bands', () => {
  const ref = JSON.parse(readFileSync(REFERENCE_PATH, 'utf8'));
  assert.equal(ref.calibration, 'uncalibrated');
  assert.deepEqual(ref.bands.map((b) => b.band), Object.keys(BAND_MHZ));
  for (const b of ref.bands) {
    assert.equal(b.aps.length, 5);
    assert.deepEqual(b.aps.map((a) => a.same_floor), [true, true, true, true, false]);
    for (const a of b.aps) assert.ok(a.rssi_dbm.length === ref.grid.nx * ref.grid.ny && a.rssi_dbm.every((v) => Number.isFinite(v) && v < 0));
  }
});

test('rf-kernel 3D-path reference matches what the predictor produces with paths 3d', () => {
  const fresh = serialize(buildReference(loadScene(), { paths: '3d' }));
  assert.equal(readFileSync(REFERENCE_3D_PATH, 'utf8'), fresh, 'stale: run `node engine/rf-kernel/tools/openplan-reference.mjs --paths 3d`, then `cargo test` in engine/rf-kernel');
});
