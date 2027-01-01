import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { SCENARIOS, scenarioFloors, scenarioPlan, scenarioSummary } from '../src/projects.js';
import { SCENARIO_COUNTS } from '../src/scenario-counts.js';

test('the counts shipped for New project are what each template builds today', () => {
  assert.deepEqual(SCENARIO_COUNTS, SCENARIOS.map((s) => scenarioSummary(s.id, s.floors)), 'out of date: run node tools/scenario-counts.mjs in explorer/');
});

test('the floor count used to look a summary up is the one the plan is built with', () => {
  for (const s of SCENARIOS) for (const n of [1, 3, 99, NaN]) assert.equal(scenarioFloors(s, n), scenarioPlan(s.id, n).floors, `${s.id} ${n}`);
});

test('New project starts from the shipped counts and builds other floor counts one card per turn', async () => {
  const ui = await readFile(new URL('../src/projects-ui.js', import.meta.url), 'utf8');
  assert.match(ui, /new Map\(SCENARIO_COUNTS\.map/); assert.match(ui, /sumStop = inTurns\(todo/);
});
