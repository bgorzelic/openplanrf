import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { AP_MODELS, apModel, withApModel, indoorApIds, modelFacts } from '../src/ap-models.js';
import { verifyProfile } from '../../engine/tools/verify-profile.mjs';
import { heatmap, floorsOf, ASSUMPTIONS } from '../src/heatmap.js';
import { primaryCoverage } from '../src/coverage-check.js';
import { calibrationFingerprint, buildObservations } from '../src/calibration.js';
import { buildBom } from '../src/bom.js';
import { DEFAULT_RF } from '../../engine/src/rf.mjs';
import { buildReport } from '../src/report.js';
import { runRules } from '../src/rules.js';

const model = JSON.parse(readFileSync(new URL('../model.json', import.meta.url), 'utf8')), dir = new URL('../../engine/profiles/', import.meta.url);
const files = readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8')));
const aps = model.devices.filter((d) => d.type === 'ap'), one = aps.find((d) => !d.outdoor), dev = (m, id = one.id) => m.devices.find((d) => d.id === id);
const values = (o, f, path = '') => { if (!o || typeof o !== 'object') return; if ('value' in o && 'source' in o) return f(o, path); for (const [k, v] of Object.entries(o)) if (k !== 'sources') values(v, f, `${path}.${k}`); };
const hot = 'Cisco CW9178I';

test('every record in the profiles folder is offered, once', () => {
  assert.deepEqual(AP_MODELS.map((m) => m.name).sort(), files.map((p) => `${p.vendor} ${p.model}`).sort());
  assert.equal(new Set(AP_MODELS.map((m) => m.name)).size, AP_MODELS.length);
});
test('every figure has a source that is listed, and every gap says why', () => {
  for (const p of files) {
    assert.ok(p.sources.every((s) => /^https:/.test(s.url) && /^\d{4}-\d\d-\d\d$/.test(s.accessed) && ['script', 'eye'].includes(s.checkedBy)), p.model);
    values(p, (o, at) => {
      if (o.value === null) { assert.ok(o.note, `${p.model}${at} has no value and no reason`); return; }
      const s = p.sources.find((x) => x.id === o.source); assert.ok(s, `${p.model}${at} has no source`);
      assert.ok(o.quote || (s.checkedBy === 'eye' && o.where), `${p.model}${at} has no quote and no place in the source`);
    });
  }
});
test('every quoted number and word is in its own quote', () => {
  for (const p of files) { const c = structuredClone(p), text = []; values(c, (o) => { if (o.value !== null && !o.quote) o.value = null; else if (o.quote) text.push(o.quote); }); assert.deepEqual(verifyProfile(c, [{ id: 'q', text: text.join('\n') }]).filter((r) => r[1] === 'REJECTED'), [], p.model); }
});
test('every model offered has all three bands with a published peak gain', () => {
  for (const m of AP_MODELS) { assert.deepEqual(m.profile.radios.map((r) => r.band), ['2.4', '5', '6'], m.name); assert.deepEqual(Object.keys(m.gains).sort(), ['2.4', '5', '6'], `${m.name} needs a published peak antenna gain (antennaGainDbi) for 2.4, 5 and 6 GHz`); assert.ok(Object.values(m.gains).every((g) => g > 0 && g < 10), m.name); }
});

test('picking a model changes that access point only, and not the input', () => {
  const before = JSON.stringify(model), m = withApModel(model, [one.id], hot), d = dev(m);
  assert.equal(JSON.stringify(model), before); assert.equal(m.devices.filter((x, i) => x !== model.devices[i]).length, 1);
  assert.equal(d.model, hot); assert.equal(d.ztp.model, hot); assert.deepEqual(d.gains, { '2.4': 4, '5': 5, '6': 6 });
  assert.equal(d.watts, 47); assert.equal(d.ztp.uplink.poe, '802.3bt'); assert.deepEqual(d.pos, one.pos); assert.equal(d.port, one.port);
});
test('going back to the reference access point restores the device exactly', () => {
  assert.deepEqual(withApModel(withApModel(model, [one.id], hot), [one.id], null), model);
});
test('a model with no published power draw keeps the planning figure', () => {
  const d = dev(withApModel(model, [one.id], 'Juniper AP47')); assert.equal(d.watts, 30); assert.equal(d.ztp.uplink.poe, '802.3at');
});
test('an unknown model, a device that is not an access point and an outdoor access point are refused', () => {
  assert.throws(() => withApModel(model, [one.id], 'Nope'), /not in the list/);
  assert.throws(() => withApModel(model, [model.devices.find((d) => d.type === 'access-switch').id], hot), /not an access point/);
  const out = { ...model, devices: model.devices.map((d) => (d.id === one.id ? { ...d, outdoor: true } : d)) };
  assert.throws(() => withApModel(out, [one.id], hot), /indoor/); assert.ok(!indoorApIds(out).includes(one.id)); assert.ok(indoorApIds(model).includes(one.id));
});

