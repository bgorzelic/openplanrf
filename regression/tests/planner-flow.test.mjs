// The everyday job in one go: make a design, change it, check it, hand it over, back it up, open it somewhere else.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createProject, emptyStore, readStore, saveProjectModel, upsertProject, writeStore } from '../../explorer/src/projects.js';
import { buildBackup, parseBackup, restoreBackup } from '../../explorer/src/backup.js';
import { applyProposal, channelPlan, planCsv, propose } from '../../explorer/src/autoplace.js';
import { movedModel } from '../../explorer/src/apdrag.js';
import { applyBomEdits, bomToCsv, buildBom } from '../../explorer/src/bom.js';
import { buildCableSheet } from '../../explorer/src/cable-sheet.js';
import { designFingerprint } from '../../explorer/src/fingerprint.js';
import { siteCoverage } from '../../explorer/src/coverage.js';
import { runRules } from '../../explorer/src/rules.js';
import { buildReport } from '../../explorer/src/report.js';
import { memoryStorage } from '../lib/storage.mjs';

const apsOf = (m) => m.devices.filter((d) => d.type === 'ap');
test('design, move, save, report, parts list, back up and restore all describe the same building', () => {
  const st = memoryStorage(), p = createProject({ name: 'Office', scenario: 'office', floors: 2, now: 1, id: 'flow' }), ap = apsOf(p.model)[0];
  const { model } = movedModel(p.model, ap.id, ap.pos[0] + 1.5, ap.pos[2]); writeStore(st, upsertProject(emptyStore(), p)); saveProjectModel(st, p.id, model, 2);
  const open = readStore(st).projects[0].model, print = designFingerprint(open); assert.notEqual(print, designFingerprint(p.model), 'a moved access point is another design'); assert.equal(print, designFingerprint(model));
  const report = buildReport(open, { generatedAt: '2026-12-31' }), csv = bomToCsv(applyBomEdits(buildBom(open), []), { fingerprint: print, date: '2026-12-31' });
  assert.ok(report.includes(print) && csv.includes(print), 'report and parts list carry the same design fingerprint'); assert.ok(report.includes(`${apsOf(open).length} access points`));
  assert.ok(buildCableSheet(open)); assert.doesNotMatch(report + csv, /\bNaN\b|\bundefined\b/);
  const to = memoryStorage(); restoreBackup(to, parseBackup(JSON.stringify(buildBackup(st, { now: 3 }))), 4); const there = readStore(to).projects[0];
  assert.equal(designFingerprint(there.model), print); assert.equal(buildReport(there.model, { generatedAt: '2026-12-31' }), report); assert.deepEqual(there.baseline, p.baseline, 'Reset still goes back to the first design');
});
test('automatic placement on a template covers it, cables it, and passes the checks; channels cover every access point', () => {
  const { model } = createProject({ name: 'School', scenario: 'school', floors: 2, now: 1, id: 's' }), before = JSON.stringify(model), next = applyProposal(model, propose(model, { refine: true }));
  assert.equal(JSON.stringify(model), before, 'a proposal changes nothing until it is applied'); assert.ok(siteCoverage(next).pct >= 98);
  assert.deepEqual(runRules(next).filter((r) => r.status === 'fail' || r.status === 'warn').map((r) => `${r.id}: ${r.detail}`), []);
  for (const a of apsOf(next)) assert.equal(next.links.filter((l) => l.kind === 'cable' && l.a === a.id).length, 1, `${a.id} has one cable`);
  const csv = planCsv(next, channelPlan(next)); for (const a of apsOf(next)) assert.ok(csv.includes(a.id), a.id);
});
