import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { STORE_KEY, createProject, demoProject, emptyStore, readStore, writeStore, upsertProject, saveProjectModel, saveProjectForOpen, inspectStore, preserveDamaged, damagedCopies } from '../src/projects.js';
import { buildBackup, parseBackup, restoreBackup, duplicateStored, removeSidecars, SIDECARS } from '../src/backup.js';
import { readCalibration } from '../src/calibration-ui.js';

// localStorage as the browser has it, with an optional character quota.
const mem = (quota = Infinity) => {
  const m = new Map(), size = () => [...m].reduce((n, [k, v]) => n + k.length + v.length, 0);
  return { map: m, full: (spare) => { quota = size() + spare; }, get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => m.get(k) ?? null, removeItem: (k) => { m.delete(k); },
    setItem: (k, v) => { const old = m.get(k); m.set(k, String(v)); if (size() > quota) { if (old === undefined) m.delete(k); else m.set(k, old); throw new Error('QuotaExceededError'); } } };
};
const office = (id, name = id) => createProject({ id, name, scenario: 'office', floors: 1, now: 1000 });
const stored = (...ps) => { const st = mem(), s = emptyStore(); s.projects = ps; writeStore(st, s); return st; };
const snapshot = (st) => JSON.stringify([...st.map].sort());
const side = (kind, id) => SIDECARS[kind] + id;

test('a store that is not JSON, has another schema, or is from a newer version is reported as damaged, not empty', () => {
  for (const raw of ['{not json', JSON.stringify({ schema: 'other', projects: [] }), JSON.stringify({ ...emptyStore(), version: 99 }), JSON.stringify({ ...emptyStore(), projects: {} })]) {
    const st = mem(); st.setItem(STORE_KEY, raw);
    const s = inspectStore(st); assert.equal(s.state, 'damaged', raw); assert.equal(s.raw, raw); assert.ok(s.reason);
  }
  assert.equal(inspectStore(mem()).state, 'empty'); assert.equal(inspectStore(stored(office('p-a'))).state, 'ok');
});

test('one unreadable project does not take the readable ones with it', () => {
  const st = mem(); st.setItem(STORE_KEY, JSON.stringify({ ...emptyStore(), projects: [office('p-good'), null, { id: 'p-nomodel', name: 'x' }, { id: 'p-bad', name: 'y', model: { rooms: 'no' } }] }));
  const s = inspectStore(st); assert.equal(s.state, 'damaged'); assert.deepEqual(s.store.projects.map((p) => p.id), ['p-good']); assert.match(s.reason, /3 projects/);
});

test('the bundled demo has no model of its own and is not damage', () => {
  assert.equal(inspectStore(stored(demoProject(null, 1))).state, 'ok');
});

test('writing over a damaged store keeps its exact bytes first, once', () => {
  const st = mem(), raw = '{"schema":"openplan-wlan/projects","projects":[ trunc'; st.setItem(STORE_KEY, raw);
  assert.equal(preserveDamaged(st, 5000).key, preserveDamaged(st, 6000).key, 'a reload does not make a second copy');
  writeStore(st, upsertProject(emptyStore(), office('p-new')));
  assert.deepEqual(damagedCopies(st).map((c) => c.raw), [raw]); assert.equal(readStore(st).projects[0].id, 'p-new');
});

test('with no room for the copy, the write is refused and the damaged original stays', () => {
  const raw = `{broken${'x'.repeat(4000)}`, st = mem(6000); st.setItem(STORE_KEY, raw);
  assert.equal(preserveDamaged(st, 1).key, null);
  assert.throws(() => writeStore(st, emptyStore()), /damaged/); assert.equal(st.getItem(STORE_KEY), raw);
  assert.throws(() => saveProjectForOpen(st, emptyStore(), office('p-x')), /could not be saved/); assert.equal(st.getItem(STORE_KEY), raw);
});

