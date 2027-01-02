import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { calibrationPaneHtml, readCalibration, writeCalibration, calPatch, CSV_TEMPLATE } from '../src/calibration-ui.js';
import { calibrate, applyCalibration, parseReadings } from '../src/calibration.js';
import { DEFAULT_RF } from '../../engine/src/rf.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const template = readFileSync(join(root, 'template.html'), 'utf8');
const m = JSON.parse(readFileSync(join(root, 'model.json'), 'utf8'));
const fake = (over = {}) => ({ n: 300, bands: ['5'], floors: [1, 2], params: { n: { 5: 3.4 }, offset: { 5: -1.2 }, wallScale: 1.3 }, before: { n: 300, rmse: 9, bias: 8, within5: 0.1 },
  after: { n: 300, rmse: 3, bias: 0, within5: 0.9 }, heldOut: { calibrated: { rmse: 3.2, bias: 0.1, within5: 0.88 }, uncalibrated: { rmse: 9, bias: 8, within5: 0.1 } },
  calibrated: true, reasons: [], notes: [], skipped: [], coverage: { perBand: { 5: 300 }, perFloor: { 1: 200, 2: 100 }, blocks: 40 }, ...over });

test('an empty pane explains the CSV, offers a file chooser and a template, and states the uncalibrated default', () => {
  const h = calibrationPaneHtml(DEFAULT_RF);
  assert.match(h, /data-cal-file/); assert.match(h, /data-cal-act="choose"/); assert.match(h, /data-cal-act="template"/); assert.match(h, /Now:.*Uncalibrated/);
  assert.match(h, /Everything stays on this computer/); assert.ok(!/data-cal-act="apply"/.test(h));
});
test('a result shows before, after and held-out error, the verdict, and an Apply button', () => {
  const h = calibrationPaneHtml(DEFAULT_RF, { res: fake(), fileName: 'walk.csv' });
  for (const t of ['Typical values', 'Fitted, same readings', 'Fitted, held-out blocks']) assert.ok(h.includes(t), t);
  assert.match(h, /data-cal-verdict[^>]*>Enough to call this calibrated/); assert.match(h, /data-cal-act="apply"/); assert.match(h, /walk\.csv/);
  assert.ok(!/undefined|NaN/.test(h));
});
test('when the evidence is short the verdict says so and gives the reason', () => {
  const h = calibrationPaneHtml(DEFAULT_RF, { res: fake({ n: 60, calibrated: false, reasons: ['Needs 150 readings to claim calibration; this has 60.'] }) });
  assert.match(h, /Not enough to call this calibrated\. Needs 150 readings/); assert.ok(!/Enough to call this calibrated/.test(h));
});
test('errors are announced, user text is escaped, and rejected rows are listed', () => {
  assert.match(calibrationPaneHtml(DEFAULT_RF, { error: 'survey CSV needs a "ap" column' }), /role="alert"[^>]*>survey CSV needs a &quot;ap&quot; column/);
  const h = calibrationPaneHtml(DEFAULT_RF, { res: fake(), fileName: '<img src=x>.csv', rejected: [{ row: 3, why: 'AP "<b>X</b>" is not in this design' }] });
  assert.ok(!h.includes('<img src=x>') && !h.includes('<b>X</b>')); assert.match(h, /1 row left out/); assert.match(h, /Row 3/);
});
test('an applied calibration shows its label and a way to remove it', () => {
  const s = applyCalibration({ ...DEFAULT_RF }, fake());
  const h = calibrationPaneHtml(s); assert.match(h, /Now:.*Calibrated to 300 readings/); assert.match(h, /data-cal-act="reset"/);
});
test('the applied calibration persists per project and survives bad storage', () => {
  const mem = new Map(), ls = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) }, s = applyCalibration({ ...DEFAULT_RF }, fake());
  assert.equal(readCalibration(ls, 'p1'), null); writeCalibration(ls, 'p1', calPatch(s));
  assert.deepEqual(readCalibration(ls, 'p1'), calPatch(s)); assert.equal(readCalibration(ls, 'p2'), null);
  mem.set('openplan.calibration.bad', '{nope'); assert.equal(readCalibration(ls, 'bad'), null);
  const denied = { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); } };
  assert.equal(readCalibration(denied, 'p1'), null); assert.doesNotThrow(() => writeCalibration(denied, 'p1', {}));
  assert.deepEqual(calPatch(DEFAULT_RF), {});
});
test('the template CSV is a valid header with no rows: nothing parsed, nothing rejected', () => {
  assert.deepEqual(parseReadings(CSV_TEMPLATE, m), { readings: [], rejected: [] });
});
test('the workspace has a Calibrate tool on the rail and a pane for it', () => {
  assert.match(template, /data-t="cal"[^>]*title="Calibrate/); assert.match(template, /id="pane-cal"/); assert.match(template, /id="calview"/); assert.match(template, /id="i-cal"/);
});
test('the pane style lives inside the stylesheet, not in the page body', () => {
  const css = template.slice(template.indexOf('<style'), template.indexOf('</style>'));
  assert.ok(css.includes('.calstate{')); assert.ok(!template.slice(template.indexOf('</style>')).includes('.calstate{'));
});
test('a bias that rounds to zero never prints as -0.0', () => {
  const h = calibrationPaneHtml(DEFAULT_RF, { res: fake({ after: { n: 300, rmse: 2.5, bias: -0.01, within5: 0.95 } }) });
  assert.ok(!h.includes('-0.0'));
});

test('walk previews require held-out qualification before applying to a design', () => {
  const weak = fake({calibrated:false, reasons:['Need independent coverage']});
  assert.match(calibrationPaneHtml(DEFAULT_RF, {fieldWalk:true,res:weak}), /data-cal-act="apply" disabled/);
  assert.match(calibrationPaneHtml(DEFAULT_RF, {fieldWalk:true,res:fake()}), /data-cal-act="apply">Apply/);
  assert.match(calibrationPaneHtml(DEFAULT_RF, {res:weak}), /data-cal-act="apply">Apply/);
});
