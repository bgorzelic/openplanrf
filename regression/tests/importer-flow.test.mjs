// From a drawing or a picture to a finished design: the importer and the planner together.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as W from '../../importer/node_modules/web-ifc/web-ifc-api-node.js';
import { createImportedProject, createProject } from '../../explorer/src/projects.js';
import { detectFloorPlan } from '../../explorer/src/floorplan.js';
import { siteCoverage } from '../../explorer/src/coverage.js';
import { runRules } from '../../explorer/src/rules.js';
import { buildBom } from '../../explorer/src/bom.js';
import { parseProject, serializeProject, toDesigner } from '../../importer/src/project.mjs';
import { readIfc } from '../../importer/src/ifc.mjs';
import { sampleDxf } from '../../importer/tests/fixtures-dxf.mjs';
import { sampleIfc } from '../../importer/tests/fixtures-ifc.mjs';
import { drawFloor, importDrawing } from '../lib/importer.mjs';
import { designResults } from '../lib/designs.mjs';
import { pinned, round } from '../lib/pin.mjs';

test('a CAD drawing becomes a saved plan, an export and a planned site with the same rooms', () => {
  const plan = parseProject(JSON.stringify(serializeProject(importDrawing(sampleDxf())))), design = toDesigner(plan), p = createImportedProject({ name: 'Two rooms', design, now: 1, id: 'dxf' });
  assert.deepEqual(design.rooms.map((r) => r.name), ['Classroom 101', 'Band Room 102']);
  for (const r of design.rooms) assert.ok(Math.abs(r.areaM2 - 5.8 * 3.7) < 0.3, `${r.name}: ${r.areaM2} m2, drawn as 21.46`);
  assert.ok(siteCoverage(p.model).pct > 95); assert.ok(buildBom(p.model).totals); assert.deepEqual(runRules(p.model).filter((r) => r.status === 'fail').map((r) => r.id), []);
  pinned('importer-drawing', { walls: design.walls.map(({ a, b, thicknessM, material, role, lossDb }) => ({ a: a.map((n) => round(n, 2)), b: b.map((n) => round(n, 2)), thicknessM: round(thicknessM, 2), material, role, lossDb })), rooms: design.rooms, design: designResults(p.model) });
});

for (const [id, atLeast] of [['school', 11], ['office', 9], ['clinic-campus', 28]]) test(`a picture of the ${id} template is read back as rooms of the right size, and planned`, () => {
  const source = createProject({ name: id, scenario: id, floors: 1, now: 1, id }).model, image = drawFloor(source), design = detectFloorPlan(image, { metresPerPixel: image.metresPerPixel, sourceName: `${id}.png` });
  assert.ok(design.rooms.length >= atLeast, `${design.rooms.length} rooms found, ${atLeast} expected`);
  const p = createImportedProject({ name: id, design, now: 1, id: `picture-${id}` });
  assert.ok(siteCoverage(p.model).pct > 90);
  pinned(`importer-picture-${id}`, { walls: design.walls.length, roomAreasM2: design.rooms.map((r) => round(r.areaM2)).sort((a, b) => a - b), accessPoints: p.model.devices.filter((d) => d.type === 'ap').length, coverage: round(siteCoverage(p.model).pct) });
});

test('a building model (IFC) gives the same walls, openings and spaces', async () => {
  const api = new W.IfcAPI(); await api.Init();
  const { unitM, storeys } = readIfc(api, W, new TextEncoder().encode(sampleIfc())), r = (p) => p.map((n) => round(n, 2));
  pinned('importer-building-model', { unitM, storeys: storeys.map((s) => ({ name: s.name, walls: s.walls.map((w) => ({ type: w.ifcType, role: w.role, a: r(w.a), b: r(w.b), thicknessM: round(w.thicknessM, 3), layers: w.layers?.map((l) => l.material) })), spaces: s.spaces.map((x) => x.name) })) });
});