test('a backup restores projects, BOM edits, calibration and outdoor survey into an empty browser', () => {
  const a = office('p-a', 'Alpha'), st = stored(a, office('p-b', 'Beta'));
  st.setItem(side('bomEdits', 'p-a'), '[{"key":"ap:REF-AP","qty":9}]'); st.setItem(side('calibration', 'p-a'), JSON.stringify(CAL)); st.setItem(side('outdoorSurvey', 'p-b'), JSON.stringify(SURVEY));
  const to = mem(), r = restoreBackup(to, parseBackup(JSON.stringify(buildBackup(st, { now: 1 }))), 2);
  assert.deepEqual(r, { added: 2, copied: 0, skipped: 0 });
  assert.deepEqual(readStore(to).projects, readStore(st).projects);
  for (const k of [side('bomEdits', 'p-a'), side('calibration', 'p-a'), side('outdoorSurvey', 'p-b')]) assert.equal(to.getItem(k), st.getItem(k), k);
});

test('a backup never carries assistant settings, feedback or the open project', () => {
  const st = stored(office('p-a')); for (const k of ['openplan.assistant.v1', 'openplan.agent.feedback.v1', 'openplan.open']) st.setItem(k, 'SECRET-ish');
  assert.doesNotMatch(JSON.stringify(buildBackup(st, { now: 1 })), /SECRET-ish/);
});

test('one project can be saved on its own', () => {
  const b = buildBackup(stored(office('p-a'), office('p-b')), { now: 1, ids: ['p-b'] }); assert.deepEqual(b.projects.map((p) => p.id), ['p-b']);
});

test('restoring never overwrites: the same project is skipped, a changed one comes in as a copy with its own edits', () => {
  const st = stored(office('p-a', 'Alpha')); st.setItem(side('bomEdits', 'p-a'), '[]');
  const backup = parseBackup(JSON.stringify(buildBackup(st, { now: 1 })));
  assert.deepEqual(restoreBackup(st, backup, 2), { added: 0, copied: 0, skipped: 1 });
  const m = structuredClone(readStore(st).projects[0].model); m.devices.pop(); saveProjectModel(st, 'p-a', m, 3); st.setItem(side('bomEdits', 'p-a'), '[{"key":"k","qty":1}]');
  assert.deepEqual(restoreBackup(st, backup, 4), { added: 0, copied: 1, skipped: 0 });
  const ps = readStore(st).projects, copy = ps.find((p) => p.id !== 'p-a'), kept = ps.find((p) => p.id === 'p-a');
  assert.equal(kept.model.devices.length, m.devices.length); assert.equal(copy.name, 'Alpha (restored)'); assert.equal(copy.model.devices.length, m.devices.length + 1);
  assert.equal(st.getItem(side('bomEdits', 'p-a')), '[{"key":"k","qty":1}]'); assert.equal(st.getItem(side('bomEdits', copy.id)), '[]');
});

test('a restored project does not pick up edits left behind by a deleted one with the same id', () => {
  const backup = parseBackup(JSON.stringify(buildBackup(stored(office('p-a')), { now: 1 }))), st = mem(); st.setItem(side('bomEdits', 'p-a'), '[{"key":"old","qty":5}]');
  restoreBackup(st, backup, 2); assert.equal(st.getItem(side('bomEdits', 'p-a')), null);
});

test('a restore that runs out of room changes nothing', () => {
  const src = stored(office('p-a'), office('p-b')); src.setItem(side('bomEdits', 'p-a'), '[1]');
  const backup = parseBackup(JSON.stringify(buildBackup(src, { now: 1 }))), st = stored(office('p-mine')); st.setItem(side('bomEdits', 'p-a'), '[2]');
  st.full(500); const before = snapshot(st); assert.throws(() => restoreBackup(st, backup, 2), /Nothing was changed/); assert.equal(snapshot(st), before);
});

