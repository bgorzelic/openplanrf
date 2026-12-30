import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = path => readFileSync(new URL(path, import.meta.url));
const fixture = JSON.parse(read('fixtures/five-ap.json'));

test('WASM matches the native grid before and after moving an AP', async () => {
  const { instance } = await WebAssembly.instantiate(read('viewer/openplan_offline_rf.wasm'));
  const rf = instance.exports;
  const positions = [[1, 3], [3, 3], [6.75, 4.25]];
  const denseColumns = 48;
  const denseRows = 32;
  for (const [x, y] of positions) {
    const input = structuredClone(fixture);
    input.grid = { origin_m: [0.125, 0.125, 1], step_m: 0.25, columns: denseColumns, rows: denseRows };
    input.aps[0].position_m = [x, y, fixture.aps[0].position_m[2]];
    // Feed the native CLI through an ordinary temporary file.
    const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const folder = mkdtempSync(tmpdir() + '/openplan-rf-');
    try {
      const path = folder + '/input.json';
      writeFileSync(path, JSON.stringify(input));
      const native = JSON.parse(execFileSync('cargo', ['run', '--quiet', '--locked', '--', path], {
        cwd: new URL('.', import.meta.url), encoding: 'utf8', maxBuffer: 2_000_000,
      }));
      const pointer = rf.rf_predict(0, x, y);
      assert.notEqual(pointer, 0);
      const wasm = new Float64Array(rf.memory.buffer, pointer, denseColumns * denseRows);
      wasm.forEach((value, i) => assert.ok(Math.abs(value - native.aps[0].rssi_dbm[i]) < 1e-9));
    } finally {
      rmSync(folder, { recursive: true });
    }
  }
  assert.equal(rf.rf_predict(5, 1, 1), 0);
  assert.equal(rf.rf_predict(0, Number.NaN, 1), 0);
});
