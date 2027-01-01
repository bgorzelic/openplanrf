import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SCENARIOS, STORE_KEY, OPEN_KEY, emptyStore, readStore, writeStore, getOpenId, setOpenId,
  scenarioPlan, buildModel, createProject, createImportedProject, demoProject, resolveModel, upsertProject, removeProject,
  renameProject, duplicateProject, projectStats, scenarioSummary, saveProjectModel,
} from '../src/projects.js';
import { runRules } from '../src/rules.js';
import { DEFAULTS } from '../../engine/src/placement.mjs';

const mem = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), map: m };
};

test('every scenario builds a model with rooms and a closet per floor; APs are placed except on a blank floor', () => {
  for (const s of SCENARIOS) {
    const plan = scenarioPlan(s.id, s.floors);
    const m = buildModel(plan);
    const aps = m.devices.filter((d) => d.type === 'ap');
    const sws = m.devices.filter((d) => d.type === 'access-switch');
    assert.ok(m.rooms.length > 0, `${s.id}: rooms`);
    assert.ok(sws.length >= plan.floors && Array.from({ length: plan.floors }, (_, i) => i + 1).every((f) => sws.some((w) => w.floor === f)), `${s.id}: at least one closet on every floor`);
    assert.equal(m.subnets.length, 6, `${s.id}: one subnet per VLAN`);
    if (s.id === 'blank') { assert.equal(aps.length, 0, 'blank: starts with no access points'); continue; }
    assert.ok(aps.length > 0, `${s.id}: APs placed`);
    assert.ok(aps.every((a) => a.closet && a.port), `${s.id}: every AP cabled to a closet`);
    assert.ok(aps.every((a) => a.group), `${s.id}: every AP has a reuse group`);
    assert.ok(aps.every((a) => a.ztp?.uplink?.port && a.ztp.location), `${s.id}: AP is ready to adopt`);
  }
});

test('a blank floor starts with no APs; its rules report no failure and no NaN or Infinity details', () => {
  const p = createProject({ name: 'Empty', scenario: 'blank', now: 0 }, null);
  const rules = runRules(p.model);
  assert.equal(p.model.devices.filter((d) => d.type === 'ap').length, 0);
  assert.ok(!rules.some((r) => r.status === 'fail'));
  assert.doesNotMatch(rules.map((r) => r.detail).join(' '), /Infinity|NaN/);
});

test('an imported plan still auto-places APs: the blank base does not switch placement off', () => {
  const design = {
    schema: 'openplan-wlan/designer-rooms', version: 1, units: 'm', floorHeightM: 4, source: { name: 'synthetic' }, notes: [], walls: [],
    rooms: [{ campus: 'N', building: 'A', floor: 1, name: 'Room 1', archetype: 'classroom', box: [0, 0, 0, 8, 4, 8], polygon: [[0, 0], [8, 0], [8, 8], [0, 8]], rectangular: true, areaM2: 64 }],
  };
  const p = createImportedProject({ name: 'Imported', design, now: 0 });
  assert.ok(p.model.devices.filter((d) => d.type === 'ap').length > 0);
});

test('warehouse: the high bay gets area-based APs inside the room, not the no-AP storage rule', () => {
  const p = createProject({ name: 'Depot', scenario: 'warehouse', now: 0 }, null);
  const bay = p.model.devices.filter((d) => d.type === 'ap' && d.room === 'High bay 1');
  assert.equal(bay.length, Math.ceil((36 * 24) / DEFAULTS.areaPerApM2.other));
  assert.ok(p.model.rooms.some((r) => r.name === 'High bay 1' && r.archetype === 'warehouse'));
});

test('scenarioSummary reports what the built model actually contains, footprint included', () => {
  for (const s of SCENARIOS) {
    const sum = scenarioSummary(s.id, s.floors);
    const m = createProject({ name: s.name, scenario: s.id, floors: s.floors, now: 0 }, null).model;
    const f1 = m.rooms.filter((r) => r.floor === 1);
    assert.equal(sum.floors, scenarioPlan(s.id, s.floors).floors, `${s.id}: floors`);
    assert.equal(sum.rooms, m.rooms.length, `${s.id}: rooms`);
    assert.equal(sum.roomsPerFloor, f1.length, `${s.id}: rooms on floor 1`);
    assert.equal(sum.aps, m.devices.filter((d) => d.type === 'ap').length, `${s.id}: APs`);
    assert.equal(sum.closets, m.devices.filter((d) => d.type === 'access-switch').length, `${s.id}: closets`);
    assert.deepEqual(sum.footprint, {
      widthM: Math.max(...f1.map((r) => r.box[0] + r.box[3])) - Math.min(...f1.map((r) => r.box[0])),
      depthM: Math.max(...f1.map((r) => r.box[2] + r.box[5])) - Math.min(...f1.map((r) => r.box[2])),
    }, `${s.id}: footprint`);
  }
  assert.equal(scenarioSummary('blank', 1).aps, 0);
});

