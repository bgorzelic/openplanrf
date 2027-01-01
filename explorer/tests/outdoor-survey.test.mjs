import test from 'node:test';
import assert from 'node:assert/strict';
import { createProject } from '../src/projects.js';
import { analyzeOutdoorSurvey, parseOutdoorSurveyCsv } from '../src/outdoor-survey.js';
import { outdoorSurveyHtml } from '../src/outdoor-survey-ui.js';
import { validSidecar } from '../src/sidecar.js';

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

const grounds = () => { const model = createProject({ name: 'Synthetic school', scenario: 'school-grounds', floors: 1, now: 1000 }).model; return { model, ap: model.devices.find((d) => d.type === 'ap' && d.outdoor) }; };
test('the required columns are enough, comments are skipped and empty cells are refused', () => {
  const { model, ap } = grounds(), x = ap.pos[0] + 5, y = ap.pos[2] + 5, H = 'x_m,y_m,band,rssi,ap\n';
  const ok = parseOutdoorSurveyCsv(`${H}# x_m,y_m: local plan metres, ap: id\n${x},${y},5,-60,${ap.id}`, model);
  assert.deepEqual(ok.rejected, []); assert.equal(ok.readings[0].floor, 1); assert.equal(ok.readings[0].row, 3);
  for (const row of [`${x},${y},5,,${ap.id}`, `,${y},5,-60,${ap.id}`, `${x},,5,-60,${ap.id}`]) assert.equal(parseOutdoorSurveyCsv(H + row, model).rejected.length, 1, row);
});

test('a reading taken inside a room is not an outdoor reading', () => {
  const { model, ap } = grounds(), room = model.rooms.find((r) => r.archetype === 'classroom' && r.floor === 1), [x, , z, w, , d] = room.box;
  const r = parseOutdoorSurveyCsv(`x_m,y_m,band,rssi,ap\n${x + w / 2},${z + d / 2},5,-60,${ap.id}`, model);
  assert.equal(r.readings.length, 0); assert.match(r.rejected[0].why, /indoor room/);
});

test('agreement on screen counts the points where measurement and model agree, as the report does', () => {
  const { model, ap } = grounds(), rows = [[5, -80], [6, -80], [250, -50], [260, -50]].map(([d, v]) => `${ap.pos[0] + d},${ap.pos[2] + d},5,${v},${ap.id}`);
  const analysis = analyzeOutdoorSurvey(model, parseOutdoorSurveyCsv(`x_m,y_m,band,rssi,ap\n${rows.join('\n')}`, model));
  assert.equal(analysis.summary.passRateAgreement, 0); assert.equal(analysis.summary.byBand['5'].agreementRate, 0);
  assert.match(outdoorSurveyHtml({ analysis }).match(/Pass-rate agreement[\s\S]*?<\/tbody>/)[0], /<td>0%<\/td><\/tr>/);
});

test('a restored survey cannot carry markup in its row counts', () => {
  const bad = '<img src=x onerror=alert(1)>', survey = (k) => JSON.stringify({ parsed: { readings: [], rejected: [], provenance: { [k]: bad } } });
  for (const k of ['inputRows', 'acceptedRows', 'rejectedRows']) assert.equal(validSidecar('outdoorSurvey', survey(k)), false, k);
  assert.ok(validSidecar('outdoorSurvey', JSON.stringify({ parsed: { readings: [], provenance: { inputRows: 3, acceptedRows: 0, rejectedRows: 3 } } })));
  const { model } = grounds(), html = outdoorSurveyHtml({ analysis: analyzeOutdoorSurvey(model, { readings: [], rejected: [], provenance: { inputRows: bad, acceptedRows: bad } }) });
  assert.ok(!html.includes(bad));
});
