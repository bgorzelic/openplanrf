// Files people already have on disk. Every release's files must open in today's apps with nothing lost.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { parseBackup, restoreBackup, SIDECARS } from '../../explorer/src/backup.js';
import { readStore } from '../../explorer/src/projects.js';
import { readCalibration } from '../../explorer/src/calibration-ui.js';
import { effectiveCalibration, parseReadings } from '../../explorer/src/calibration.js';
import { analyzeOutdoorSurvey } from '../../explorer/src/outdoor-survey.js';
import { buildReport } from '../../explorer/src/report.js';
import { createImportedProject } from '../../explorer/src/projects.js';
import { parseProject, serializeProject, toDesigner } from '../../importer/src/project.mjs';
import { memoryStorage } from '../lib/storage.mjs';

const root = new URL('../saved/', import.meta.url);
for (const version of readdirSync(root)) {
  const read = (name) => readFileSync(new URL(`${version}/${name}`, root), 'utf8');
  const restored = () => { const st = memoryStorage(), result = restoreBackup(st, parseBackup(read('planner-backup.json')), 5); return { st, result, project: (id) => readStore(st).projects.find((p) => p.id === id) }; };

  test(`${version}: a planner backup restores every project and every saved edit, byte for byte`, () => {
    const file = JSON.parse(read('planner-backup.json')), { st, result } = restored();
    assert.deepEqual(result, { added: 2, copied: 0, skipped: 0 }); assert.deepEqual(readStore(st).projects, file.projects);
    for (const [id, kinds] of Object.entries(file.sidecars)) for (const [kind, text] of Object.entries(kinds)) { assert.ok(SIDECARS[kind], `${kind} is no longer saved`); assert.equal(st.getItem(SIDECARS[kind] + id), text, `${id} ${kind}`); }
  });
  test(`${version}: the restored design, its settings and its edits give a report`, () => {
    const { st, project } = restored(), { model } = project('saved-office'), saved = (kind) => JSON.parse(st.getItem(SIDECARS[kind] + 'saved-office'));
    const fit = readCalibration(st, 'saved-office'), { rf } = saved('rfSettings'), now = effectiveCalibration(fit, model, rf);
    assert.equal(now.calInfo.n, 200); assert.ok(now.calInfo.calibrated || now.calInfo.stale, 'a fit made under other settings may go stale, but never silently');
    const html = buildReport(model, { rf: { ...rf, ...fit }, bomEdits: saved('bomEdits'), generatedAt: '2026-12-31' });
    assert.ok(html.includes(`${model.devices.filter((d) => d.type === 'ap').length} access points`)); assert.ok(html.includes('two spares')); assert.doesNotMatch(html, /\bNaN\b|\bundefined\b/);
  });
  test(`${version}: its survey readings are still read, none refused`, () => {
    const { st, project } = restored(), office = parseReadings(read('office-survey.csv'), project('saved-office').model);
    assert.equal(office.readings.length, 200); assert.deepEqual(office.rejected, []);
    const yard = analyzeOutdoorSurvey(project('saved-clinic').model, JSON.parse(st.getItem(SIDECARS.outdoorSurvey + 'saved-clinic')).parsed);
    assert.equal(yard.summary.n, 3); assert.deepEqual(yard.skipped, []);
  });
  test(`${version}: an importer plan opens, and saves again with the same walls and rooms`, () => {
    const file = JSON.parse(read('importer-plan.json')), again = JSON.parse(JSON.stringify(serializeProject(parseProject(read('importer-plan.json')))));
    assert.equal(file.rooms.length, 2); for (const key of ['walls', 'rooms', 'scale', 'image']) assert.deepEqual(again[key], file[key], key);
    assert.deepEqual(toDesigner(parseProject(file)).rooms, JSON.parse(read('importer-designer.json')).rooms);
  });
  test(`${version}: an exported plan still becomes a planner project`, () => {
    const p = createImportedProject({ name: 'Old export', design: JSON.parse(read('importer-designer.json')), now: 1, id: 'old' });
    for (const name of ['Classroom 101', 'Band Room 102']) assert.ok(p.model.rooms.some((r) => r.name === name), name);
    assert.ok(p.model.devices.some((d) => d.type === 'ap'));
  });
}
