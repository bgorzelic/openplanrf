import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addWired, removeWired, addStandby, chooseSwitch, nextId, wiredOnFloor, WIRED_TYPES } from '../src/wired.js';
import { runRules, poeDraw, apsOn, failoverLoad, LIMITS } from '../src/rules.js';
import { buildBom } from '../src/bom.js';
import { movedModel, placeAp } from '../src/apdrag.js';

// Synthetic: one building, two floors-worth of room on floor 1, two access switches (SW-01 near, SW-02 far), one AP.
const room = (name, x) => ({ campus: 'N', building: 'A', floor: 1, name, archetype: 'classroom', box: [x, 0, 0, 10, 4, 8] });
const sw = (n, x, budget, ports = 24) => ({ id: `N-A1-SW-0${n}`, type: 'access-switch', model: 'REF-ACCESS-24', campus: 'N', building: 'A', floor: 1, pos: [x, 2.2, 4], watts_budget: budget, ports, extra_poe_ports: 0, uplinks: 2, serial: `S${n}`, ztp: {} });
const base = () => ({
  rooms: [room('R1', 0), room('R2', 10)],
  devices: [sw(1, 1, 100), sw(2, 19, 100), { id: 'N-A1-AP-01', type: 'ap', model: 'REF-AP', campus: 'N', building: 'A', floor: 1, room: 'R1', pos: [4, 3.7, 4], watts: 30, closet: 'N-A1-SW-01', port: 1, serial: 'A1', ztp: { location: {}, uplink: { port: 1 } }, group: 'A' }],
  links: [{ a: 'N-A1-AP-01', b: 'N-A1-SW-01', kind: 'cable' }],
  vlans: [], ssids: [], campuses: {},
});
const cam = (m, x, z, watts) => addWired(m, { type: 'camera', campus: 'N', building: 'A', floor: 1, x, z, watts }).model;

test('a camera is a device with one cable link, on the nearest switch with free ports, named by the convention', () => {
  const { model: m, device: d } = addWired(base(), { type: 'camera', campus: 'N', building: 'A', floor: 1, x: 2, z: 2 });
  assert.equal(d.id, 'N-A1-CAM-01'); assert.equal(d.closet, 'N-A1-SW-01'); assert.equal(d.port, 2); assert.equal(d.room, 'R1'); assert.equal(d.watts, 15.4);
  assert.deepEqual(m.links.at(-1), { a: 'N-A1-CAM-01', b: 'N-A1-SW-01', kind: 'cable' });
  assert.equal(nextId(m, d), 'N-A1-CAM-02');
  assert.equal(addWired(m, { type: 'camera', campus: 'N', building: 'A', floor: 1, x: 18, z: 2 }).device.closet, 'N-A1-SW-02', 'a camera at the far end uses the far switch');
  assert.ok(!runRules(m).find((r) => r.id === 'names').offenders.length, 'CAM, NVR and SEN names pass the naming rule');
  assert.ok(!runRules(m).find((r) => r.id === 'ztp').offenders.includes('N-A1-CAM-01'), 'no ZTP block is required of a camera');
});

test('adding cameras counts in the PoE rule and the BOM with the same number, and can push a switch over 90 percent', () => {
  let m = base();
  for (let i = 0; i < 4; i++) m = cam(m, 1 + i, 2, 12.95); // 30 + 4 x 12.95 = 81.8 W of 100 W: under
  const s1 = m.devices.find((d) => d.id === 'N-A1-SW-01');
  assert.ok(Math.abs(poeDraw(m, s1) - (30 + 4 * 12.95)) < 1e-9);
  assert.equal(runRules(m).find((r) => r.id === 'poe').status, 'pass');
  m = cam(m, 6, 2, 12.95); // 94.75 W: over 90 W
  const poe = runRules(m).find((r) => r.id === 'poe');
  assert.equal(poe.status, 'fail'); assert.deepEqual(poe.offenders, ['N-A1-SW-01']);
  const bom = buildBom(m), summed = m.devices.filter((d) => d.type === 'access-switch').reduce((t, s) => t + poeDraw(m, s), 0);
  assert.ok(Math.abs(bom.totals.poeDrawW - summed) < 1e-9);
});

test('cameras count as ports: enough of them break the six-spare-ports rule', () => {
  let m = base(); m.devices[0].ports = 12; m.devices[1].ports = 0; // the far switch is full, so every camera lands on SW-01
  for (let i = 0; i < 6; i++) m = cam(m, 1 + i, 2, 5);
  assert.equal(apsOn(m, 'N-A1-SW-01'), 7); // 12 ports, fewer than 6 spare once 7 are used
  assert.equal(runRules(m).find((r) => r.id === 'ports').status, 'fail');
});

