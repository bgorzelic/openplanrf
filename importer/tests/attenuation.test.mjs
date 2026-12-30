import { test } from 'node:test';
import assert from 'node:assert/strict';
import { multiLayerLossDb, wallLoss, p2040FromName, BANDS } from '../src/attenuation.mjs';
import { slabLossDb } from '../../engine/src/materials.mjs';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

test('one layer equals the P.2040 single-slab formula (slabLossDb), TE and TM, normal and oblique', () => {
  for (const mat of ['concrete', 'brick', 'plasterboard', 'glass', 'wood'])
    for (const d of [0.0125, 0.1, 0.2]) for (const f of BANDS) for (const [th, pol] of [[0, 'TE'], [30, 'TE'], [45, 'TM']])
      near(multiLayerLossDb([{ material: mat, thicknessM: d }], f, th, pol), slabLossDb(mat, d, f, th, pol), 1e-6, `${mat} ${d} m ${f} GHz ${th} ${pol}`);
});

test('splitting a layer changes nothing; air layers are lossless', () => {
  near(multiLayerLossDb([{ material: 'concrete', thicknessM: 0.08 }, { material: 'concrete', thicknessM: 0.12 }], 5), slabLossDb('concrete', 0.2, 5), 1e-6, 'split');
  near(multiLayerLossDb([{ material: 'air', thicknessM: 0.09 }], 5), 0, 1e-9, 'air');
  // Drywall partition: 12.5 mm board, 90 mm cavity, 12.5 mm board. Idealised slabs, so small loss; real partitions measure far more.
  const p = multiLayerLossDb([{ material: 'plasterboard', thicknessM: 0.0125 }, { material: 'air', thicknessM: 0.09 }, { material: 'plasterboard', thicknessM: 0.0125 }], 5);
  assert.ok(p > 0 && p < 5, `partition ${p}`);
});

test('wall loss picks measured-style for drywall by default and P.2040 otherwise', () => {
  const dry = wallLoss({ material: 'drywallPartition', thicknessM: 0.12 });
  assert.equal(dry.model, 'measured'); assert.equal(dry.chosen[5], 10.1); assert.ok(dry.p2040[5] >= 0);
  assert.match(dry.p2040Note, /plasterboard/);
  const con = wallLoss({ material: 'concrete', thicknessM: 0.2 });
  assert.equal(con.model, 'p2040'); assert.equal(con.measured, null);
  near(con.chosen[5], Math.round(slabLossDb('concrete', 0.2, 5) * 10) / 10, 1e-9, 'concrete 5 GHz');
  assert.deepEqual(wallLoss({ material: 'drywallPartition', thicknessM: 0.12, lossModel: 'p2040' }).chosen, dry.p2040);
  assert.equal(wallLoss({ material: 'glass', thicknessM: null }).p2040, null);
  const ml = wallLoss({ material: 'concrete', layers: [{ material: 'brick', thicknessM: 0.1 }, { material: 'air', thicknessM: 0.05 }, { material: 'plasterboard', thicknessM: 0.0125 }] });
  assert.match(ml.p2040Note, /multi-layer \(3 layers\)/);
});

test('material names map to P.2040 keys', () => {
  const cases = { 'Concrete, Cast-in-Place': 'concrete', 'Gypsum Wall Board': 'plasterboard', 'Brick, Common': 'brick', 'Masonry - Concrete Block': 'brick',
    'Mineral wool insulation': 'air', 'Air Gap': 'air', Glass: 'glass', 'Timber stud': 'wood', 'Metal Stud Layer': 'metal', Plywood: 'plywood', Unobtainium: null };
  for (const [n, want] of Object.entries(cases)) assert.equal(p2040FromName(n), want, n);
});
