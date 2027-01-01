import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as W from 'web-ifc';
import { readIfc, minAreaRect, meshOutline } from '../src/ifc.mjs';
import { wallLoss } from '../src/attenuation.mjs';
import { inferArchetype } from '../src/names.mjs';
import { polygonArea } from '../src/detect.mjs';
import { sampleIfc, feetIfc, bentIfc } from './fixtures-ifc.mjs';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);
const api = new W.IfcAPI();
await api.Init();
const model = readIfc(api, W, new TextEncoder().encode(sampleIfc()));

test('storey, walls, door, window and space come out in metres', () => {
  assert.equal(model.unitM, 0.001);
  assert.equal(model.storeys.length, 1);
  const s = model.storeys[0];
  assert.equal(s.name, 'Level 1');
  assert.deepEqual(s.walls.map((w) => w.ifcType).sort(), ['IfcDoor', 'IfcWall', 'IfcWallStandardCase', 'IfcWindow']);
  const a = s.walls.find((w) => w.name === 'Wall A');
  near(a.lengthM, 6, 1e-3, 'length'); near(a.thicknessM, 0.1625, 1e-3, 'thickness'); near(a.heightM, 3, 1e-3, 'height');
  near(Math.min(a.a[0], a.b[0]), 0, 1e-3, 'x0'); near(a.a[1], 0, 1e-3, 'on y = 0');
  const b = s.walls.find((w) => w.name === 'Wall B'), ang = (Math.atan2(b.b[1] - b.a[1], b.b[0] - b.a[0]) * 180) / Math.PI;
  near(((ang % 180) + 180) % 180, 30, 0.5, 'rotated wall angle'); near(b.thicknessM, 0.2, 1e-3, 'thickness B');
  near(Math.min(b.a[1], b.b[1]), 4, 0.15, 'B starts near y = 4 m (IFC y maps to plan y)');
  assert.equal(s.walls.find((w) => w.ifcType === 'IfcDoor').role, 'door');
  assert.equal(s.spaces.length, 1); assert.equal(s.spaces[0].name, 'Classroom 101'); assert.equal(inferArchetype(s.spaces[0].name), 'classroom');
});

test('material layer set: names, P.2040 mapping, thicknesses; loss uses the multi-layer model', () => {
  const a = model.storeys[0].walls.find((w) => w.name === 'Wall A');
  assert.deepEqual(a.layers.map((l) => [l.name, l.material, +l.thicknessM.toFixed(4)]), [['Brick, Common', 'brick', 0.1], ['Mineral wool insulation', 'air', 0.05], ['Gypsum Wall Board', 'plasterboard', 0.0125]]);
  near(a.layerSum, a.thicknessM, 1e-3, 'layers add up to the body thickness');
  const loss = wallLoss({ material: 'brick', thicknessM: a.thicknessM, layers: a.layers });
  assert.match(loss.p2040Note, /multi-layer \(3 layers\)/); assert.ok(loss.p2040[5] > 0);
  const b = model.storeys[0].walls.find((w) => w.name === 'Wall B');
  assert.deepEqual(b.layers.map((l) => [l.name, l.material, l.thicknessM]), [['Concrete, Cast-in-Place', 'concrete', null]]);
});

test('minimum-area rectangle of a rotated box', () => {
  const th = 0.3, pts = [[0, 0], [4, 0], [4, 0.2], [0, 0.2]].map(([x, y]) => [x * Math.cos(th) - y * Math.sin(th), x * Math.sin(th) + y * Math.cos(th)]);
  const r = minAreaRect(pts);
  near(r.length, 4, 1e-9, 'length'); near(r.thickness, 0.2, 1e-9, 'thickness');
});

test('a file with no storeys says so instead of returning silently empty', () => {
  const empty = "ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('','',(''),(''),'','','');\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n#1=IFCPROJECT('0YvctVUKr0kugbFTf53O9L',$,'P',$,$,$,$,$,$);\nENDSEC;\nEND-ISO-10303-21;\n";
  const m = readIfc(api, W, new TextEncoder().encode(empty));
  assert.equal(m.storeys.length, 0);
  assert.ok(m.warnings.some((w) => /No building storeys/.test(w)), m.warnings.join(' | '));
});

test('a model in feet gives the same walls, and its layers and storey heights in metres', () => {
  const m = readIfc(api, W, new TextEncoder().encode(feetIfc())), a = m.storeys[0].walls.find((w) => w.name === 'Wall A');
  near(m.unitM, 0.3048, 1e-9, 'unit'); near(m.storeys[0].elevationM, 3.048, 1e-6, '10 ft'); near(a.thicknessM, 0.1625, 1e-3, 'body'); near(a.layerSum, 0.1625, 1e-3, 'layers');
});

test('an L-shaped space keeps its shape; a bent wall is named', () => {
  const m = readIfc(api, W, new TextEncoder().encode(bentIfc())), c = m.storeys[0].spaces.find((s) => s.number === 'C1');
  near(polygonArea(c.polygon), 96, 0.1, 'corridor m2 (its hull is 348)'); assert.equal(c.polygon.length, 6);
  assert.equal(m.warnings.length, 1); assert.match(m.warnings[0], /^1 wall is curved or bent.*Curved wall/); assert.deepEqual(model.warnings, []);
});

test('outline of a triangle mesh: holes, a corner on a neighbour\'s side, and a mesh that does not close', () => {
  const quad = (x0, y0, x1, y1) => [[[x0, y0], [x1, y0], [x1, y1]], [[x0, y0], [x1, y1], [x0, y1]]];
  const ring = meshOutline([...quad(0, 0, 9, 3), ...quad(0, 3, 3, 6), ...quad(6, 3, 9, 6), ...quad(0, 6, 9, 9)]);
  near(polygonArea(ring), 81, 1e-9, 'outside of the ring'); assert.equal(ring.length, 4);
  assert.equal(meshOutline([...quad(0, 0, 1, 1), ...quad(5, 5, 6, 6)]), null, 'two separate pieces'); assert.equal(meshOutline([]), null);
});
