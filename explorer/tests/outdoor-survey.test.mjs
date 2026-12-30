import test from 'node:test';
import assert from 'node:assert/strict';
import { createProject } from '../src/projects.js';
import { analyzeOutdoorSurvey, parseOutdoorSurveyCsv } from '../src/outdoor-survey.js';
import { outdoorSurveyHtml } from '../src/outdoor-survey-ui.js';

const header = 'x_m,y_m,floor,band,rssi,ap,zone,height_m,latitude,longitude,timestamp,client,survey,los_observed,adapter,bssid,channel,width_mhz,method,weather,temperature_c,wind_mps,notes';

test('outdoor CSV uses a modeled outdoor AP and produces explicitly uncalibrated point comparisons', () => {
  const model = createProject({ name: 'Synthetic school', scenario: 'school-grounds', floors: 1, now: 1000 }).model;
  const ap = model.devices.find((d) => d.type === 'ap' && d.archetype === 'field');
  const csv = `${header}\n30,25,1,5,-60,${ap.id},Practice field,1,,,2026-10-01T12:00:00Z,handset,Walk 1,yes,adapter A,,36,20,walking,clear,18,1,`;
  const parsed = parseOutdoorSurveyCsv(csv, model);
  assert.equal(parsed.readings.length, 1);
  const analysis = analyzeOutdoorSurvey(model, parsed);
  assert.equal(analysis.summary.n, 1);
  assert.ok(Number.isFinite(analysis.samples[0].predictedDbm));
  assert.equal(analysis.provenance.calibrationApplied, false);
  assert.ok(analysis.warnings.some((x) => /not a fitted outdoor calibration/.test(x)));
});

test('separate survey runs and dates remain visible in warnings, comparisons and report UI', () => {
  const model = createProject({ name: 'Synthetic school', scenario: 'school-grounds', floors: 1, now: 1000 }).model;
  const ap = model.devices.find((d) => d.type === 'ap' && d.archetype === 'field');
  const csv = `${header}\n30,25,1,5,-60,${ap.id},Practice field,1,,,2026-10-01T12:00:00Z,handset,Before change,yes,adapter A,,36,20,walking,clear,18,1,\n31,25,1,5,-62,${ap.id},Practice field,1,,,2026-10-03T12:00:00Z,handset,After change,yes,adapter A,,36,20,walking,clear,18,1,`;
  const parsed = parseOutdoorSurveyCsv(csv, model), analysis = analyzeOutdoorSurvey(model, parsed);
  assert.deepEqual(Object.keys(analysis.summary.bySurvey).sort(), ['After change', 'Before change']);
  assert.ok(analysis.warnings.some((x) => /Multiple named survey runs/.test(x)));
  assert.ok(analysis.warnings.some((x) => /span multiple dates/.test(x)));
  const html = outdoorSurveyHtml({ analysis });
  assert.match(html, /Compare survey runs/);
  assert.match(html, /steady pace/);
});