test('the BOM lists wired devices with the draw this design budgets, and derives cable runs from all powered devices', () => {
  const m = cam(cam(base(), 2, 2, 12.95), 3, 3, 12.95), bom = buildBom(m);
  const rows = bom.sections.find((s) => s.id === 'other').rows.filter((r) => /^Camera:/.test(r.title));
  assert.equal(rows.length, 1); assert.equal(rows[0].qty, 2); assert.match(rows[0].title, /^Camera: REF-CAM/); assert.match(rows[0].description, /12\.95 W PoE draw each/); assert.equal(rows[0].assumed, true);
  assert.equal(bom.sections.find((s) => s.id === 'cabling').rows.find((r) => r.key === 'cable:runs').qty, 3);
});

test('a wired device is rejected outside every room or when no switch has a free port, and can be removed again', () => {
  assert.throws(() => addWired(base(), { type: 'camera', campus: 'N', building: 'A', floor: 1, x: 50, z: 2 }), /outside every room/);
  const full = base(); full.devices[0].ports = 1; full.devices[1].ports = 0;
  assert.throws(() => addWired(full, { type: 'camera', campus: 'N', building: 'A', floor: 1, x: 2, z: 2 }), /free port/);
  assert.throws(() => addWired(base(), { type: 'toaster', campus: 'N', building: 'A', floor: 1, x: 2, z: 2 }), /unknown wired device type/);
  const m = cam(base(), 2, 2), back = removeWired(m, 'N-A1-CAM-01');
  assert.equal(back.devices.length, 3); assert.equal(back.links.length, 1);
  assert.throws(() => removeWired(m, 'N-A1-AP-01'), /not a wired device/);
});

test('a wired device is moved by the same drag helpers as an AP; the closet and port stay', () => {
  const m = cam(base(), 2, 2), { model: moved, place } = movedModel(m, 'N-A1-CAM-01', 15, 3);
  const d = moved.devices.find((x) => x.id === 'N-A1-CAM-01');
  assert.deepEqual([d.pos[0], d.pos[2], d.room, d.closet, d.port], [15, 3, 'R2', 'N-A1-SW-01', 2]); assert.equal(place.changedRoom, true);
  assert.equal(placeAp(m, 'N-A1-CAM-01', -5, 3).clamped, true);
  assert.throws(() => movedModel(m, 'N-A1-SW-01', 1, 1), /not an access point or wired device/);
});

test('wiredOnFloor lists only wired devices on that floor, and the type set is camera, nvr, sensor', () => {
  const m = cam(base(), 2, 2); assert.equal(wiredOnFloor(m, { campus: 'N', building: 'A', floor: 1 }).length, 1); assert.equal(wiredOnFloor(m, { campus: 'N', building: 'A', floor: 2 }).length, 0);
  assert.deepEqual([...WIRED_TYPES].sort(), ['camera', 'nvr', 'sensor']);
});

test('dual uplink: the standby link occupies a port but draws no PoE; the failover rule checks the loss of each switch', () => {
  let m = cam(base(), 2, 2, 12.95);
  m = addStandby(m, 'N-A1-AP-01', 'N-A1-SW-02'); m = addStandby(m, 'N-A1-CAM-01', 'N-A1-SW-02');
  const s2 = m.devices.find((d) => d.id === 'N-A1-SW-02');
  assert.equal(poeDraw(m, s2), 0, 'normal operation: the standby switch carries nothing');
  assert.equal(apsOn(m, 'N-A1-SW-02'), 2, 'but two ports are used');
  assert.ok(Math.abs(failoverLoad(m, 'N-A1-SW-01').get('N-A1-SW-02') - (30 + 12.95)) < 1e-9);
  assert.equal(runRules(m).find((r) => r.id === 'failover').status, 'pass');
  m = cam(m, 3, 3, 40); m = addStandby(m, 'N-A1-CAM-02', 'N-A1-SW-02'); // failover load 82.95 W: fine; add a 10 W more below
  m = cam(m, 4, 3, 10); m = addStandby(m, 'N-A1-CAM-03', 'N-A1-SW-02'); // 92.95 W > 90 W limit of SW-02
  const f = runRules(m).find((r) => r.id === 'failover');
  assert.equal(f.status, 'warn'); assert.deepEqual(f.offenders, ['N-A1-SW-01 down: N-A1-SW-02']);
  assert.equal(buildBom(m).sections.find((s) => s.id === 'cabling').rows.find((r) => r.key === 'cable:runs').description.includes('standby'), true);
});