test('files that are not a usable backup are refused with a reason', () => {
  const good = buildBackup(stored(office('p-a')), { now: 1 }), bad = (o) => JSON.stringify({ ...good, ...o });
  for (const [text, why] of [['{', /not valid JSON/], ['[]', /not an OpenplanRF backup/], ['null', /not an OpenplanRF backup/], [bad({ version: 2 }), /newer version/], [bad({ projects: [] }), /no projects/], [bad({ projects: [{ id: 'x' }] }), /cannot open/],
    [bad({ projects: [{ ...good.projects[0], model: { ...good.projects[0].model, devices: [{ type: 'access-switch' }], links: [null] } }] }), /cannot open/], [bad({ projects: [good.projects[0], good.projects[0]] }), /twice/]]) assert.throws(() => parseBackup(text), why, text.slice(0, 80));
});

test('a restore ignores data it does not know, and cannot write outside the project keys', () => {
  const b = buildBackup(stored(office('p-a')), { now: 1 }); b.sidecars = { 'p-a': { bomEdits: '[]', assistant: '"x"' }, 'p-ghost': { bomEdits: '[]' } };
  const st = mem(); restoreBackup(st, parseBackup(JSON.stringify(b)), 2); assert.deepEqual([...st.map.keys()].sort(), [side('bomEdits', 'p-a'), STORE_KEY].sort());
});

test('sidecar keys match the modules that own them', async () => {
  const src = (f) => readFile(new URL(`../src/${f}`, import.meta.url), 'utf8');
  assert.ok((await src('bom-ui.js')).includes(`'${SIDECARS.bomEdits}'`)); assert.ok((await src('calibration-ui.js')).includes(`'${SIDECARS.calibration}'`)); assert.ok((await src('app.js')).includes(`\`${SIDECARS.outdoorSurvey}\${`));
});

