import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createProject } from '../src/projects.js';
import { addAp, removeAp } from '../src/fixes.js';
import { addStandby } from '../src/wired.js';
import { buildBom } from '../src/bom.js';
import { runRules } from '../src/rules.js';

const office = () => createProject({ name: 'o', scenario: 'office', floors: 2, now: 0 }, null).model;
const mentions = (o, id) => JSON.stringify(o).includes(`"${id}"`);

test('removing an access point takes its cables, its switch port entry and its BOM rows, and leaves the input alone', () => {
  const m = office(), d = m.devices.find((x) => x.type === 'ap'), before = structuredClone(m), out = removeAp(m, d.id);
  assert.deepEqual(m, before); assert.ok(!mentions(out, d.id), 'nothing in the design still names it');
  assert.equal(out.devices.length, m.devices.length - 1); assert.equal(out.links.length, m.links.length - 1);
  const qty = (x) => buildBom(x).sections.flatMap((s) => s.rows).find((r) => r.key === 'cable:runs').qty; assert.equal(qty(out), qty(m) - 1);
  assert.deepEqual(runRules(out).filter((r) => r.status === 'fail'), runRules(m).filter((r) => r.status === 'fail'));
});

test('a standby run goes too, and both switches stay consistent', () => {
  const m0 = office(), d = m0.devices.find((x) => x.type === 'ap'), sw = m0.devices.find((x) => x.type === 'access-switch' && x.id !== d.closet), m = addStandby(m0, d.id, sw.id), out = removeAp(m, d.id);
  assert.equal(out.links.filter((l) => l.a === d.id).length, 0); assert.ok(!mentions(out, d.id));
});

test('add by hand then remove gives the design back; a blank floor takes its first access point; other devices are refused', () => {
  const m = office(), r = m.rooms.find((x) => x.floor === 1), at = { campus: r.campus, building: r.building, floor: 1, x: r.box[0] + 1, z: r.box[2] + 1, why: 'placed by hand' };
  const { model: one, device } = addAp(m, at); assert.equal(device.why, 'placed by hand'); assert.deepEqual(removeAp(one, device.id), m);
  const b = createProject({ name: 'b', scenario: 'blank', floors: 1, now: 0 }, null).model, q = b.rooms[0];
  const first = addAp(b, { ...at, campus: q.campus, building: q.building, x: q.box[0] + 3, z: q.box[2] + 3 }); assert.equal(first.device.port, 1); assert.ok(first.device.closet); assert.deepEqual(removeAp(first.model, first.device.id), b);
  assert.throws(() => removeAp(m, m.devices.find((x) => x.type === 'access-switch').id), /not an access point/);
});

test('the add tool offers an access point, and removal goes through commit so Undo brings it back', async () => {
  const [app, html] = await Promise.all(['../src/app.js', '../template.html'].map((f) => readFile(new URL(f, import.meta.url), 'utf8')));
  assert.match(html, /<select id="hm-add">.*?<option value="ap">Access point<\/option>/); assert.match(app, /commit\(d\.type === 'ap' \? removeAp\(/);
});
