import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const template = await readFile(new URL('../template.html', import.meta.url), 'utf8');
const ui = await readFile(new URL('../src/projects-ui.js', import.meta.url), 'utf8');
const app = await readFile(new URL('../src/app.js', import.meta.url), 'utf8');

test('import fields stay hidden during New project: the hidden attribute beats the grid display of .pfield', () => {
  assert.match(template, /id="pimportrow" hidden/);
  assert.match(template, /\.pfield\[hidden\]\{display:none\}/);
});

test('project cards are not interactive containers: the name is a real button and the actions are a sibling', () => {
  assert.doesNotMatch(ui, /role: 'button'/);
  assert.doesNotMatch(ui, /tabindex: '0'/);
  assert.match(ui, /el\('article', \{ class: 'pcard'/);
  assert.match(ui, /class: 'pnamebtn'/);
  assert.match(ui, /'aria-controls': id/);
});

test('the workspace has one Overview tool and pane, and the single report button sits inside it, not in Config', () => {
  assert.equal((template.match(/<button type="button" data-t="overview"/g) || []).length, 1);
  assert.match(template, /<symbol id="i-overview"/);
  assert.equal((template.match(/id="dlreport"/g) || []).length, 1);
  const pane = template.indexOf('id="pane-overview"'), bom = template.indexOf('id="pane-bom"'), report = template.indexOf('id="dlreport"');
  assert.ok(pane > 0 && report > pane && report < bom, 'the report button is inside the Overview pane');
  const cfg = template.indexOf('id="pane-cfg"'), pol = template.indexOf('id="pane-pol"');
  assert.ok(!(report > cfg && report < pol), 'the report button is not in the Config pane');
});

test('the Overview hooks exist for app.js to fill, and app.js saves on every model change and resets to the baseline', () => {
  for (const id of ['ovsave', 'ovnext', 'ovstages', 'ovcal']) assert.match(template, new RegExp(`id="${id}"`));
  assert.match(app, /function afterModelChange\(\) \{[\s\S]*persistModel\(\); overviewRender\(\);/);
  assert.match(app, /\$\('#reset'\)\.onclick = \(\) => \{ commit\(structuredClone\(RESET\), 'the reset'\)/); assert.doesNotMatch(app, /AP\.undo = \[\]/, 'a reset is one undo step and keeps the history');
  assert.match(app, /saveProjectModel\(LS, BOM_ID, model, Date\.now\(\), modelRev\)/);
});

test('the wizard shows real per-scenario numbers, cached and refreshed on floor changes, labelled as synthetic first-pass output', () => {
  assert.match(ui, /scenarioSummary/);
  assert.match(ui, /data-summary/);
  assert.match(ui, /scheduleSummaries/);
  assert.match(ui, /Synthetic layout, engine first pass, not a recommendation/);
  assert.match(template, /Synthetic layouts for planning/);
});

test('the warehouse high bay has a 3D tint of its own', () => {
  assert.match(app, /warehouse: 0x/);
});

test('a card shows the predicted map and result from the shared painter, computed after the page is up, and the page says it is uncalibrated', () => {
  assert.match(ui, /siteCoverage\(resolveModel\(project, baseModel\)\)/);
  assert.match(ui, /paintFloor\(x, res, '5', 'primary'/);
  assert.match(ui, /IntersectionObserver/);
  assert.match(template, /class="pintro">[^<]*Modelled, uncalibrated/);
  assert.ok(template.indexOf('id="pgrid"') < template.indexOf('id="phero"'), 'projects come before the introduction');
});

test('the Projects screen shows the journey guide and says edits are saved in this browser', () => {
  assert.match(template, /class="pjourney"/);
  assert.match(template, /saved in this browser/i);
});

test('the landing hero offers the real starts and an intake, and the facts strip is present', () => {
  assert.match(template, /<section id="phero" class="phero"/);
  assert.match(template, /id="hnew"/);
  assert.match(template, /id="himport"/);
  assert.match(template, /id="hintake"/);
  assert.match(template, /id="hgo"/);
  assert.match(template, /class="pfacts"/);
  assert.match(ui, /initHero/);
  assert.equal((template.match(/id="pnew"/g) || []).length, 1);
  assert.equal((template.match(/id="pimport"/g) || []).length, 1);
});

test('the projects screen offers backup and restore, and copies damaged data aside before its first write', () => {
  for (const id of ['pbackup', 'prestore', 'prestorefile', 'pdamage', 'pstatus']) assert.match(template, new RegExp(`id="${id}"`));
  assert.match(template, /\.pnotice\[hidden\]\{display:none\}/);
  assert.ok(ui.indexOf('preserveDamaged(storage') < ui.indexOf('writeStore(ls'), 'preserved first');
  assert.doesNotMatch(template, /cannot yet be exported/);
});

test('a fault goes in as an undo step on a copy, never into the open design itself', () => {
  assert.match(app, /withFault\(model, k\); if \(m\) commit\(m,/); assert.doesNotMatch(app, /f\.apply\(model\)/);
});

test('the project list starts on its own, after the workspace succeeded or failed', async () => {
  const main = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.doesNotMatch(app, /initProjects/); assert.match(main, /try \{ app = await import\('\.\/app\.js'\); \} catch \(e\) \{[^\n]*failed = openFailure/);
  assert.ok(main.indexOf('initProjects({') > main.indexOf('catch (e)')); assert.match(ui, /catch \{ return brokenCard\(p\); \}/);
});

test('leaving asks only while a change is not saved: on All projects and on closing the page', () => {
  assert.match(app, /const unsaved = \(\) => !leaving && \(lost \|\| !!sideFail\);/); assert.match(app, /'beforeunload', \(e\) => \{ if \(unsaved\(\)\)/);
  assert.match(app, /lost = false;\s+\} catch \(e\) \{ lost = true;/); assert.match(ui, /if \(!mayLeave\(\)\) return; setOpenId\(ls, null, tab\)/);
});
