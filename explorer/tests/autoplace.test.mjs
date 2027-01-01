// Auto-placement adapter and channel plan: placement output -> campus AP devices that the rule engine accepts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import { runRules } from '../src/rules.js';
import { propose, applyProposal, diffDesign, channelPlan, dfsText, planCsv, planFloors, compareDesign, groupsFromPlan, reuseGroups, zigbeeText } from '../src/autoplace.js';
import { SAMPLES, createProject } from '../src/projects.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const load = (f) => JSON.parse(readFileSync(join(root, f), 'utf8'));
const bad = (m) => runRules(m).filter((r) => r.status !== 'pass' && r.status !== 'info').map((r) => `${r.id} ${r.status}: ${r.detail}`);
const inBox = (d, r) => d.pos[0] >= r.box[0] && d.pos[0] <= r.box[0] + r.box[3] && d.pos[2] >= r.box[2] && d.pos[2] <= r.box[2] + r.box[5] && d.pos[1] > r.box[1] && d.pos[1] < r.box[1] + r.box[4];

for (const f of ['model.json', 'model.json']) {
  test(`${f}: adapter produces valid AP devices (names, closets, positions, floors)`, () => {
    const m = load(f), p = propose(m), sws = new Set(m.devices.filter((d) => d.type === 'access-switch').map((d) => d.id));
    assert.ok(p.aps.length > 0);
    assert.equal(new Set(p.aps.map((d) => d.id)).size, p.aps.length, 'unique ids');
    for (const d of p.aps) {
      assert.match(d.id, /^[NS]-[A-D]\d-AP-\d{2}$/);
      assert.ok(d.id.startsWith(`${d.campus}-${d.building}${d.floor}-`), `${d.id} name carries its building and floor`);
      assert.ok((d.closet && sws.has(d.closet) && d.port > 0) || d.unassigned, `${d.id} has a closet or is flagged`);
      const r = m.rooms.find((x) => x.name === d.room && x.campus === d.campus && x.building === d.building && x.floor === d.floor);
      assert.ok(r, `${d.id} room ${d.room} exists on floor ${d.floor}`); assert.ok(inBox(d, r), `${d.id} pos ${d.pos} inside ${r.name} ${r.box}`);
      assert.equal(d.ztp.uplink.switch, d.closet); assert.equal(d.ztp.reuse_group, d.group); assert.equal(d.ztp.location.floor, d.floor);
    }
    const floors = (list) => [...new Set(list.map((x) => `${x.campus}-${x.building}-${x.floor}`))].sort();
    assert.deepEqual(floors(p.aps), floors(m.devices.filter((d) => d.type === 'ap')), 'floors preserved');
  });
  test(`${f}: applying the proposal keeps every rule passing; the capacity-only first pass may leave coverage warnings, and refining removes most of them`, () => {
    const m = load(f), a = applyProposal(m, propose(m));
    assert.deepEqual(bad(a).filter((x) => !/^coverage warn/.test(x)), []);
    const short = (x) => runRules(x).find((r) => r.id === 'coverage').offenders.length; assert.ok(short(applyProposal(m, propose(m, { refine: true }))) <= 1);
    assert.equal(a.links.filter((l) => l.kind === 'cable').length, a.devices.filter((d) => d.type === 'ap' && d.closet).length);
    for (const w of a.devices.filter((d) => d.type === 'access-switch')) assert.deepEqual(w.ztp.ports.map((x) => x.device).sort(), a.devices.filter((d) => d.closet === w.id).map((d) => d.id).sort());
    assert.deepEqual(m, load(f), 'input model untouched');
    for (const k of ['serial', 'mgmt_ip']) { const v = a.devices.map((d) => d[k]).filter(Boolean); assert.equal(new Set(v).size, v.length, `${k} unique`); }
  });
}

test('proposal: per-floor counts add up, and no closet goes past its usable ports', () => {
  const m = load('model.json'), p = propose(m), d = diffDesign(m, p), aps = m.devices.filter((x) => x.type === 'ap');
  assert.equal(d.floors.reduce((t, f) => t + f.cur, 0), aps.length); assert.equal(d.floors.reduce((t, f) => t + f.prop, 0), p.aps.length);
  for (const f of d.floors) assert.equal(f.cur, aps.filter((x) => `${x.campus}-${x.building}-${x.floor}` === f.key).length, f.key);
  for (const c of p.summary.closets) assert.ok(c.aps <= c.max, `${c.id}: ${c.aps} APs on ${c.max} usable ports`);
  assert.equal(d.kept + d.moved.length + d.added.length, p.aps.length);
  assert.equal(d.cur - d.removed.length, d.kept + d.moved.length);
});

