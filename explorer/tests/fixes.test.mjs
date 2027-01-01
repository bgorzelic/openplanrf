import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createProject } from '../src/projects.js';
import { runRules, FAULTS, LIMITS, cableLength } from '../src/rules.js';
import { heatmap, floorsOf } from '../src/heatmap.js';
import { assessRooms } from '../src/room-diagnosis.js';
import { DEFAULT_RF } from '../../engine/src/rf.mjs';
import { fixRoom, fixRule, fixRuleAsync, addAp, checksDelta, fixable, roomFixText, trialCell, GOAL_PCT } from '../src/fixes.js';
import { fixBarHtml } from '../src/fix-ui.js';

const demo = JSON.parse(readFileSync(new URL('../model.json', import.meta.url), 'utf8'));
const hospital = createProject({ name: 'h', scenario: 'hospital', floors: 2, now: 1, id: 'h' }).model;
// The template itself has no gaps, so take out the AP that serves Patient room 112, with its cable and switch port
const GONE = 'N-A1-AP-11'; hospital.devices = hospital.devices.filter((d) => d.id !== GONE); hospital.links = hospital.links.filter((l) => l.a !== GONE && l.b !== GONE);
for (const d of hospital.devices) if (d.ztp?.ports) d.ztp.ports = d.ztp.ports.filter((p) => p.device !== GONE);
const broken = (k) => { const m = structuredClone(demo); FAULTS[k].apply(m); return m; };
const status = (m, id) => runRules(m).find((r) => r.id === id).status;

test('a room with no primary signal gets options that reach the goal, and the figures match the plan heatmap', () => {
  const before = structuredClone(hospital), f = fixRoom(hospital, { name: 'Patient room 112' });
  assert.deepEqual(hospital, before, 'the design passed in is not changed');
  assert.equal(f.goal, 'primary'); assert.ok(f.best >= 0); const o = f.options[f.best];
  assert.ok(o.reaches && o.after.primary >= GOAL_PCT); assert.equal(o.worse.length, 0, 'the recommended option harms no other room');
  assert.equal(f.cell, 1);
  const res = heatmap(o.model, DEFAULT_RF, floorsOf(o.model)[0], { bands: ['5'] }), r = assessRooms(res, '5').find((q) => q.name === 'Patient room 112');
  assert.ok(Math.abs(r.pct - o.after.all) < 1e-9, 'the all-four figure is the one the plan shows after Apply');
  assert.match(roomFixText(f, o).join(' '), /modelled, uncalibrated/);
});

test('an option that hurts neighbouring rooms says which, and is never the recommendation when a clean one exists', () => {
  const f = fixRoom(hospital, { name: 'Patient room 112' }), hurt = f.options.find((o) => o.worse.length);
  assert.ok(hurt, 'moving the only AP away is offered as the no-hardware choice'); assert.notEqual(f.options.indexOf(hurt), f.best);
  assert.match(roomFixText(f, hurt).join(' '), /Gets worse: Patient room/);
});

test('a room that is fine, unknown or ambiguous is explained, not changed', () => {
  assert.match(fixRoom(hospital, { name: 'Nowhere' }).why, /no room called/);
  const dup = { ...hospital, rooms: [...hospital.rooms, { ...hospital.rooms[0], floor: 2 }] }; assert.match(fixRoom(dup, { name: hospital.rooms[0].name }).why, /More than one room/);
  const office = createProject({ name: 'o', scenario: 'office', floors: 1, now: 1 }).model, ok = fixRoom(office, { name: 'Office 101' }); assert.match(ok.why, /already meets/); assert.equal(ok.options.length, 0);
});

