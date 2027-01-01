import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { buildReport } from '../src/report.js';
import { designFingerprint } from '../src/fingerprint.js';
import { DEFAULT_FLEET } from '../../engine/src/rf.mjs';
import { createProject } from '../src/projects.js';
import { addWired } from '../src/wired.js';
import { poeDraw, w1 } from '../src/rules.js';
import { withApModel, indoorApIds } from '../src/ap-models.js';
import { bomPaneHtml } from '../src/bom-ui.js';
import { cableSheetHtml } from '../src/cable-sheet.js';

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

const load = () => structuredClone(m), strip = (h) => h.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
test('closet power and ports are the ones the checks use: cameras and held ports count, and an overload shows as one', () => {
  let d = createProject({ name: 'o', scenario: 'office', floors: 1, now: 1, id: 'o' }).model; const room = d.rooms[0], id = 'N-A1-SW-01', sw = () => d.devices.find((x) => x.id === id);
  for (let i = 0; i < 7; i++) d = addWired(d, { type: 'camera', campus: 'N', building: 'A', floor: 1, x: room.box[0] + 1 + i * 0.3, z: room.box[2] + 1 }).model;
  const row = () => { const [, cells] = buildReport(d).match(new RegExp(`<tr><td>${id}</td>(.*?)</tr>`)); return [...cells.matchAll(/<td>(.*?)<\/td>/g)].map((x) => strip(x[1]).trim()); };
  const aps = d.devices.filter((x) => x.type === 'ap').length; assert.equal(poeDraw(d, sw()) % 30 > 0, true);
  assert.deepEqual(row(), [String(aps), '7', '0', `${w1(poeDraw(d, sw()))} W`, '720 W', `${aps + 7} of 24`]);
  d = structuredClone(d); sw().extra_poe_ports = 18; const w = w1(poeDraw(d, sw())); assert.ok(w > 720);
  assert.deepEqual(row().slice(2), ['18', `${w} W`, '720 W', `${aps + 25} of 24`]); assert.ok(strip(buildReport(d)).includes(`${w} / 720 W (${Math.round((w / 720) * 100)}%)`));
});

test('no template prints an undefined radio, and the text about reuse groups says what the check says', () => {
  for (const scenario of ['school', 'ballpark', 'warehouse']) { const h = strip(buildReport(createProject({ name: 's', scenario, floors: 1, now: 1, id: 's' }).model)); assert.doesNotMatch(h, /undefined|NaN|assembly-wing/, scenario); }
  assert.match(strip(buildReport(m)), /no two APs in one group are predicted to hear each other/);
  const c = load(); for (const d of c.devices) if (d.type === 'ap') d.group = 'A';
  const h = strip(buildReport(c)); assert.match(h, /The reuse check fails: \d+ same-group pair/); assert.doesNotMatch(h, /no two APs in one group/);
});

test('the assumptions table follows the fit and the access point models in use', async () => {
  const { calibrationFingerprint } = await import('../src/calibration.js');
  const rf = { pathN: { 2.4: 3, 5: 3.62, 6: 3 }, levelOff: { 2.4: 0, 5: -2, 6: 0 }, wallScale: 1.46, calInfo: { n: 300, bands: ['5'], floors: [1], calibrated: true, held: 3, base: 5, reasons: [], fitFingerprint: calibrationFingerprint(m) } };
  const plain = strip(buildReport(m)), fit = strip(buildReport(m, { rf }));
  assert.match(plain, /exponent 3\.0 Free space/); assert.match(plain, /\(section 09\)/); assert.match(plain, /09 Assumptions and sources/);
  assert.match(fit, /exponent 3\.6, level -2\.0 dB Fitted to 300 survey readings/); assert.match(fit, /wall loss times 1\.46/); assert.match(fit, /These scenarios use typical values/); assert.doesNotMatch(plain, /These scenarios use typical/);
  const c = withApModel(m, indoorApIds(m), 'Cisco CW9166I');
  assert.match(strip(buildReport(c)), /Cisco CW9166I \(72\): 5 dBi peak at 5 GHz From the published model/); assert.match(plain, /REF-AP \(72\): 5\.3 dBi peak at 5 GHz Reference profile/);
});

// Every kind of value a design file holds, one at a time, as markup. A restored backup keeps them, and the report is often sent to a client.
test('no value of a design reaches the report, the parts list or the cabling sheet as markup, and the report allows no script', () => {
  const X = '<img src=x onerror=alert(1)>', full = createProject({ name: 'n', scenario: 'office', floors: 1, now: 1, id: 'n' }).model;
  const rooms = full.rooms.slice(0, 3), aps = full.devices.filter((d) => d.type === 'ap').slice(0, 2), keep = new Set([...full.devices.filter((d) => d.type !== 'ap'), ...aps].map((d) => d.id));
  const small = { ...full, rooms, walls: (full.walls ?? []).slice(0, 2), devices: full.devices.filter((d) => keep.has(d.id)), links: full.links.filter((l) => keep.has(l.a) && keep.has(l.b)) }, leaves = new Map();
  (function walk(o, path) { if (o && typeof o === 'object') for (const k of Object.keys(o)) walk(o[k], [...path, k]); else { const shape = path.map((k) => (/^\d+$/.test(k) ? '#' : k)).join('.'); if (!/\.(box|pos|a|b|xyz_m)\.#$/.test(shape) && !leaves.has(shape)) leaves.set(shape, path); } })(small, []); // positions are left out: text there stops the prediction, not the page
  assert.ok(leaves.size > 80, `${leaves.size} kinds of value`); let printed = 0;
  for (const [shape, path] of leaves) {
    const c = structuredClone(small), at = path.slice(0, -1).reduce((o, k) => o[k], c); at[path.at(-1)] = X;
    for (const [name, page] of [['report', () => buildReport(c)], ['parts list', () => bomPaneHtml(c, [])], ['cabling sheet', () => cableSheetHtml(c)]]) { let h; try { h = page(); } catch { continue; } printed++; assert.ok(!h.includes(X), `${shape} reaches the ${name} unescaped`); }
  }
  assert.ok(printed > 2 * leaves.size, `${printed} pages`);
  assert.match(buildReport(small), /http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline';/);
});