test('saving a design edit updates that project in place, clones its input and leaves the other projects alone', () => {
  const st = mem();
  const a = createProject({ name: 'A', scenario: 'office', floors: 1, now: 1000, id: 'p-a' }, null);
  const b = createProject({ name: 'B', scenario: 'blank', floors: 1, now: 1000, id: 'p-b' }, null);
  writeStore(st, { ...emptyStore(), projects: [a, b] });
  const moved = structuredClone(a.model), ap = moved.devices.find((d) => d.type === 'ap');
  ap.pos[0] += 1.5;
  const saved = saveProjectModel(st, 'p-a', moved, 5000);
  const back = readStore(st);
  assert.equal(saved.updatedAt, new Date(5000).toISOString());
  assert.equal(back.projects.length, 2);
  assert.equal(back.projects.find((p) => p.id === 'p-a').name, 'A');
  assert.equal(back.projects.find((p) => p.id === 'p-a').updatedAt, new Date(5000).toISOString());
  assert.deepEqual(back.projects.find((p) => p.id === 'p-a').model.devices.find((d) => d.id === ap.id).pos, ap.pos);
  assert.deepEqual(back.projects.find((p) => p.id === 'p-b'), b, 'the other project is untouched');
  moved.devices[0].pos[0] = 999;
  assert.notEqual(readStore(st).projects.find((p) => p.id === 'p-a').model.devices[0].pos[0], 999, 'the stored model is a copy');
});

test('saving reports an unknown project, unavailable storage and a full store, in words the user can act on', () => {
  const st = mem(), p = createProject({ name: 'Keep', scenario: 'office', floors: 1, now: 1000, id: 'p-keep' }, null);
  writeStore(st, { ...emptyStore(), projects: [p] });
  assert.throws(() => saveProjectModel(st, 'p-gone', p.model), /No project "p-gone" in browser storage/);
  const denied = { getItem: () => { throw new Error('denied'); }, setItem() {} };
  assert.throws(() => saveProjectModel(denied, 'p-keep', p.model), /not available here, so this change is not saved/);
  const full = { getItem: st.getItem, setItem: () => { throw new Error('QuotaExceededError'); } };
  const before = st.map.get(STORE_KEY);
  assert.throws(() => saveProjectModel(full, 'p-keep', p.model), /full or blocked, so this change is not saved/);
  assert.equal(st.map.get(STORE_KEY), before, 'a failed write leaves the stored copy as it was');
});

test('a new scenario model passes the design rules with no failures', () => {
  for (const s of SCENARIOS) {
    const m = buildModel(scenarioPlan(s.id, s.floors));
    const failed = runRules(m).filter((r) => r.status === 'fail');
    assert.deepEqual(failed.map((r) => `${s.id}: ${r.id} ${r.detail}`), []);
  }
});

test('outdoor examples place weather-exposed reference APs in named outdoor zones and keep them cabled', () => {
  for (const s of SCENARIOS.filter((x) => ['school-grounds', 'distribution-yard', 'clinic-campus'].includes(x.id))) {
    const m = buildModel(scenarioPlan(s.id, s.floors));
    const outdoorRooms = new Set(m.rooms.filter((r) => ['outdoor', 'courtyard', 'quad', 'field', 'parking', 'plaza', 'playground', 'sports', 'stadium'].includes(r.archetype)).map((r) => r.name));
    const aps = m.devices.filter((d) => d.type === 'ap' && d.outdoor);
    assert.ok(outdoorRooms.size > 0, `${s.id}: outdoor areas are named`);
    assert.ok(aps.length > 0, `${s.id}: outdoor APs are placed`);
    assert.ok(aps.every((d) => outdoorRooms.has(d.room)), `${s.id}: each outdoor AP belongs to an outdoor area`);
    assert.ok(aps.every((d) => d.model === 'REF-AP-OUTDOOR' && d.ztp?.radio_profile === 'outdoor'), `${s.id}: outdoor hardware assumptions stay explicit`);
    assert.ok(aps.every((d) => d.mount && d.pos[1] >= 1), `${s.id}: mount type and height are represented`);
    for (const ap of aps.filter((d) => ['field', 'sports', 'stadium'].includes(d.archetype))) {
      assert.equal(ap.antenna?.type, 'directional', `${s.id}: directional outdoor placements preserve their antenna`);
      assert.equal(ap.ztp?.antenna?.azimuthDeg, ap.antenna.azimuthDeg, `${s.id}: the orientation survives into the device record`);
    }
    assert.ok(aps.every((d) => d.closet && d.port && !d.unassigned), `${s.id}: every outdoor AP has a planned wired uplink`);
  }
});

