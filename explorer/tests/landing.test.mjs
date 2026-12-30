import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickHeroProject, heroSummary, heroCaption } from '../src/landing.js';
import { createProject, demoProject } from '../src/projects.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const demo = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'model.json'), 'utf8'));
const P = (name, t) => createProject({ name, scenario: 'office', floors: 1, now: t, id: `p-${name}` });

test('the featured project is the most recently edited; an empty store gives null', () => {
  assert.equal(pickHeroProject({ projects: [] }), null); assert.equal(pickHeroProject(undefined), null);
  const a = P('a', 1000), b = P('b', 5000), c = P('c', 3000);
  assert.equal(pickHeroProject({ projects: [a, b, c] }).id, 'p-b');
  const d = demoProject(demo, 100); assert.equal(pickHeroProject({ projects: [d] }).demo, true);
});

test('the summary reports the real first floor: coverage 0 to 100, checks counted, APs and floors from the model', () => {
  const m = createProject({ name: 'o', scenario: 'office', floors: 2, now: 1, id: 'x' }).model, s = heroSummary(m);
  assert.ok(s.pctPrimary >= 0 && s.pctPrimary <= 100); assert.equal(s.band, '5'); assert.equal(s.req, -67);
  assert.equal(s.aps, m.devices.filter((d) => d.type === 'ap').length); assert.equal(s.floors, 2); assert.ok(s.rulesPass <= s.rulesTotal && s.rulesTotal >= 10);
  assert.ok(s.res.bands['5'] && s.floorLabel.length > 3);
  assert.equal(heroSummary(null), null); assert.equal(heroSummary({ rooms: [], devices: [] }), null);
});

test('the bundled demo summary is computed, not typed in', () => {
  const s = heroSummary(demo); assert.equal(s.aps, demo.devices.filter((d) => d.type === 'ap').length); assert.ok(s.rulesTotal > 0);
});

test('the caption says where the figure comes from, quotes the computed result, and never drops the uncalibrated stamp', () => {
  const s = heroSummary(demo), c = heroCaption(s, { demo: true, name: 'Demo campus' });
  assert.match(c.where, /bundled demo, a synthetic site with reference hardware/); assert.match(c.where, /5 GHz/);
  assert.match(c.result, new RegExp(`${s.rulesPass} of ${s.rulesTotal} design checks pass`)); assert.match(c.result, /-67 dBm/);
  assert.equal(c.stamp, 'MODELLED, UNCALIBRATED'); assert.equal(heroCaption(s, { name: 'Oak' }, { calibrated: true }).stamp, 'MODELLED, CALIBRATED');
  assert.match(heroCaption(s, { name: 'Oak Primary' }).where, /^Oak Primary, your most recent project/);
  assert.match(c.tail, /bill of materials/);
});
