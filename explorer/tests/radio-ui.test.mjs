import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { radioView, overlapText } from '../src/radio-ui.js';
import { RADIOS, SOURCES } from '../../engine/src/spectrum.mjs';

test('every choice gives a full table with sources', () => {
  for (const id of [...RADIOS.map((r) => r.id), 'nr', 'power']) {
    const v = radioView(id); assert.ok(v.rows.length, id); assert.ok(v.sources.length && v.sources.every((s) => SOURCES[s]), id);
    for (const r of v.rows) { assert.equal(r.length, v.head.length, id); assert.ok(r.every((c) => typeof c === 'string' && !/undefined|null|NaN/.test(c)), `${id} ${r}`); }
  }
});
test('Zigbee 15, 20, 25 and 26 read as clear, 18 as on Wi-Fi 6', () => {
  const rows = radioView('zigbee').rows, at = (ch) => rows.find((r) => r[0] === String(ch))[3];
  assert.deepEqual([15, 20, 25, 26].map(at), ['none', 'none', 'none', 'none']); assert.equal(at(18), '2.4 GHz: 6');
});
test('unlicensed 5G in 6 GHz is shown sharing with Wi-Fi, and long lists become a count', () => {
  const n96 = radioView('nr').rows.find((r) => r[0] === 'n96'); assert.match(n96[3], /unlicensed/); assert.match(n96[4], /6 GHz: 60 channels/);
  assert.equal(overlapText([{ lowMHz: 1920, highMHz: 1930 }]), 'none');
});
test('power table: no 320 MHz figure where the band is too narrow, and 18 dBm for an indoor AP at 20 MHz', () => {
  const rows = radioView('power').rows; assert.equal(rows.find((r) => /U-NII-4 indoor/.test(r[0]))[6], 'n/a'); assert.equal(rows.find((r) => r[0] === '6 GHz low-power indoor')[2], '18');
});
test('the pane has the control the module fills and says it is not a prediction', () => {
  const t = readFileSync(new URL('../template.html', import.meta.url), 'utf8');
  assert.match(t, /id="radiosel"/); assert.match(t, /id="radioout"/); assert.match(t, /not a prediction of interference/);
});