const CAL = { pathN: { 2.4: 3, 5: 3.4, 6: 3 }, levelOff: { 2.4: 0, 5: -2, 6: 0 }, wallScale: 1.2, calInfo: { n: 160, bands: ['5'], floors: [1], calibrated: true, held: 4.1, base: 7.9, reasons: [] } };
const READING = { row: 2, x: 1, y: 2, floor: 1, band: '5', rssi: -60, ap: 'AP-1', zone: 'Yard', heightM: 1.5, latitude: null, longitude: null };
const SURVEY = { parsed: { readings: [READING], rejected: [{ row: 3, why: 'x' }], provenance: { columns: ['ap'], clients: [] } }, fileName: 's.csv', georef: { lat: '1', lon: '2' }, thresholdDbm: -67, elevation: null, sources: [{ id: 'a', name: 'b', attribution: 'c' }] };
const BAD = {
  calibration: [{ calInfo: { calibrated: true } }, { ...CAL, calInfo: { ...CAL.calInfo, bands: null } }, { ...CAL, calInfo: { ...CAL.calInfo, held: null } }, { ...CAL, calInfo: { ...CAL.calInfo, reasons: 'x' } }, { ...CAL, pathN: { 5: 'steep' } }, { ...CAL, pathN: { 5: 3 } }, { ...CAL, wallScale: -1 }, [], null, 5],
  bomEdits: [{}, [null], [{ qty: 1 }], [{ key: 'k', qty: '5' }], [{ key: 'k', qty: -1 }], [{ key: 'k', note: {} }], null],
  outdoorSurvey: [[], null, { ...SURVEY, parsed: { readings: {} } }, { ...SURVEY, parsed: { ...SURVEY.parsed, readings: [{ ...READING, x: '1' }] } }, { ...SURVEY, parsed: { ...SURVEY.parsed, readings: [{ ...READING, band: '7' }] } }, { ...SURVEY, parsed: { ...SURVEY.parsed, readings: [null] } }, { ...SURVEY, parsed: { ...SURVEY.parsed, provenance: { clients: 'x' } } }, { ...SURVEY, parsed: { ...SURVEY.parsed, rejected: [null] } }, { ...SURVEY, sources: 'x' }, { ...SURVEY, elevation: 4 }, { ...SURVEY, thresholdDbm: 'x' }],
};
test('a project whose saved edits cannot be read is restored without them, and the file says which', () => {
  for (const [kind, values] of Object.entries(BAD)) for (const v of values) {
    const b = buildBackup(stored(office('p-a', 'Alpha')), { now: 1 }); b.sidecars['p-a'][kind] = JSON.stringify(v);
    const to = mem(), file = parseBackup(JSON.stringify(b)); assert.equal(file.dropped.length, 1, `${kind} ${JSON.stringify(v)}`); assert.equal(file.dropped[0].name, 'Alpha'); assert.equal(file.dropped[0].lost.length, 1);
    assert.equal(restoreBackup(to, file, 2).added, 1); assert.equal(to.getItem(side(kind, 'p-a')), null);
  }
});
test('every shape the app itself saves is accepted, a removed calibration included', () => {
  const ok = { calibration: [CAL, {}, { ...CAL, calInfo: { ...CAL.calInfo, calibrated: false, withdrawn: true, held: null, base: null, reasons: ['few'] } }], bomEdits: [[], [{ key: 'k', qty: 3, note: 'n', hidden: true }], [{ key: 'k', qty: null }]], outdoorSurvey: [SURVEY, { fileName: '', georef: null, thresholdDbm: -67, elevation: { elevationM: 3 }, sources: [] }, { ...SURVEY, parsed: null }] };
  for (const [kind, values] of Object.entries(ok)) for (const v of values) { const b = buildBackup(stored(office('p-a')), { now: 1 }); b.sidecars['p-a'][kind] = JSON.stringify(v); assert.deepEqual(parseBackup(JSON.stringify(b)).dropped, [], `${kind} ${JSON.stringify(v)}`); }
});
test('malformed calibration already in the browser is ignored by the workspace and does not spoil the backup, which carries it as damaged', () => {
  const st = stored(office('p-a')), raw = '{"calInfo":{"calibrated":true}}'; st.setItem(side('calibration', 'p-a'), raw);
  assert.equal(readCalibration(st, 'p-a'), null); assert.equal(st.getItem(side('calibration', 'p-a')), raw);
  const b = JSON.parse(JSON.stringify(buildBackup(st, { now: 1 }))); assert.deepEqual(b.damaged, { 'p-a': { calibration: raw } }); assert.deepEqual(b.sidecars['p-a'], {});
  assert.deepEqual(restoreBackup(mem(), parseBackup(JSON.stringify(b)), 2), { added: 1, copied: 0, skipped: 0 });
  for (const v of BAD.calibration.slice(0, 7)) { st.setItem(side('calibration', 'p-a'), JSON.stringify(v)); assert.equal(readCalibration(st, 'p-a'), null); }
});

test('a project id that is a property name every object has keeps its edits, and leaves Object.prototype alone', () => {
  for (const id of ['__proto__', 'constructor', 'toString']) {
    const bom = '[{"key":"ap:REF-AP","qty":3}]', st = stored(office(id)); st.setItem(side('bomEdits', id), bom); st.setItem(side('calibration', id), '{"calInfo":{"calibrated":true}}');
    try {
      const b = JSON.parse(JSON.stringify(buildBackup(st)));
      assert.equal(Object.hasOwn(Object.prototype, 'calibration'), false, `${id}: Object.prototype was changed`);
      assert.ok(Object.hasOwn(b.sidecars, id) && Object.hasOwn(b.damaged, id), id); assert.deepEqual(b.damaged[id], { calibration: '{"calInfo":{"calibrated":true}}' });
      const to = mem(); assert.equal(restoreBackup(to, parseBackup(JSON.stringify(b))).added, 1); assert.equal(readStore(to).projects[0].id, id); assert.equal(to.getItem(side('bomEdits', id)), bom);
    } finally { delete Object.prototype.calibration; }
  }
});

