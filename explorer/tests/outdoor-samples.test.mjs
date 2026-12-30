import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createProject } from '../src/projects.js';
import { analyzeOutdoorSurvey, parseOutdoorSurveyCsv } from '../src/outdoor-survey.js';

// Regenerate with `node scripts/gen-outdoor-samples.mjs` if this fails after a layout or AP change.
for (const scenario of ['school-grounds', 'distribution-yard', 'clinic-campus']) {
  test(`sample CSV for ${scenario} imports with no rejected rows and every point compared`, () => {
    const text = readFileSync(new URL(`../../docs/samples/outdoor/${scenario}.csv`, import.meta.url), 'utf8');
    assert.match(text, /SYNTHETIC/);
    const model = createProject({ name: scenario, scenario, floors: 1, now: 1000 }).model;
    const parsed = parseOutdoorSurveyCsv(text, model);
    assert.equal(parsed.rejected.length, 0);
    assert.ok(parsed.readings.length >= 20);
    const analysis = analyzeOutdoorSurvey(model, parsed);
    assert.equal(analysis.summary.n, parsed.readings.length);
    assert.equal(analysis.provenance.calibrationApplied, false);
  });
}

import { sampleFor } from '../src/outdoor-samples.js';
import { outdoorSurveyHtml } from '../src/outdoor-survey-ui.js';

test('sampleFor picks the matching example sample and nothing for other designs', () => {
  for (const scenario of ['school-grounds', 'distribution-yard', 'clinic-campus']) {
    const model = createProject({ name: scenario, scenario, floors: 1, now: 1000 }).model;
    assert.equal(sampleFor(model)?.id, scenario);
  }
  assert.equal(sampleFor(createProject({ name: 'Office', scenario: 'office', floors: 1, now: 1000 }).model), null);
  assert.equal(sampleFor(null), null);
});

test('Load sample button shows only when a sample fits the open design', () => {
  assert.match(outdoorSurveyHtml({ sampleName: 'Distribution yard' }), /data-outdoor-act="sample"/);
  assert.doesNotMatch(outdoorSurveyHtml({}), /data-outdoor-act="sample"/);
});