test('a closet with no room left marks its APs unassigned, and the rules show it', () => {
  const m = load('model.json'); for (const w of m.devices.filter((d) => d.type === 'access-switch' && d.building === 'B')) w.extra_poe_ports = 10; // 8 AP ports left on each B closet
  const p = propose(m), a = applyProposal(m, p), u = p.aps.filter((d) => d.unassigned);
  assert.ok(u.length > 0); assert.ok(u.every((d) => d.building === 'B' && d.closet === null && d.port === null));
  const z = runRules(a).find((r) => r.id === 'ztp'); assert.equal(z.status, 'fail'); assert.deepEqual(z.offenders.sort(), u.map((d) => d.id).sort());
});

test('no stagger and a lower clients-per-AP change the proposal as expected', () => {
  const m = load('model.json'), base = propose(m), flat = propose(m, { stagger: false }), dense = propose(m, { clientsPerAp: 35 });
  assert.ok(diffDesign(m, flat).moved.length < diffDesign(m, base).moved.length);
  assert.ok(dense.aps.length > base.aps.length);
});

test('refine with the heatmap coverage function only adds APs, each inside a room', () => {
  const m = load('model.json'), base = propose(m), r = propose(m, { refine: true, rounds: 3 });
  assert.ok(r.aps.length >= base.aps.length); assert.ok(r.summary.refined <= 3 * 4);
  for (const d of r.aps) assert.ok(m.rooms.some((x) => x.name === d.room && inBox(d, x)), d.id);
});

test('reuse groups from DSATUR satisfy the reuse rule by construction', () => {
  const m = load('model.json'), a = applyProposal(m, propose(m)), aps = a.devices.filter((d) => d.type === 'ap');
  assert.deepEqual(reuseGroups(aps, a), aps.map((d) => d.group));
  assert.equal(runRules(a).find((r) => r.id === 'reuse').status, 'pass');
});

test('channel plan CSV has one row per AP and the per-floor tables cover every AP once', () => {
  for (const f of ['model.json', 'model.json']) {
    const m = load(f), p = channelPlan(m, { width5: 20, dfs: true, width6: 80, share24: 1 / 3 }), csv = planCsv(m, p).split('\n'), n = m.devices.filter((d) => d.type === 'ap').length;
    assert.equal(csv[0], 'building,floor,AP,room,ch5,ch5_if_radar,ch6,ch24'); assert.equal(planCsv(m, channelPlan(m)).split('\n')[0], 'building,floor,AP,room,ch5,ch6,ch24', 'no radar column when DFS is off'); assert.equal(csv.length - 1, n);
    assert.equal(new Set(csv.slice(1).map((l) => l.split(',')[2])).size, n);
    assert.equal(planFloors(m, p).reduce((x, fl) => x + fl.rows.length, 0), n);
    assert.equal(csv.slice(1).filter((l) => !l.endsWith(',off')).length, Math.round(n / 3), 'one AP in three keeps 2.4 GHz');
  }
});

test('planner vs design comparison, and the per-AP plan applied as reuse groups', () => {
  const m = load('model.json'), p = channelPlan(m), c = compareDesign(m, p), g = groupsFromPlan(m, p), aps = g.devices.filter((d) => d.type === 'ap');
  assert.equal(c.groups, new Set(m.devices.filter((d) => d.type === 'ap').map((d) => d.group)).size);
  assert.equal(new Set(aps.map((d) => d.group)).size, c.plannerUsed);
  assert.ok(aps.every((d) => d.ztp.reuse_group === d.group));
  const back = compareDesign(g, p); assert.ok(back.samePartition, 'the design now partitions APs exactly as the planner does');
});