test('a backup whose reset baseline or scenario would break the app later is refused before anything is written', () => {
  const to = stored(office('p-mine')), before = snapshot(to), file = (over) => JSON.stringify({ ...buildBackup(stored(office('p-a'))), projects: [{ ...office('p-a'), ...over }] });
  const noFloor = office('p-a').baseline; delete noFloor.rooms;
  for (const over of [{ baseline: {} }, { baseline: 'x' }, { baseline: [] }, { baseline: 0 }, { baseline: noFloor }, { baseline: { ...office('p-a').baseline, devices: [null] } }, { scenario: undefined }, { scenario: null }, { scenario: 7 }])
    assert.throws(() => restoreBackup(to, parseBackup(file(over))), /cannot open project 1/, JSON.stringify(over).slice(0, 60));
  assert.equal(snapshot(to), before);
  for (const over of [{ baseline: undefined }, { baseline: null }, {}]) assert.equal(parseBackup(file(over)).projects.length, 1, 'a project without a baseline is fine');
});
test('the same design with a different reset baseline is not the same project: it comes in as a copy', () => {
  const p = office('p-a'), other = structuredClone(p); other.baseline.devices.find((d) => d.type === 'ap').pos[0] += 1; const to = stored(p);
  assert.deepEqual(restoreBackup(to, parseBackup(JSON.stringify(buildBackup(stored(other)))), 5), { added: 0, copied: 1, skipped: 0 });
  const [copy, mine] = readStore(to).projects; assert.deepEqual(copy.baseline, other.baseline); assert.deepEqual(mine.baseline, p.baseline);
  assert.equal(restoreBackup(to, parseBackup(JSON.stringify(buildBackup(stored(p)))), 6).skipped, 1);
});

test('stored projects with an unusable scenario or reset baseline are quarantined with raw bytes', () => {
  const st = mem();
  const raw = JSON.stringify({ ...emptyStore(), projects: [office('p-good'), { ...office('p-bad-scenario'), scenario: 7 }, { ...office('p-bad-baseline'), baseline: {} }] });
  st.setItem(STORE_KEY, raw);
  const inspected = inspectStore(st);
  assert.equal(inspected.state, 'damaged');
  assert.deepEqual(inspected.store.projects.map((p) => p.id), ['p-good']);
  assert.equal(preserveDamaged(st, 1).raw, raw);
  assert.equal(st.getItem(STORE_KEY), raw);
});

test('RF scenario and plan settings survive a backup, and malformed values are left out of a restore', async () => {
  const { captureRfSettings } = await import('../src/rf-settings.js');
  const { DEFAULT_RF } = await import('../../engine/src/rf.mjs');
  const { DEFAULT_REQ } = await import('../src/heatmap.js');
  const { DEFAULT_ROLLOUT } = await import('../src/rollout.js');
  const settings = captureRfSettings('cap', { ...DEFAULT_RF, width: 40, power: -3 }, { band: '6', layer: 'snr', clientH: 1.5, heardDbm: -75, coDbm: -82, ssid: '', iotTx: 10, iotReq: -70, req: { ...DEFAULT_REQ, primary: -65 } }, DEFAULT_ROLLOUT);
  const source = stored(office('p-a')), dest = mem();
  source.setItem(side('rfSettings', 'p-a'), JSON.stringify(settings));
  const backup = buildBackup(source, { now: 1 });
  restoreBackup(dest, parseBackup(JSON.stringify(backup)), 2);
  assert.deepEqual(JSON.parse(dest.getItem(side('rfSettings', 'p-a'))), settings);
  backup.sidecars['p-a'].rfSettings = JSON.stringify({ ...settings, rf: { ...settings.rf, width: 99 } });
  assert.deepEqual(parseBackup(JSON.stringify(backup)).dropped, [{ name: 'p-a', lost: ['RF settings'] }]);
  backup.sidecars['p-a'].rfSettings = JSON.stringify({ ...settings, rollout: { ...settings.rollout, closetsAtOnce: 1e-30 } });
  assert.deepEqual(parseBackup(JSON.stringify(backup)).dropped, [{ name: 'p-a', lost: ['RF settings'] }]);
});

