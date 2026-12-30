import test from 'node:test';
import assert from 'node:assert/strict';
import { createProject } from '../src/projects.js';
import { runRules } from '../src/rules.js';
import { nextAction, workflowStages, caveat } from '../src/workflow.js';

const modelOf = (scenario, floors = 1) => createProject({ name: scenario, scenario, floors, now: 0 }, null).model;
const withResults = (statuses) => statuses.map((status, i) => ({ id: `r${i}`, status, title: '', detail: '', offenders: [] }));

test('next action: place APs first when there are none, then review failing or warning checks, then the BOM and report', () => {
  const blank = modelOf('blank'), office = modelOf('office', 1);
  assert.equal(nextAction({ model: blank, results: runRules(blank) }).go, 'des');
  assert.match(nextAction({ model: blank, results: [] }).text, /place access points/);
  assert.equal(nextAction({ model: office, results: withResults(['fail', 'warn', 'pass']) }).go, 'chk');
  assert.match(nextAction({ model: office, results: withResults(['fail', 'warn']) }).text, /1 failing check and 1 warning/);
  assert.match(nextAction({ model: office, results: withResults(['warn', 'warn']) }).text, /2 warnings/);
  assert.equal(nextAction({ model: office, results: withResults(['pass', 'info']) }).go, 'bom');
});

test('stages: five in order, each with a text status, a one-line summary and an action to an existing tool, and no scores', () => {
  const office = modelOf('office', 2);
  const stages = workflowStages({ model: office, results: runRules(office), calibrated: false });
  assert.deepEqual(stages.map((s) => s.id), ['floor', 'design', 'checks', 'bom', 'report']);
  for (const s of stages) {
    assert.ok(s.status.length > 0 && s.summary.length > 0 && s.action.label.length > 0, s.id);
    assert.ok(['plan', 'des', 'chk', 'bom', 'report'].includes(s.action.go), s.id);
    assert.doesNotMatch(`${s.status} ${s.summary}`, /%|score|\/100|ready to bid/i, s.id);
  }
});

test('a blank floor says so: no APs placed, and the checks are reported as not run rather than passing', () => {
  const blank = modelOf('blank');
  const by = Object.fromEntries(workflowStages({ model: blank, results: runRules(blank), calibrated: false }).map((s) => [s.id, s]));
  assert.equal(by.design.status, 'No APs placed');
  assert.equal(by.checks.status, 'Not run: no APs placed');
  assert.equal(by.checks.summary, 'Nothing to test until APs are placed');
});

test('the calibration caveat is always present and says which state the predictions are in', () => {
  assert.match(caveat(false), /uncalibrated/);
  assert.match(caveat(true), /Calibrated to survey readings/);
});

test('the BOM stage counts the edits in effect', () => {
  const office = modelOf('office', 1);
  const bom = workflowStages({ model: office, results: [], bomEdits: [{ key: 'ap:REF-AP', qty: 5 }] }).find((s) => s.id === 'bom');
  assert.match(bom.summary, /1 edit$/);
});