test('the plan says in words how many access points are on radar channels, why, and where each goes', () => {
  const m = load('model.json'), p = channelPlan(m, { width5: 40, dfs: true }), t = dfsText(p);
  assert.match(t, new RegExp(`^${p.dfs.count} of 72 access points use DFS channels`)); assert.match(t, /Each has a channel without radar rules to move to/); assert.match(t, /30 minutes/); assert.match(t, /United States.*assumed/); assert.doesNotMatch(t, /undefined|NaN|null/);
  assert.equal(dfsText(channelPlan(m)), ''); assert.match(dfsText(channelPlan(m, { dfs: true })), /^No access point needs a DFS channel/);
  assert.match(dfsText({ aps: [1, 2], dfs: { ...p.dfs, count: 2, noSafe: ['AP-01', 'AP-02'], assumed: false } }), /AP-01 and AP-02 have no such channel/);
  const row = p.aps.find((a) => a.dfs); assert.ok(planCsv(m, p).split('\n').some((l) => l.includes(`,${row.id},`) && l.includes(`,${row.ch5},${row.dfs.safe},`)));
});

// ---------- Zigbee and Thread advice ----------
// Every AP's 5, 6 and 2.4 GHz channel on the demo and the three samples, hashed on main at aae714a (2026-12-25), before the advice existed.
// A change to a sample or to the planner moves these on purpose; record them again then, from a tree without the other change.
// The three samples with outdoor areas were recorded again on 2026-12-26, when outdoor paths began to go over and round buildings; the demo did not move.
// And again the same day when the planner went from 70 to 50 clients per AP, which adds APs to all three; the demo's APs are fixed.
const BEFORE = { demo: [72, '3e54e64358db5d05'], 'school-grounds': [45, 'd118b1e11bbc101f'], 'distribution-yard': [36, 'a73fb0022233c508'], 'clinic-campus': [34, '2e6c4b430d184e0a'] };
const site = (id) => (id === 'demo' ? load('model.json') : createProject({ name: id, scenario: id, floors: 1, now: 1, id }).model);
test('the Zigbee and Thread advice changes no Wi-Fi channel on any sample site, and the CSV carries none of it', () => {
  assert.deepEqual(Object.keys(BEFORE), ['demo', ...SAMPLES.map((x) => x[2])], 'every sample site is compared');
  for (const [id, [n, hash]] of Object.entries(BEFORE)) {
    const m = site(id), p = channelPlan(m), rows = p.aps.map((a) => [a.id, a.ch5, a.ch6, a.ch24 ?? null]);
    assert.equal(rows.length, n, id); assert.equal(createHash('sha256').update(JSON.stringify(rows)).digest('hex').slice(0, 16), hash, `${id}: channel assignments`);
    const { zigbee, ...bare } = p; assert.equal(planCsv(m, p), planCsv(m, bare), id); assert.doesNotMatch(planCsv(m, p), /zigbee|thread/i);
    assert.deepEqual(zigbee.wifiChannels, [...new Set(p.aps.map((a) => a.ch24).filter((c) => c != null))].sort((a, b) => a - b), `${id}: advice is for the channels in use`);
  }
});
test('the pane text names the clear channels with the most room first, in two whole sentences, and says what it leaves out', () => {
  const m = load('model.json'), t = zigbeeText(channelPlan(m));
  assert.equal(t, 'Zigbee and Thread channels 26, 25, 15 and 20 share no spectrum with this plan\'s 2.4 GHz Wi-Fi on channels 1, 6 and 11, listed with the most room first: channel 26 has 7 MHz to the nearest Wi-Fi channel edge. This is shared spectrum only, on US channels: it does not account for power, distance or how busy either network is.');
  const z = (wifiChannels, clear) => zigbeeText({ zigbee: { wifiChannels, clear, shared: [] } });
  for (const x of [t, z([6], [{ ch: 20, roomMHz: 2 }]), z([1, 6], [{ ch: 25, roomMHz: 3 }, { ch: 26, roomMHz: 3 }, { ch: 20, roomMHz: 1 }]), z([1, 6, 11], [])]) {
    assert.equal(x.split('. ').length, 2, x); assert.match(x, /^[A-Z].*shared spectrum only.*power, distance or how busy either network is\.$/); assert.doesNotMatch(x, /dBm|undefined|NaN/);
  }
  assert.match(z([1, 6], [{ ch: 25, roomMHz: 3 }, { ch: 26, roomMHz: 3 }, { ch: 20, roomMHz: 1 }]), /channels 25 and 26 each have 3 MHz/); assert.match(z([6], [{ ch: 20, roomMHz: 2 }]), /channel 20 is the only one .* on channel 6, with 2 MHz/);
  assert.equal(zigbeeText({ zigbee: null }), '');
});