test('an added AP is wired like any other: unique id, port, address, closet inside its limits, and it breaks no check', () => {
  const r = hospital.rooms.find((x) => x.name === 'Patient room 112'), { model: m, device } = addAp(hospital, { campus: 'N', building: 'A', floor: 1, x: r.box[0] + 2, z: r.box[2] + 2 }), d = m.devices.find((x) => x.id === device.id);
  assert.equal(new Set(m.devices.map((x) => x.id)).size, m.devices.length); assert.equal(new Set(m.devices.map((x) => x.mgmt_ip).filter(Boolean)).size, m.devices.filter((x) => x.mgmt_ip).length);
  assert.equal(new Set(m.devices.map((x) => x.serial).filter(Boolean)).size, m.devices.filter((x) => x.serial).length);
  assert.ok(m.devices.filter((x) => x.closet === d.closet).every((x, _, l) => l.filter((y) => y.port === x.port).length === 1), 'no two devices share a port');
  assert.ok(cableLength(m, m.links.find((l) => l.a === d.id)) <= LIMITS.cableMax);
  assert.ok(m.devices.find((x) => x.id === d.closet).ztp.ports.some((p) => p.device === d.id && p.port === d.port), 'the switch config lists it');
  assert.equal(checksDelta(runRules(hospital), runRules(m)).worse.length, 0);
  assert.throws(() => addAp(hospital, { campus: 'N', building: 'A', floor: 1, x: -500, z: 0 }), /outside every room/);
  const full = structuredClone(hospital); full.devices.filter((x) => x.type === 'access-switch').forEach((s) => (s.ports = 6)); assert.throws(() => addAp(full, { campus: 'N', building: 'A', floor: 1, x: r.box[0] + 2, z: r.box[2] + 2 }), /no closet/);
});

test('the coverage check on the hospital clears, and stopping early returns nothing', async () => {
  const seen = [], f = await fixRuleAsync(hospital, 'coverage', {}, { onStep: (s) => seen.push(s.room) });
  assert.ok(f.option.reaches); assert.equal(status(f.option.model, 'coverage'), 'pass'); assert.ok(f.option.added.length >= 1 && seen.length === f.option.offenders[0]);
  assert.equal(await fixRuleAsync(hospital, 'coverage', {}, { stopped: () => true }), null);
});

for (const [fault, id] of [['overload', 'poe'], ['neighbours', 'reuse'], ['uplink', 'uplinks'], ['ipsk6', 'ssid6'], ['ssidIso', 'isolation'], ['noRoleIso', 'isolation'], ['wide5', 'widths'], ['loudTx', 'power'], ['noGateway', 'casting'], ['port', 'ztp']]) {
  test(`fault "${fault}": the fix clears ${id} and makes no other check worse`, () => {
    const m = broken(fault); assert.notEqual(status(m, id), 'pass'); const { option } = fixRule(m, id);
    assert.ok(option.reaches && option.changes.length); assert.equal(status(option.model, id), 'pass'); assert.deepEqual(option.checks.worse, []);
  });
}
test('checks that need equipment or a decision say what is missing instead of inventing it', () => {
  assert.equal(fixable('radius'), false); const r = fixRule(broken('oneRadius'), 'radius'); assert.equal(r.option, null); assert.match(r.why, /second RADIUS server/);
  assert.match(fixRule(broken('subnet'), 'ip').why, /address plan/); assert.match(fixRule(broken('longrun'), 'cable').why, /No closet is within 90 m/);
  assert.match(fixRule(demo, 'poe').why, /already passes/);
});
test('large floors are tried on a coarser grid, small ones at the plan grid', () => {
  const mall = createProject({ name: 'm', scenario: 'mall', now: 1 }).model; assert.ok(trialCell(mall, floorsOf(mall)[0]) > 1); assert.equal(trialCell(hospital, floorsOf(hospital)[0]), 1);
});
test('the bar escapes names, marks the chosen option, and offers Apply only when there is something to apply', () => {
  const o = (label) => ({ label, changes: ['Move <b>AP</b>'], lines: ['x'], spatial: true }), h = fixBarHtml({ state: 'ready', title: 'Fix <img>', options: [o('A'), o('B')], at: 1, side: 'after' });
  assert.doesNotMatch(h, /<img>|<b>AP/); assert.match(h, /data-i="1" aria-pressed="true"/); assert.match(h, /data-fix-act="apply"/); assert.doesNotMatch(fixBarHtml({ state: 'none', title: 't', text: 'x' }), /apply/); assert.equal(fixBarHtml(null), '');
});

test('a what-if width warning cannot be reported fixed by a baseline radio edit', () => {
  const rf = { ...DEFAULT_RF, width: 40 };
  const results = runRules(demo, { rf });
  assert.equal(results.find((r) => r.id === 'widths').status, 'warn');
  const fix = fixRule(demo, 'widths', { rf, results });
  assert.ok(!fix.option || !fix.option.reaches);
});
