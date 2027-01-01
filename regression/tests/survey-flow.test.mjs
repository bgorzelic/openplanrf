// A survey from its file to the report: readings in, fit, saved, backed up, restored, printed, and withdrawn when the design changes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createProject, emptyStore, readStore, upsertProject, writeStore } from '../../explorer/src/projects.js';
import { buildBackup, parseBackup, restoreBackup, SIDECARS } from '../../explorer/src/backup.js';
import { applyCalibration, calibrate, effectiveCalibration, parseReadings } from '../../explorer/src/calibration.js';
import { calPatch, readCalibration, writeCalibration } from '../../explorer/src/calibration-ui.js';
import { analyzeOutdoorSurvey, parseOutdoorSurveyCsv } from '../../explorer/src/outdoor-survey.js';
import { movedModel } from '../../explorer/src/apdrag.js';
import { buildReport } from '../../explorer/src/report.js';
import { siteCoverage } from '../../explorer/src/coverage.js';
import { DEFAULT_RF } from '../../engine/src/rf.mjs';
import { memoryStorage } from '../lib/storage.mjs';
import { surveyCsv, surveyedSchool } from '../lib/survey.mjs';
import { pinned, round } from '../lib/pin.mjs';

const fitOf = (model, count) => calibrate(model, parseReadings(surveyCsv(model, count), model).readings, DEFAULT_RF);
const moveFirstAp = (model) => { const ap = model.devices.find((d) => d.type === 'ap'); return movedModel(model, ap.id, ap.pos[0] + 2, ap.pos[2]).model; };

test('300 readings: the fit beats the typical values on unseen places, and gives the same numbers as before', () => {
  const { model } = surveyedSchool(), before = JSON.stringify(model.devices), fit = fitOf(model, 300);
  assert.equal(fit.calibrated, true); assert.ok(fit.heldOut.calibrated.rmse < 3, `${fit.heldOut.calibrated.rmse} dB`); assert.ok(fit.heldOut.uncalibrated.rmse > 2 * fit.heldOut.calibrated.rmse);
  assert.equal(JSON.stringify(model.devices), before, 'reading a survey never moves equipment');
  pinned('survey-fit', { readings: fit.n, n: round(fit.params.n['5'], 2), offsetDb: round(fit.params.offset['5'], 2), wallScale: round(fit.params.wallScale, 2), typicalErrorDb: round(fit.heldOut.uncalibrated.rmse, 2), fittedErrorDb: round(fit.heldOut.calibrated.rmse, 2), blocks: fit.coverage.blocks });
});

test('a fit survives a reload and a backup into another browser, and the report says calibrated', () => {
  const project = surveyedSchool(), patch = calPatch(applyCalibration({ ...DEFAULT_RF }, fitOf(project.model, 300))), here = memoryStorage(), there = memoryStorage();
  writeStore(here, upsertProject(emptyStore(), project)); writeCalibration(here, project.id, patch); assert.deepEqual(readCalibration(here, project.id), patch);
  restoreBackup(there, parseBackup(JSON.stringify(buildBackup(here, { now: 1 }))), 2);
  const model = readStore(there).projects[0].model, back = readCalibration(there, project.id); assert.deepEqual(back, patch);
  const rf = { ...DEFAULT_RF, ...effectiveCalibration(back, model, DEFAULT_RF) }; assert.equal(rf.calInfo.calibrated, true);
  const print = (m, s) => buildReport(m, { rf: s, generatedAt: '2026-12-31' });
  assert.equal(print(model, rf), print(project.model, { ...DEFAULT_RF, ...patch }), 'same report on both sides'); assert.notEqual(print(model, rf), print(model, DEFAULT_RF));
});

test('moving an access point withdraws the fit until it is made again', () => {
  const { model } = surveyedSchool(), patch = calPatch(applyCalibration({ ...DEFAULT_RF }, fitOf(model, 300))), now = effectiveCalibration(patch, moveFirstAp(model), DEFAULT_RF);
  assert.equal(now.calInfo.calibrated, false); assert.equal(now.calInfo.stale, true); assert.equal(now.pathN, undefined, 'the old loss figures are not used');
});

test('60 readings are never called calibrated, and unusable rows are named', () => {
  const { model } = surveyedSchool(), fit = fitOf(model, 60); assert.equal(fit.calibrated, false); assert.ok(fit.reasons.length);
  const { readings, rejected } = parseReadings(`${surveyCsv(model, 5)}\n1,1,1,5,-60,NOBODY\n1,1,1,7,-60,${model.devices.find((d) => d.type === 'ap').id}`, model);
  assert.equal(readings.length, 5); assert.deepEqual(rejected.map((r) => r.row), [7, 8]);
});

test('an outdoor survey is compared, saved, restored and printed, and never changes the prediction', () => {
  const p = createProject({ name: 'Yard', scenario: 'school-grounds', floors: 1, now: 1, id: 'yard' }), ap = p.model.devices.find((d) => d.type === 'ap' && d.archetype === 'field'), before = siteCoverage(p.model).pct;
  const parsed = parseOutdoorSurveyCsv(`x_m,y_m,floor,band,rssi,ap\n${[[3, -52], [8, -58], [15, -66], [25, -71]].map(([d, v]) => `${ap.pos[0] + d},${ap.pos[2]},1,5,${v},${ap.id}`).join('\n')}`, p.model), analysis = analyzeOutdoorSurvey(p.model, parsed);
  assert.equal(analysis.summary.n, 4); assert.equal(analysis.provenance.calibrationApplied, false); assert.equal(siteCoverage(p.model).pct, before);
  const st = memoryStorage(), to = memoryStorage(), key = SIDECARS.outdoorSurvey + p.id; writeStore(st, upsertProject(emptyStore(), p)); st.setItem(key, JSON.stringify({ parsed, fileName: 'yard.csv' }));
  restoreBackup(to, parseBackup(JSON.stringify(buildBackup(st, { now: 1 }))), 2); const saved = JSON.parse(to.getItem(key));
  assert.deepEqual(analyzeOutdoorSurvey(readStore(to).projects[0].model, saved.parsed).summary, analysis.summary);
  assert.ok(buildReport(p.model, { outdoorSurvey: { ...analysis, fileName: saved.fileName }, generatedAt: '2026-12-31' }).includes('yard.csv'));
  pinned('survey-outdoor', analysis.samples.map((s) => ({ measuredDbm: s.rssi, predictedDbm: round(s.predictedDbm), distanceM: round(s.distanceM) })));
});
