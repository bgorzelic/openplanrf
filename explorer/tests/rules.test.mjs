import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { runRules, FAULTS, apsOn, cableLength } from '../src/rules.js';
import { DEFAULT_RF } from '../../engine/src/rf.mjs';
import { buildModel, scenarioPlan, SCENARIOS } from '../src/projects.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const load = () => JSON.parse(readFileSync(join(root, 'model.json'), 'utf8'));
const status = (m) => Object.fromEntries(runRules(m).map((r) => [r.id, r.status]));

test('the generated baseline passes every rule', () => {
  const s = status(load());
  for (const [id, v] of Object.entries(s)) assert.ok(v === 'pass' || v === 'info', `${id} is ${v}`);
});
test('baseline is multi-floor, multi-building, multi-campus', () => {
  const m = load();
  assert.equal(Object.keys(m.campuses).length, 2);
  assert.ok(new Set(m.devices.filter((d) => d.building).map((d) => d.building)).size >= 4);
  assert.ok(Math.max(...m.devices.map((d) => d.floor || 0)) >= 3);
  assert.equal(m.devices.filter((d) => d.type === 'ap').length, 72);
});
test('no closet is over capacity at baseline', () => {
  const m = load();
  for (const s of m.devices.filter((d) => d.type === 'access-switch')) assert.ok(apsOn(m, s.id) <= 18, s.id);
});
const expected = { overload: ['poe', 'ports'], neighbours: ['reuse'], uplink: ['uplinks'], subnet: ['ip'], ipsk6: ['ssid6'], port: ['ztp'], longrun: ['cable'], ssidIso: ['isolation'], noRoleIso: ['isolation'], oneRadius: ['radius'], wide5: ['widths'], loudTx: ['power', 'reuse'], noGateway: ['casting'] }; // 20 dBm APs hear same-group APs above carrier sense, so reuse trips too
for (const [key, rules] of Object.entries(expected)) {
  test(`fault "${key}" trips ${rules.join(' and ')} and nothing unrelated`, () => {
    const m = structuredClone(load()); FAULTS[key].apply(m);
    const s = status(m);
    for (const r of rules) assert.ok(s[r] === 'fail' || s[r] === 'warn', `${r} is ${s[r]}`);
    const others = Object.entries(s).filter(([id, v]) => !rules.includes(id) && (v === 'fail'));
    assert.deepEqual(others, [], 'unrelated rules failed');
  });
}
test('PoE threshold: 21 APs on one switch fails, 18 passes', () => {
  const m = load(); const sw = m.devices.find((d) => d.id === 'N-A1-SW-01');
  sw.extra_poe_ports = 10; assert.equal(status(m).poe, 'pass');
  sw.extra_poe_ports = 14; assert.equal(status(m).poe, 'fail');
});
test('PoE counts each device\'s own watts against the switch\'s own budget', () => {
  const m = load(), sw = m.devices.find((d) => d.id === 'N-A1-SW-01'), on = m.links.filter((l) => l.kind === 'cable' && l.b === sw.id).map((l) => m.devices.find((d) => d.id === l.a));
  on.forEach((a) => (a.watts = 15)); sw.extra_poe_ports = 14; assert.equal(status(m).poe, 'pass', 'lighter APs leave room for 14 extra ports');
  sw.watts_budget = 300; assert.equal(status(m).poe, 'fail'); assert.match(runRules(m).find((r) => r.id === 'poe').detail, /of 300 W/);
});
test('cable length counts both axes, height and slack', () => {
  const m = load(); const l = m.links.find((x) => x.kind === 'cable'); const d = Object.fromEntries(m.devices.map((x) => [x.id, x]));
  const a = d[l.a], b = d[l.b];
  const want = Math.abs(a.pos[0] - b.pos[0]) + Math.abs(a.pos[1] - b.pos[1]) + Math.abs(a.pos[2] - b.pos[2]) + 6;
  assert.ok(Math.abs(cableLength(m, l) - want) < 1e-9);
});
test('ZTP readiness fails when a deployable device lacks a serial, config or AP location', () => {
  for (const mutate of [
    (m) => { delete m.devices.find((d) => d.type === 'ap').serial; },
    (m) => { delete m.devices.find((d) => d.type === 'access-switch').ztp; },
    (m) => { delete m.devices.find((d) => d.type === 'ap').ztp.location; },
  ]) { const m = load(); mutate(m); assert.equal(status(m).ztp, 'fail'); }
});
test('CIDR validation catches containment and partial overlap, but not adjacent networks', () => {
  const nested = load(); nested.subnets[1].cidr = '10.1.0.128/25'; assert.equal(status(nested).ip, 'fail');
  const partial = load(); partial.subnets[1].cidr = '10.1.0.128/23'; assert.equal(status(partial).ip, 'fail');
  const adjacent = load(); adjacent.subnets[1].cidr = '10.1.1.0/24'; assert.equal(status(adjacent).ip, 'pass');
  const invalid = load(); invalid.subnets[1].cidr = '10.1.999.0/24'; assert.equal(status(invalid).ip, 'fail');
});

