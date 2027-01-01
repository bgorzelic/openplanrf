// Real-world IFC fixtures, not generated geometry. The importer must keep reading a genuine
// coordination model after changes to ifc.mjs or the web-ifc version. The two models and their
// attribution live in examples/README.md; this test fails if a file is missing or a licence note
// loses its source.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import * as W from 'web-ifc';
import { readIfc } from '../src/ifc.mjs';
import { polygonArea } from '../src/detect.mjs';

const read = (name) => readFileSync(new URL(`../../examples/ifc/${name}`, import.meta.url));
const notice = readFileSync(new URL('../../examples/README.md', import.meta.url), 'utf8');

const api = new W.IfcAPI();
await api.Init();

test('the example fixtures are present, sized, and attributed', () => {
  assert.ok(statSync(new URL('../../examples/ifc/duplex-apartment.ifc', import.meta.url)).size > 1_000_000);
  assert.ok(statSync(new URL('../../examples/ifc/clinic-architectural.ifc', import.meta.url)).size > 1_000_000);
  for (const name of ['Duplex Apartment Test Files', 'Medical-Dental Test Files', 'buildingSMART International']) {
    assert.ok(notice.includes(name), `examples/README.md is missing the attribution: ${name}`);
  }
  assert.match(notice, /CC BY 4\.0/);
});

test('the duplex apartment model reads as metres, storeys, walls and named spaces', () => {
  const model = readIfc(api, W, new Uint8Array(read('duplex-apartment.ifc')));
  assert.equal(model.unitM, 1);
  assert.ok(model.storeys.length >= 3, `storeys: ${model.storeys.length}`);
  const named = model.storeys.find((s) => s.name === 'Level 1') ?? model.storeys.find((s) => s.spaces.length > 0);
  assert.ok(named, 'a storey with spaces');
  assert.ok(named.spaces.length >= 5, `spaces on ${named.name}: ${named.spaces.length}`);
  assert.ok(named.spaces.every((s) => typeof s.name === 'string' && s.name.length > 0), 'every IfcSpace keeps a name');
  const walls = model.storeys.flatMap((s) => s.walls);
  assert.ok(walls.length >= 50, `walls: ${walls.length}`);
  assert.ok(walls.some((w) => w.ifcType === 'IfcWallStandardCase'));
  assert.ok(walls.some((w) => w.role === 'door' || w.ifcType === 'IfcDoor'));
  assert.deepEqual(model.warnings, []);
});

test('the clinic model: real room outlines, and only its two curved walls are named', () => {
  const { storeys, warnings } = readIfc(api, W, new Uint8Array(read('clinic-architectural.ifc'))), area = (n) => polygonArea(storeys.flatMap((s) => s.spaces).find((s) => s.name === n).polygon);
  assert.ok(Math.abs(area('CENTRAL WAITING 1AC1') - 136.8) < 0.1, `${area('CENTRAL WAITING 1AC1')}`); assert.ok(Math.abs(area('CORRIDOR 1BC4') - 41.7) < 0.1, `${area('CORRIDOR 1BC4')}`);
  assert.match(warnings[0], /^2 walls are curved or bent.*311808.*312802/); assert.ok(!warnings.some((w) => /simplified/.test(w)));
});
