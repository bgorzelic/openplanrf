import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createProject, emptyStore, readStore, writeStore, upsertProject, removeProject, renameProject, updateStore, saveProjectModel, isStale, projectGuard } from '../src/projects.js';

const mem = () => { const m = new Map(); return { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } }; };
const office = (id) => createProject({ id, name: id, scenario: 'office', floors: 1, now: 1000 });
const stored = (...ps) => { const st = mem(), s = emptyStore(); s.projects = ps; writeStore(st, s); return st; };
const ids = (st) => readStore(st).projects.map((p) => p.id);

test('a list change starts from what is stored now, so another tab\'s work survives', () => {
  const st = stored(office('p-a'), office('p-b'));
  updateStore(st, (s) => removeProject(s, 'p-a'));            // tab 1
  updateStore(st, (s) => upsertProject(s, office('p-c')));    // tab 2, opened before that
  assert.deepEqual(ids(st), ['p-c', 'p-b']);
});
test('a design save is refused when another tab saved the same design first, and the stored one stays', () => {
  const st = stored(office('p-a')), m = office('p-a').model, other = structuredClone(m); other.devices.pop();
  const one = saveProjectModel(st, 'p-a', other, 2000, null);
  assert.throws(() => saveProjectModel(st, 'p-a', m, 3000, null), (e) => e.code === 'stale' && /another tab/.test(e.message));
  assert.equal(readStore(st).projects[0].model.devices.length, other.devices.length);
  const two = saveProjectModel(st, 'p-a', m, 4000, one.modelRev); assert.notEqual(two.modelRev, one.modelRev);
});
test('renaming a project in another tab does not block the open design', () => {
  const st = stored(office('p-a')), one = saveProjectModel(st, 'p-a', office('p-a').model, 2000, null);
  updateStore(st, (s) => upsertProject(s, renameProject(s.projects[0], 'New name', 3000)));
  assert.equal(isStale(st, 'p-a', one.modelRev), false);
  assert.equal(saveProjectModel(st, 'p-a', office('p-a').model, 4000, one.modelRev).name, 'New name');
});
test('a design is stale once another tab saved or deleted it', () => {
  const st = stored(office('p-a')); assert.equal(isStale(st, 'p-a', null), false);
  saveProjectModel(st, 'p-a', office('p-a').model, 2000, null); assert.equal(isStale(st, 'p-a', null), true);
  updateStore(st, (s) => removeProject(s, 'p-a')); assert.equal(isStale(st, 'p-a', null), true);
});
test('no screen writes back a list it read earlier', async () => {
  for (const f of ['projects-ui.js', 'hero-ui.js']) { const src = await readFile(new URL(`../src/${f}`, import.meta.url), 'utf8'); assert.doesNotMatch(src, /writeStore\(ls, store\)|getStore\(\)|saveProjectForOpen\(storage, store/, f); }
  const app = await readFile(new URL('../src/app.js', import.meta.url), 'utf8'), t = await readFile(new URL('../template.html', import.meta.url), 'utf8');
  assert.match(app, /onOtherTab\(/); assert.match(t, /id="tabnotice"/);
});

test('an edit kept beside the design in another tab stops the design save here too, before anything is written', () => {
  const st = stored(office('p-a'), office('p-b')), keys = ['openplan.bomEdits.', 'openplan.calibration.', 'openplan.outdoorSurvey.', 'openplan.rfSettings.'];
  for (const k of keys) {
    const a = projectGuard(st, 'p-a', keys), b = projectGuard(st, 'p-a', keys); assert.equal(a.ok(null), true); assert.equal(b.ok(null), true);
    st.setItem(`${k}p-a`, `edit ${k}`); a.wrote(); assert.equal(a.ok(null), true, 'the tab that wrote it goes on'); assert.equal(b.ok(null), false, k);
  }
  const c = projectGuard(st, 'p-a', keys); st.setItem(`${keys[0]}p-b`, 'other project'); assert.equal(c.ok(null), true);
  saveProjectModel(st, 'p-a', office('p-a').model, 2000, null); assert.equal(c.ok(null), false, 'a newer design');
  const none = projectGuard(st, 'demo', keys); assert.equal(none.ok(undefined), true, 'no project open: nothing to clash with');
});
test('the workspace asks the guard before every project write, and says so when a write fails', async () => {
  const app = await readFile(new URL('../src/app.js', import.meta.url), 'utf8');
  assert.match(app, /function persistModel\(\) \{\s+if \(!mayWrite\(\)\) return;/); assert.match(app, /setItem: \(k, v\) => \{ if \(!mine\(k\)\)[^\n]*if \(!mayWrite\(\)\)/); assert.match(app, /sideFail/);
});

test('a copy with committed project data survives failure to write the navigation pointer', async () => {
  const { saveProjectForOpen, STORE_KEY, OPEN_KEY, getOpenId } = await import('../src/projects.js');
  const prior = createProject({ id: 'p-original', name: 'Original', scenario: 'office', floors: 1 });
  const copy = createProject({ id: 'p-copy', name: 'Copy', scenario: 'office', floors: 1 });
  const values = new Map();
  const storage = { getItem: (k) => values.get(k) ?? null, setItem: (k, v) => { if (k === OPEN_KEY) throw new Error('QuotaExceededError'); values.set(k, String(v)); }, removeItem: (k) => values.delete(k) };
  writeStore(storage, upsertProject(emptyStore(), prior));
  const before = values.get(STORE_KEY);
  assert.throws(() => saveProjectForOpen(storage, readStore(storage), copy), /could not be saved/);
  assert.equal(values.get(STORE_KEY), before, 'ordinary create rolls back the project if navigation pointer fails');
  storage.setItem('openplan.bomEdits.p-copy', '[]');
  assert.doesNotThrow(() => saveProjectForOpen(storage, readStore(storage), copy, { allowUnopened: true }));
  assert.equal(getOpenId(storage), null);
  assert.ok(readStore(storage).projects.some((p) => p.id === copy.id));
  assert.equal(storage.getItem('openplan.bomEdits.p-copy'), '[]');
});

test('a project list the browser refused never replaces what another tab saved later', async () => {
  const { keepRefused, STORE_KEY } = await import('../src/projects.js');
  const st = stored(office('p-a'), office('p-b')), set = st.setItem, ls = keepRefused(st);
  st.setItem = () => { throw new Error('QuotaExceededError'); }; updateStore(ls, (s) => upsertProject(s, office('p-copy')));
  assert.equal(ls.pending(STORE_KEY), true); assert.ok(readStore(ls).projects.some((p) => p.id === 'p-copy'), 'kept on the page while nothing else changed');
  st.setItem = set; const m = office('p-a').model; m.devices.pop(); saveProjectModel(st, 'p-a', m, 2000, null); // the other tab
  updateStore(ls, (s) => removeProject(s, 'p-b'));
  assert.equal(ls.pending(STORE_KEY), false); assert.equal(readStore(st).projects.find((p) => p.id === 'p-a').model.devices.length, m.devices.length);
});
test('a damaged project list that could not be copied aside is never written over by the list screen', async () => {
  const { keepRefused, STORE_KEY } = await import('../src/projects.js'), st = mem(); st.setItem(STORE_KEY, '{broken');
  const ls = keepRefused(st, { held: true }); ls.setItem(STORE_KEY, '{}'); assert.equal(ls.getItem(STORE_KEY), '{}'); assert.equal(st.getItem(STORE_KEY), '{broken'); ls.setItem('openplan.x', '1'); assert.equal(st.getItem('openplan.x'), '1');
});