test('a standby uplink must go to a different switch, once, with a free port; no standby links means no failover rule', () => {
  const m = cam(base(), 2, 2);
  assert.throws(() => addStandby(m, 'N-A1-CAM-01', 'N-A1-SW-01'), /different switch/);
  const s = addStandby(m, 'N-A1-CAM-01', 'N-A1-SW-02');
  assert.throws(() => addStandby(s, 'N-A1-CAM-01', 'N-A1-SW-02'), /already has a standby/);
  assert.equal(runRules(m).some((r) => r.id === 'failover'), false);
  const full = base(); full.devices[1].ports = 0; assert.throws(() => addStandby(cam(full, 2, 2), 'N-A1-CAM-01', 'N-A1-SW-02'), /no free port/);
});

test('chooseSwitch prefers a switch that keeps the spare-port rule, and LIMITS.spareMin is what it uses', () => {
  const m = base(); m.devices[0].ports = LIMITS.spareMin + 1 + 1; // SW-01 has spareMin + 1 free after the AP... exactly one more camera fits
  const near = { campus: 'N', building: 'A', floor: 1, pos: [2, 3, 2] };
  assert.equal(chooseSwitch(m, near).id, 'N-A1-SW-01');
  const m2 = cam(m, 2, 2); // now SW-01 has spareMin free: the next camera goes to SW-02
  assert.equal(chooseSwitch(m2, near).id, 'N-A1-SW-02');
});

test('the PoE rule prints watts to 0.1 W, not floating-point noise, with fractional device draw', () => {
  let m = base(); for (let i = 0; i < 7; i++) m = cam(m, 1 + i, 2, 13.7);
  const poe = runRules(m).find((r) => r.id === 'poe');
  assert.doesNotMatch(poe.detail, /\d\.\d{2,}/, poe.detail);
});

test('auto-place leaves the ports and power cameras already use alone', async () => {
  const { createProject } = await import('../src/projects.js'), { propose, applyProposal } = await import('../src/autoplace.js'), { runRules } = await import('../src/rules.js');
  const site = (scenario, cameras, bare) => {
    let m = createProject({ name: 's', scenario, floors: 1, now: 1, id: 's' }).model; const r = m.rooms.find((x) => x.floor === 1);
    if (bare) { const aps = new Set(m.devices.filter((d) => d.type === 'ap').map((d) => d.id)); m = { ...m, devices: m.devices.filter((d) => !aps.has(d.id)), links: m.links.filter((l) => !aps.has(l.a)) }; }
    for (let i = 0; i < cameras; i++) m = addWired(m, { type: 'camera', campus: r.campus, building: r.building, floor: 1, x: r.box[0] + 1 + i * 0.2, z: r.box[2] + 1 }).model; return m;
  };
  for (const [m, o] of [[site('school', 4), { clientsPerAp: 10 }], [site('office', 8, true), {}]]) {
    const p = propose(m, o), n = applyProposal(m, p), ports = n.devices.filter((d) => d.closet && d.port != null).map((d) => `${d.closet}/${d.port}`);
    assert.ok(p.summary.total); assert.equal(new Set(ports).size, ports.length); for (const c of p.summary.closets) assert.ok(c.aps <= c.max);
    const s = Object.fromEntries(runRules(n).map((r) => [r.id, r.status])); assert.deepEqual([s.portclash, s.ports, s.poe], ['pass', 'pass', 'pass']);
  }
  const full = site('office', 16, true), p = propose(full); assert.ok(p.summary.closets.every((c) => c.aps <= c.max)); // 16 of 18 usable ports are cameras
  assert.ok(p.summary.unassigned > 0, 'an access point with no port left is reported, not squeezed in');
});

test('two devices on one port fail a check, and the fix moves the second', async () => {
  const { createProject } = await import('../src/projects.js'), { runRules } = await import('../src/rules.js'), { fixRule } = await import('../src/fixes.js');
  const m = createProject({ name: 's', scenario: 'office', floors: 1, now: 1, id: 's' }).model, [a, b] = m.devices.filter((d) => d.type === 'ap'); b.port = a.port;
  const r = runRules(m).find((x) => x.id === 'portclash'); assert.equal(r.status, 'fail'); assert.deepEqual(r.offenders, [b.id]); assert.ok(r.detail.includes(`${a.id} and ${b.id}`));
  const { option } = fixRule(m, 'portclash'); assert.ok(option.reaches); assert.equal(runRules(option.model).find((x) => x.id === 'portclash').status, 'pass');
});
