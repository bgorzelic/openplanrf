import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createProject, SCENARIOS } from '../src/projects.js';
import { chipLabel, layoutTopology, uplinkPath } from '../src/topology.js';

const demo = JSON.parse(await readFile(new URL('../model.json', import.meta.url), 'utf8'));
const designs = [['demo campus', demo], ...SCENARIOS.map((s) => [s.id, createProject({ name: s.id, scenario: s.id, now: 0 }).model])];
const inside = (a, b) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

for (const [name, model] of designs) {
  for (const width of [560, 1000, 1400]) {
    test(`${name} at ${width} px: every device is drawn once and nothing overlaps`, () => {
      const L = layoutTopology(model, width), ids = L.nodes.filter((n) => n.id).map((n) => n.id);
      assert.deepEqual([...ids].sort(), model.devices.map((d) => d.id).sort());
      assert.ok(L.nodes.every((n) => inside(n, { x: 0, y: 0, w: L.w, h: L.h })));
      for (const n of L.nodes) if (n.d?.type !== 'cloud') assert.equal(L.groups.filter((g) => inside(n, g)).length, 1, `${n.id ?? 'unassigned'} sits inside one campus`);
      const boxes = L.nodes.filter((n) => n.kind !== 'chip'), chips = L.nodes.filter((n) => n.kind === 'chip');
      boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => assert.ok(!hit(a, b), `${a.id} covers ${b.id}`)));
      for (const c of chips) assert.equal(boxes.filter((b) => b.kind !== 'node' && inside(c, b)).length, 1, c.id);
    });
  }
  test(`${name}: every link between wired devices is drawn, and none crosses a third device`, () => {
    const L = layoutTopology(model, 1400), at = new Map(L.nodes.map((n) => [n.id, n])), drawn = new Set(L.links.map((l) => [l.a, l.b].sort().join('|')));
    for (const l of model.links) if (at.get(l.a)?.kind !== 'chip' && at.get(l.b)?.kind !== 'chip' && at.has(l.a) && at.has(l.b)) assert.ok(drawn.has([l.a, l.b].sort().join('|')), `${l.a} to ${l.b}`);
    for (const l of L.links) for (const n of L.nodes) {
      if (n.kind === 'chip' || n.id === l.a || n.id === l.b) continue;
      l.pts.slice(1).forEach((p, i) => { const q = l.pts[i], seg = { x: Math.min(p[0], q[0]), y: Math.min(p[1], q[1]), w: Math.abs(p[0] - q[0]) || 0.1, h: Math.abs(p[1] - q[1]) || 0.1 }; assert.ok(!hit(seg, n), `${l.a} to ${l.b} runs through ${n.id}`); });
    }
  });
}

test('an AP is drawn inside the card of the switch it is patched to', () => {
  const L = layoutTopology(demo, 1400), at = new Map(L.nodes.map((n) => [n.id, n]));
  for (const d of demo.devices.filter((x) => x.type === 'ap')) assert.ok(inside(at.get(d.id), at.get(d.closet)), d.id);
});

test('the traced path climbs to the internet and stays on its own campus', () => {
  assert.deepEqual([...uplinkPath(demo, 'N-A1-AP-01')].sort(), ['N-A1-AP-01', 'N-A1-SW-01', 'N-CORE-01', 'N-FW-01', 'N-FW-02', 'N-ISP-A', 'N-ISP-B'].sort());
  assert.ok([...uplinkPath(demo, 'S-D1-SW-01')].every((id) => id.startsWith('S-')));
  assert.equal(uplinkPath(demo, 'missing').size, 0);
});

test('an AP with no switch is listed as unassigned, not dropped', () => {
  const m = structuredClone(demo), ap = m.devices.find((d) => d.type === 'ap'); ap.closet = null; m.links = m.links.filter((l) => l.a !== ap.id && l.b !== ap.id);
  const L = layoutTopology(m, 1400), loose = L.nodes.find((n) => n.kind === 'loose');
  assert.ok(inside(L.nodes.find((n) => n.id === ap.id), loose)); assert.deepEqual([...uplinkPath(m, ap.id)], [ap.id]);
});

test('a design with no devices lays out empty', () => {
  assert.deepEqual(layoutTopology({ campuses: { N: { name: 'Site', buildings: {} } }, devices: [], links: [] }, 1000).nodes, []);
});

test('chip labels keep the device number and mark what is not an AP', () => {
  assert.equal(chipLabel({ id: 'N-A1-AP-07', type: 'ap' }), '07'); assert.equal(chipLabel({ id: 'N-A1-CAM-02', type: 'camera' }), 'C02');
});