test('the model has three SSIDs and the School SSID maps staff and students to different VLANs', () => {
  const m = load();
  assert.deepEqual(m.ssids.map((s) => s.name), ['School', 'IoT', 'Guest']);
  assert.notEqual(m.ssids[0].vlan_by_group.staff, m.ssids[0].vlan_by_group.student);
});
test('6 GHz requires an explicit WPA3-class security mode, not 802.1X alone', () => {
  const m = load();
  for (const s of m.ssids.filter((x) => x.bands.includes('6'))) assert.equal(s.security, 'WPA3-Enterprise');
  delete m.ssids[0].security; assert.equal(status(m).ssid6, 'fail');
  m.ssids[0].security = 'WPA2-Enterprise'; assert.equal(status(m).ssid6, 'fail');
});
test('every AP config carries its radio profile widths and power', () => {
  const m = load();
  for (const a of m.devices.filter((d) => d.type === 'ap')) { assert.ok(a.ztp.radio['5'].width === 20 && a.ztp.radio['6'].width === 40); assert.deepEqual(a.ztp.ssids, ['School', 'IoT', 'Guest']); }
});

test('active RF offset and width are assessed as scenario warnings while measured reuse is recomputed', () => {
  const m = load();
  const base = Object.fromEntries(runRules(m).map((r) => [r.id, r]));
  const active = Object.fromEntries(runRules(m, { rf: { power: 20, width: 40 }, scenario: 'Stress' }).map((r) => [r.id, r]));
  assert.equal(base.reuse.status, 'pass');
  assert.equal(active.reuse.status, 'fail');
  assert.match(active.reuse.detail, /Stress, 5 GHz/);
  assert.equal(active.power.status, 'warn');
  assert.equal(active.widths.status, 'warn');
  assert.equal(active.accept.status, 'info');
});
test('radar check: only when DFS channels are allowed, passes when every AP has a safe channel, names the ones that do not', () => {
  const demo = JSON.parse(readFileSync(new URL('../model.json', import.meta.url))), find = (m, rf) => runRules(m, { rf: { ...DEFAULT_RF, ...rf } }).find((r) => r.id === 'dfs');
  assert.equal(find(demo, {}), undefined); assert.equal(find(demo, { dfs: true, width: 40 }).status, 'pass');
  const eu = structuredClone(demo); eu.site = { region: 'EU' }; for (const d of eu.devices) if (d.type === 'ap') d.outdoor = true; // outdoors in Europe every full-power channel has radar rules
  const r = find(eu, { dfs: true, width: 40 }); assert.notEqual(r.status, 'pass'); assert.equal(r.offenders.length, eu.devices.filter((d) => d.type === 'ap').length);
});
test('the US power check: no scenario design sends more than its channel allows, and one dB more in the ballpark is named', () => {
  const check = (m, o) => runRules(m, { rf: { ...DEFAULT_RF, ...o } }).find((r) => r.id === 'us-power');
  for (const sc of SCENARIOS) { const r = check(buildModel(scenarioPlan(sc.id, sc.floors))); assert.ok(!r || r.status === 'pass', `${sc.id}: ${r?.detail}`); if (['stadium', 'big-stadium', 'ballpark'].includes(sc.id)) assert.ok(r, `${sc.id} is checked`); }
  const m = buildModel(scenarioPlan('ballpark', 1)), r = check(m, { power: 1 }); assert.equal(r.status, 'fail'); assert.ok(r.offenders.length); assert.match(r.detail, /sends 14 dBm into 17 dBi on channel \d+, limit 13 dBm.*47 CFR 15\.407.*not a compliance test/);
  assert.equal(check({ ...m, site: { ...m.site, region: 'EU' } }, { power: 1 }), undefined, 'no US limit is applied elsewhere'); assert.equal(check(load()), undefined, 'silent when no antenna or power comes near the limit');
});

test('a fault is put in a copy: the design it came from is untouched, and one that does not apply is null', async () => {
  const { createProject } = await import('../src/projects.js'), { FAULTS, withFault } = await import('../src/rules.js'), m = createProject({ name: 'x', scenario: 'office', floors: 1 }).model, was = JSON.stringify(m), off = [];
  for (const k of Object.keys(FAULTS)) { const broken = withFault(m, k); assert.equal(JSON.stringify(m), was, k); if (!broken) off.push(k); }
  assert.deepEqual(off, ['uplink', 'subnet', 'ssidIso', 'noRoleIso']); assert.equal(withFault(withFault(m, 'loudTx'), 'loudTx'), null, 'already in the design');
});