test('RF settings saved before a setting existed keep their values and get the default for the new one', async () => {
  const { captureRfSettings, readRfSettings } = await import('../src/rf-settings.js'), { DEFAULT_RF } = await import('../../engine/src/rf.mjs'), { DEFAULT_REQ } = await import('../src/heatmap.js'), { DEFAULT_ROLLOUT } = await import('../src/rollout.js');
  const now = captureRfSettings('block', { ...DEFAULT_RF, wallDb: 10 }, { band: '6', layer: 'snr', clientH: 1.5, heardDbm: -75, coDbm: -82, ssid: '', iotTx: 10, iotReq: -70, req: { ...DEFAULT_REQ, primary: -65 } }, DEFAULT_ROLLOUT), old = structuredClone(now);
  delete old.rf.shadowDb; delete old.plan.clientH; delete old.plan.req.snr; delete old.rollout.headroom; old.rf.retired = 1;
  const got = readRfSettings(old); assert.deepEqual(got, { ...now, plan: { ...now.plan, clientH: 1, req: { ...now.plan.req, snr: DEFAULT_REQ.snr } } }); assert.deepEqual(readRfSettings(now), now);
  for (const v of [null, {}, [], { ...now, rf: null }, { ...now, version: 2 }, { ...now, rf: { ...now.rf, wallDb: 'x' } }]) assert.equal(readRfSettings(v), null);
  const b = buildBackup(stored(office('p-a')), { now: 1 }); b.sidecars['p-a'].rfSettings = JSON.stringify(old); assert.deepEqual(parseBackup(JSON.stringify(b)).dropped, []);
});

test('a duplicate takes the edits beside the project with it, or is not made at all; a delete takes them away', () => {
  const st = stored(office('p-a')), kinds = Object.keys(SIDECARS); for (const k of kinds) st.setItem(side(k, 'p-a'), `"${k}"`);
  const copy = duplicateStored(st, 'p-a', 5000); assert.notEqual(copy.id, 'p-a'); for (const k of kinds) assert.equal(st.getItem(side(k, copy.id)), `"${k}"`, k);
  assert.equal(readStore(st).projects.length, 2); assert.equal(duplicateStored(st, 'p-gone', 6000), null);
  st.full(300); const before = snapshot(st); assert.throws(() => duplicateStored(st, 'p-a', 7000), /was not copied/); assert.equal(snapshot(st), before);
  removeSidecars(st, 'p-a'); for (const k of kinds) { assert.equal(st.getItem(side(k, 'p-a')), null); assert.ok(st.getItem(side(k, copy.id))); }
});

test('a model the workspace could not draw is refused, in the design and in its reset baseline', () => {
  const file = (change, on = 'model') => { const p = office('p-a'); change(p[on]); return JSON.stringify({ ...buildBackup(stored(office('p-a'))), projects: [p] }); };
  const cases = { 'no buildings': (m) => { m.campuses = { N: {} }; }, 'text in a box': (m) => { m.rooms[0].box[3] = '8'; }, 'a short box': (m) => { m.rooms[0].box.pop(); }, 'an unknown building': (m) => { m.rooms[0].building = 'Z'; }, 'text for floors': (m) => { m.campuses.N.buildings.A.floors = '2'; }, 'text in a position': (m) => { m.devices[1].pos[0] = 'x'; }, 'text in a wall': (m) => { m.walls[0].a = ['0', 0]; }, 'text in an outline': (m) => { m.rooms[0].polygon = [[0, 'x']]; } };
  for (const [why, change] of Object.entries(cases)) for (const on of ['model', 'baseline']) assert.throws(() => parseBackup(file(change, on)), /cannot open project 1/, `${why}, ${on}`);
  assert.equal(parseBackup(file(() => {})).projects.length, 1);
});
test('every bundled scenario can be backed up and restored', async () => {
  const { SCENARIOS } = await import('../src/projects.js'); const ps = SCENARIOS.filter((s) => !/stadium|high-rise/.test(s.id)).map((s) => createProject({ id: `p-${s.id}`, name: s.name, scenario: s.id, floors: s.floors, now: 1 }));
  assert.equal(parseBackup(JSON.stringify(buildBackup(stored(...ps)))).projects.length, ps.length);
});
