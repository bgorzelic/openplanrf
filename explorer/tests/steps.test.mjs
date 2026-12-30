import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createProject } from '../src/projects.js';
import { designSteps, stepReached } from '../src/workflow.js';

const modelOf = (scenario, floors = 1) => createProject({ name: scenario, scenario, floors, now: 0 }, null).model;
const rs = (...st) => st.map((status, i) => ({ id: `r${i}`, status, title: '', detail: '', offenders: [] }));
const template = await readFile(new URL('../template.html', import.meta.url), 'utf8'), app = await readFile(new URL('../src/app.js', import.meta.url), 'utf8');

test('five steps in job order, each with a status in words, a pane, and a place in the rail', () => {
  const steps = designSteps({ model: modelOf('office', 2), results: rs('pass'), coverage: { pct: 71.9, req: -67 } });
  assert.deepEqual(steps.map((s) => s.id), ['floor', 'aps', 'coverage', 'checks', 'deliver']);
  let at = 0;
  for (const s of steps) {
    assert.ok(s.status, s.id);
    assert.match(template, new RegExp(`<section class="pane" data-t="${s.tab}"`));
    const i = template.indexOf(`data-step="${s.id}"`); assert.ok(i > at, `${s.id} follows the step before it`); at = i;
    assert.match(template, new RegExp(`id="st-${s.id}"`));
  }
  assert.equal(steps[2].status, '71% meets \u221267 dBm', 'rounded down, so a gap is never rounded away'); assert.equal(steps[2].state, 'warn');
});

test('a floor with no access points claims nothing: no coverage figure and checks not run', () => {
  const by = Object.fromEntries(designSteps({ model: modelOf('blank'), results: rs('pass'), coverage: { pct: 0, req: -67 } }).map((s) => [s.id, s]));
  assert.equal(by.aps.status, 'None placed'); assert.equal(by.coverage.status, 'Nothing to predict'); assert.equal(by.checks.status, 'Not run');
});

test('checks name failures before warnings', () => {
  const st = (...r) => designSteps({ model: modelOf('office'), results: rs(...r) }).find((s) => s.id === 'checks');
  assert.equal(st('fail', 'fail', 'warn').status, '2 failing, 1 warning'); assert.equal(st('fail', 'warn').state, 'fail');
  assert.equal(st('warn').status, '1 warning'); assert.equal(st('pass', 'info').status, 'None failing');
});

test('the step reached is the first with something left to do', () => {
  assert.equal(stepReached({ model: modelOf('blank'), results: [] }).n, 2);
  assert.equal(stepReached({ model: modelOf('office'), results: rs('warn') }).n, 4);
  assert.equal(stepReached({ model: modelOf('office'), results: rs('pass') }).n, 5);
});

test('the report frame cannot run scripts, and saving, undo and Ask sit in the header', () => {
  assert.match(template, /<iframe id="rvframe"[^>]*sandbox="allow-same-origin allow-modals"/);
  const head = template.slice(template.indexOf('<header>'), template.indexOf('</header>'));
  for (const id of ['hsave', 'hundo']) assert.match(head, new RegExp(`id="${id}"`));
  assert.match(head, /data-t="agent"/); assert.match(app, /Show on plan/);
});