test('stored projects round-trip through a storage adapter', () => {
  const st = mem();
  assert.deepEqual(readStore(st), emptyStore());
  const p = createProject({ name: 'North campus', scenario: 'office', floors: 2 }, null);
  upsertProject(readStore(st), p); // detached store: nothing written yet
  const store = readStore(st); upsertProject(store, p); writeStore(st, store);
  const back = readStore(st);
  assert.equal(back.projects.length, 1);
  assert.equal(back.projects[0].name, 'North campus');
  assert.equal(back.projects[0].model.rooms.length, p.model.rooms.length);
  setOpenId(st, p.id);
  assert.equal(getOpenId(st), p.id);
  setOpenId(st, null);
  assert.equal(getOpenId(st), null);
  assert.ok(st.map.has(STORE_KEY));
});

test('a malformed store falls back to empty instead of throwing', () => {
  const st = mem();
  st.setItem(STORE_KEY, '{not json');
  assert.deepEqual(readStore(st), emptyStore());
  st.setItem(STORE_KEY, JSON.stringify({ schema: 'something-else', projects: [1] }));
  assert.deepEqual(readStore(st), emptyStore());
});

test('rename, duplicate and delete keep the list consistent', () => {
  let store = emptyStore();
  const p = createProject({ name: 'Depot', scenario: 'warehouse', floors: 1, now: 1000, id: 'p-depot' }, null);
  store = upsertProject(store, p);
  const renamed = renameProject(p, 'Depot 2', 2000);
  store = upsertProject(store, renamed);
  assert.equal(store.projects.length, 1);
  assert.equal(store.projects[0].name, 'Depot 2');
  assert.equal(store.projects[0].updatedAt, new Date(2000).toISOString());

  const copy = duplicateProject(renamed, 3000, 'p-copy');
  store = upsertProject(store, copy);
  assert.equal(store.projects.length, 2);
  assert.equal(copy.name, 'Depot 2 copy');
  assert.notEqual(copy.model, renamed.model, 'duplicate owns its own model');

  store = removeProject(store, 'p-depot');
  assert.deepEqual(store.projects.map((x) => x.id), ['p-copy']);
});

test('the demo project resolves from the bundled model and reports its size', () => {
  const base = buildModel(scenarioPlan('office', 1));
  const demo = demoProject(base, 5000);
  assert.equal(resolveModel(demo, base), base);
  const stats = projectStats(demo, base);
  assert.equal(stats.floors, 1);
  assert.equal(stats.rooms, base.rooms.length);
  assert.equal(stats.aps, base.devices.filter((d) => d.type === 'ap').length);
});

test('project ids are readable and unique per name and time', () => {
  const a = createProject({ name: 'Main office', scenario: 'office', floors: 1, now: 1 }, null);
  const b = createProject({ name: 'Main office', scenario: 'office', floors: 1, now: 2 }, null);
  assert.match(a.id, /^p-main-office-/);
  assert.notEqual(a.id, b.id);
});

// A first visit used to open the bundled demo straight away. It now lands on the hero (tests/landing.test.mjs: the featured project is the demo on a first visit).

test('each tab keeps its own open project, and a new tab starts with the last one opened', async () => {
  const { bootProject } = await import('../src/projects.js'), mk = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, key: () => null, length: 0 }; };
  const st = mk(), one = mk(), two = mk(), s = emptyStore(); s.projects = ['p-a', 'p-b'].map((id) => createProject({ id, name: id, scenario: 'office', floors: 1 })); writeStore(st, s);
  const opens = (tab) => bootProject(st, null, tab).__PROJECT__?.id ?? null;
  setOpenId(st, 'p-a', one); assert.equal(opens(two), 'p-a'); setOpenId(st, 'p-b', two);
  assert.equal(opens(one), 'p-a', 'a reload stays on its own project'); assert.equal(opens(two), 'p-b'); assert.equal(opens(mk()), 'p-b');
  setOpenId(st, null, two); assert.equal(opens(two), null); assert.equal(opens(one), 'p-a');
  const denied = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); }, removeItem: () => { throw new Error('denied'); } };
  setOpenId(st, 'p-a', denied); assert.equal(opens(denied), 'p-a');
});

test('the message for a workspace that could not start names the cause', async () => {
  const { openFailure } = await import('../src/projects.js');
  assert.match(openFailure(new Error('THREE.WebGLRenderer: Error creating WebGL context.'), { name: 'A' }), /no 3D graphics \(WebGL/); assert.match(openFailure(new TypeError('x'), { name: 'Alpha' }), /“Alpha” could not be opened/); assert.match(openFailure(null), /could not start/);
});
