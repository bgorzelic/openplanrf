import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { buildReport } from '../src/report.js';
import { designFingerprint } from '../src/fingerprint.js';
import { DEFAULT_FLEET } from '../../engine/src/rf.mjs';

const m = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'model.json'), 'utf8'));
test('report renders every section, carries the fingerprint and the disclaimer, and has no undefined or NaN', () => {
  const h = buildReport(m, { generatedAt: '2026-10-30' });
  for (const n of ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10']) assert.ok(h.includes(`<span class="n">${n}</span>`), n);
  assert.ok(h.includes(designFingerprint(m))); assert.ok(h.includes('Independent design study'));
  assert.ok(!/undefined|NaN/.test(h));
});
test('fingerprint changes when one device config changes', () => { const c = structuredClone(m); c.devices.find((d) => d.ztp).ztp.mgmt_ip = '10.9.9.9'; assert.notEqual(designFingerprint(c), designFingerprint(m)); });
test('fleet section appears only when the fleet mix is on', () => {
  assert.ok(!buildReport(m).includes('<h3>Client fleet</h3>')); assert.ok(buildReport(m, { rf: { fleet: DEFAULT_FLEET } }).includes('<h3>Client fleet</h3>'));
});
test('user text is escaped', () => assert.ok(!buildReport(m, { author: '<script>x</script>' }).includes('<script>x')));

test('the report carries the bill of materials: quantities from the BOM module, edits marked, assumptions labelled', () => {
  const h = buildReport(m, { bomEdits: [{ key: 'ap:REF-AP', qty: 70, note: 'includes spares' }] });
  assert.ok(/<span class="n">04<\/span>Bill of materials/.test(h));
  assert.match(h, /REF-ACCESS-24/); assert.match(h, /Copper cable, total length/);
  assert.match(h, /70/); assert.match(h, /\(edited\)/); assert.match(h, /includes spares/); assert.match(h, /assumption/i);
  assert.ok(!/undefined|NaN/.test(h.match(/Bill of materials[\s\S]*?<\/section>/)[0]));
});

test('report never claims a calibration from a different RF or design context', async () => {
  const { calibrationFingerprint } = await import('../src/calibration.js');
  const rf = { pathN: { 5: 3 }, levelOff: { 5: 0 }, wallScale: 1, calInfo: { n: 200, bands: ['5'], floors: [1], calibrated: true, held: 3, base: 5, reasons: [], fitFingerprint: calibrationFingerprint(m) } };
  assert.match(buildReport(m, { rf }), /MODELLED, CALIBRATED/);
  const stale = buildReport(m, { rf: { ...rf, power: 3 } });
  assert.match(stale, /MODELLED, UNCALIBRATED/);
  assert.match(stale, /saved calibration is stale/);
  const legacy = buildReport(m, { rf: { ...rf, calInfo: { ...rf.calInfo, fitFingerprint: undefined } } });
  assert.match(legacy, /saved calibration is stale/);
});
