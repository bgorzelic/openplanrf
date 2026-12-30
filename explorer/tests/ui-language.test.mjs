import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const app = await readFile(new URL('../src/app.js', import.meta.url), 'utf8');
const template = await readFile(new URL('../template.html', import.meta.url), 'utf8');

test('APs use one consistent beacon geometry instead of a shape vocabulary', () => {
  assert.doesNotMatch(app, /const SHAPE/);
  assert.doesNotMatch(template, /Group A disc|B box|C cone|D diamond|20-sided|12-sided/i);
  assert.doesNotMatch(template, /Channel reuse groups/); // no colour legend: a reuse group has no colour
  assert.match(app, /'netap'|netap/);
});

test('axis gizmo stays visible alongside the text camera controls', () => {
  assert.doesNotMatch(template, /id="gizmo"[^>]* hidden/);
  assert.match(template, /id="views"/);
});

test('an AP is plain hardware: colour on it means state only, and channels are numbers that start switched off', () => {
  assert.doesNotMatch(app + template, /letterMat|GROUP_HEX|Channel reuse groups/);
  assert.match(app, /VCOL = \{ ok: PLAIN,/); assert.match(app, /chan: false/);
  assert.match(template, /id="chan">Show 5 GHz channel numbers/);
});

test('fault controls are described as injectors, not tests', () => {
  assert.match(template, /13 fault injectors/);
});

// Codex's canvas-first intent, kept under the confirmed engineering layout (LAYOUT-BRIEF.md): the map owns the space, tools open one at a
// time from a rail, and the inspector exists only while something is selected.
test('workspace is canvas-first: rail with one drawer, inspector on selection, status bar', () => {
  assert.match(template, /<body data-mode="plan">/);
  assert.match(template, /<nav id="rail"/);
  for (const t of ['des', 'rf', 'chk', 'cfg', 'layers', 'demo', 'help']) assert.match(template, new RegExp(`<button type="button" data-t="${t}"`));
  assert.match(template, /<div id="dtabs"[^>]*>.*data-d="bom".*data-d="ztp"/); // the rollout is the second page of Deliver
  assert.match(template, /<aside id="drawer"[^>]* hidden>/);
  assert.match(template, /<aside id="inspector"[^>]* hidden>/);
  assert.match(template, /<footer id="statusbar">/);
  assert.match(app, /\$\('#inspector'\)\.hidden = !d;/);
  assert.doesNotMatch(template, /class="tabs"|id="tooltoggle"|id="detailtoggle"/);
});
