// A link from the website opens one of the bundled sites, and never costs the visitor their own work.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bootProject, createProject, emptyStore, openFromLink, readStore, writeStore, SAMPLES, STORE_KEY } from '../src/projects.js';

const base = JSON.parse(readFileSync(new URL('../model.json', import.meta.url), 'utf8'));
const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } }; };
const ids = (s) => readStore(s).projects.map((p) => p.id).sort();

test('a first visit opens the clinic at the step in the link, with the other sites beside it', () => {
  const st = mem(), tab = mem();
  assert.equal(openFromLink(st, base, '#open=clinic-campus&step=chk', tab), true);
  assert.equal(bootProject(st, base, tab).__PROJECT__.id, 'example-clinic-campus');
  assert.equal(tab.getItem('openplan.step'), 'chk');
  assert.deepEqual(ids(st), ['demo', ...SAMPLES.map(([id]) => id)].sort());
});

test('a site that is not in the first list is added once, and opens again with its edits', () => {
  const st = mem(), tab = mem();
  openFromLink(st, base, '#open=hospital-campus', tab); const store = readStore(st), p = store.projects.find((x) => x.id === 'example-hospital-campus');
  assert.equal(p.name, 'Hospital campus'); p.model.devices.pop(); writeStore(st, store); const n = p.model.devices.length;
  openFromLink(st, base, '#open=hospital-campus&step=3d', tab);
  assert.equal(readStore(st).projects.filter((x) => x.scenario === 'hospital-campus').length, 1);
  assert.equal(bootProject(st, base, tab).__MODEL__.devices.length, n);
});

test('saved projects stay, and the demo campus can be opened by a link', () => {
  const st = mem(), mine = createProject({ id: 'p-mine', name: 'Mine', scenario: 'office' }, base);
  writeStore(st, { ...emptyStore(), projects: [mine] });
  assert.equal(openFromLink(st, base, '#open=demo', mem()), true);
  assert.deepEqual(readStore(st).projects.find((p) => p.id === 'p-mine').model, JSON.parse(JSON.stringify(mine.model)));
  assert.equal(bootProject(st, base).__PROJECT__.id, 'demo');
});

test('an unknown site, an unknown step or damaged storage opens nothing by itself', () => {
  for (const hash of ['', '#', '#open=nope', '#open=blank', '#open=__proto__', '#step=chk']) { const st = mem(); assert.equal(openFromLink(st, base, hash, mem()), false, hash); assert.equal(st.length, 0, hash); }
  const tab = mem(); openFromLink(mem(), base, '#open=demo&step=evil', tab); assert.equal(tab.getItem('openplan.step'), null);
  const bad = mem(); bad.setItem(STORE_KEY, '{broken'); assert.equal(openFromLink(bad, base, '#open=demo', mem()), false); assert.equal(bad.getItem(STORE_KEY), '{broken');
});
