import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { EQUIPMENT, portMap, powerOf } from '../src/equipment.js';
import { createProject, SCENARIOS } from '../src/projects.js';
import { flowLayout, rollReadiness } from '../src/rollflow.js';
import { planRollout } from '../src/rollout.js';

const demo = JSON.parse(await readFile(new URL('../model.json', import.meta.url), 'utf8'));
const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

for (const width of [340, 390, 620, 700, 880, 1240, 1900]) {
  test(`rollout flowchart at ${width} px: nothing overlaps, and no line runs through a box it does not join`, () => {
    const L = flowLayout(width);
    for (const n of L.nodes) assert.ok(n.x >= 0 && n.y >= 0 && n.x + n.w <= L.w && n.y + n.h <= L.h, n.id);
    L.nodes.forEach((a, i) => L.nodes.slice(i + 1).forEach((b) => assert.ok(!hit(a, b), `${a.id} covers ${b.id}`)));
    for (const e of L.edges) for (const n of L.nodes) if (n.id !== e.a && n.id !== e.b) e.pts.slice(1).forEach((p, i) => { const q = e.pts[i]; assert.ok(!hit({ x: Math.min(p[0], q[0]), y: Math.min(p[1], q[1]), w: Math.abs(p[0] - q[0]) || 0.1, h: Math.abs(p[1] - q[1]) || 0.1 }, n), `${e.a} to ${e.b} runs through ${n.id}`); });
  });
}

test('every question has a yes and a no, and every no comes back to the flow', () => {
  const L = flowLayout(1000);
  for (const q of L.nodes.filter((n) => n.kind === 'test')) {
    const out = L.edges.filter((e) => e.a === q.id); assert.deepEqual(out.map((e) => e.label.text).sort(), ['No', 'Yes'], q.id);
    const fix = out.find((e) => e.no).b; assert.equal(L.edges.filter((e) => e.a === fix).length, 1, fix);
  }
});

test('the rollout counts the devices of the design and names the ones with no serial', () => {
  const r = rollReadiness(demo); assert.equal(r.total, planRollout(demo).devices); assert.equal(r.serial, r.total); assert.deepEqual(r.missing, []);
  const m = structuredClone(demo), ap = m.devices.find((d) => d.type === 'ap'); ap.serial = null; assert.deepEqual(rollReadiness(m).missing, [ap.id]);
});

test('the front of each switch shows one lit port per device patched to it, and the power the checks use', () => {
  for (const model of [demo, ...SCENARIOS.map((s) => createProject({ name: s.id, scenario: s.id, now: 0 }).model)]) for (const sw of model.devices.filter((d) => d.type === 'access-switch')) {
    const edge = model.devices.filter((d) => d.closet === sw.id), ports = portMap(sw, edge);
    assert.equal(ports.length, sw.ports); assert.equal(ports.filter((p) => p.state === 'used').length, Math.min(edge.length, sw.ports), sw.id);
    for (const e of edge) if (e.port) assert.equal(ports[e.port - 1].id, e.id);
    assert.equal(powerOf(model, sw).budget, sw.watts_budget);
  }
});

test('every device type in the sample designs has a drawing', () => { for (const d of demo.devices) assert.ok(EQUIPMENT.includes(d.type), d.type); });