test('the heatmap moves by the difference in gain, also when the floor was drawn before', () => {
  const f = floorsOf(model).find((x) => x.campus === one.campus && x.building === one.building && x.floor === one.floor), o = { cell: 3, bands: ['5'] }, ids = indoorApIds(model);
  const a = heatmap(model, undefined, f, o).bands['5'].primary, same = { ...model, devices: withApModel(model, ids, 'Juniper AP47').devices }, b = heatmap(same, undefined, f, o).bands['5'].primary;
  let n = 0; for (let i = 0; i < a.length; i++) if (Number.isFinite(a[i])) { n++; assert.ok(Math.abs(b[i] - a[i] - 0.7) < 1e-3, `cell ${i}: ${a[i]} to ${b[i]}`); } assert.ok(n > 50);
});
test('the coverage check follows the model too, and agrees with the heatmap', () => {
  const m = withApModel(model, indoorApIds(model), 'Extreme Networks AP5020'), target = -50, a = primaryCoverage(model, { target }), b = primaryCoverage(m, { target });
  assert.notDeepEqual(a.map((f) => f.pct), b.map((f) => f.pct));
  const f = b[0], h = heatmap(m, undefined, { campus: f.campus, building: f.building, floor: f.floor }, { bands: ['5'], req: { primary: target } }).bands['5'].stats.pct.primary;
  assert.ok(Math.abs(h - f.pct) < 0.01, `${h} against ${f.pct}`);
});
test('a calibration made with one model does not apply to another', () => {
  assert.notEqual(calibrationFingerprint(model), calibrationFingerprint(withApModel(model, [one.id], 'Juniper AP47')));
});
test('a calibration reading takes the gain of the model', () => {
  const r = { row: 1, ap: one.id, band: '5', rssi: -50, floor: one.floor, x: one.pos[0] + 3, y: one.pos[2] }, fixed = (m) => buildObservations(m, [r], DEFAULT_RF).obs[0].fixedDb;
  assert.ok(Math.abs(fixed(model) - fixed(withApModel(model, [one.id], 'Juniper AP47')) - 0.7) < 1e-9);
});
test('the bill of materials lists the model with its source, and warns of nothing', () => {
  const b = buildBom(withApModel(model, [one.id], hot)), row = b.sections.find((s) => s.id === 'access-points').rows.find((r) => r.title === hot);
  assert.equal(row.qty, 1); assert.equal(row.assumed, false); assert.match(row.source, /https:\/\/www\.cisco\.com/); assert.match(row.description, /47 W/);
  assert.deepEqual(b.warnings, buildBom(model).warnings);
});
test('the power check counts what the model draws', () => {
  const poe = (m) => JSON.stringify(runRules(m).filter((r) => /PoE|W of/.test(JSON.stringify(r)))); assert.notEqual(poe(model), poe(withApModel(model, indoorApIds(model), hot)));
});
test('the facts shown say what the prediction uses, what it does not, and where gaps are', () => {
  const t = (n) => modelFacts(apModel(n)).map((r) => r.join(': ')).join('\n');
  assert.match(t(hot), /Peak antenna gain: 2\.4 GHz 4 dBi, 5 GHz 5 dBi, 6 GHz 6 dBi/); assert.match(t('Ubiquiti U7 Pro'), /Streams: not published/); assert.match(t('Juniper AP47'), /Highest power draw: not published, 30 W assumed/);
});
test('the assumptions list says how many access points use a published gain, and nothing when none does', () => {
  assert.doesNotMatch(ASSUMPTIONS(undefined, undefined, model).join('\n'), /published peak gain/);
  assert.match(ASSUMPTIONS(undefined, undefined, withApModel(model, [one.id], hot)).join('\n'), /1 access point uses its model's published peak gain instead/);
});
test('the report names the worst-case draw it used', () => {
  assert.match(buildReport(model), /AP draw assumed at 30 W each/); assert.match(buildReport(withApModel(model, [one.id], hot)), /AP draw from 30 to 47 W each/);
});
