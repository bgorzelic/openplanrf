import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { editWall, parseDrawing, makeProject, reopenDrawing, applyDrawing } from '../../../explorer/field/drawing/index.js';
import { dxf } from '../../../explorer/field/samples.mjs';
import { parseDxf, toMetres } from '../../../importer/src/dxf.mjs';
import { cadWalls, makeFrame, guessLayer, toPx } from '../../../importer/src/cad.mjs';
import { barrierMask, detectRooms } from '../../../importer/src/detect.mjs';
import { parseProject, serializeProject, toDesigner } from '../../../importer/src/project.mjs';
import { emptyStore, writeStore, readStore, saveProjectModel } from '../../../explorer/src/projects.js';
import { pathGeometry, wallLossDb, DEFAULT_RF, attachWalls } from '../../../engine/src/rf.mjs';
import { heatmap } from '../../../explorer/src/heatmap.js';
import { EMPIRICAL_5GHZ } from '../../../engine/src/materials.mjs';

const clinic = () => JSON.parse(readFileSync(new URL('clinic.plan.json', import.meta.url)));
const at = (x,z) => ({ pos: [x,1.2,z], campus: 'N', floor: 1 });
function loss(model, z = 8, band = '5') {
  attachWalls(model);
  return wallLossDb(pathGeometry(at(7,z), at(17,z), model.rooms), band, DEFAULT_RF);
}

test('Importer save and designer export agree on metres, axes, room areas and APs', () => {
  const p = parseProject(clinic());
  p.image.dataUrl = 'private page bytes';
  const saved = parseDrawing(JSON.stringify(serializeProject(p)));
  const designer = parseDrawing(toDesigner(p));
  assert.deepEqual(saved.walls, designer.walls);
  assert.deepEqual(saved.rooms, designer.rooms);
  assert.deepEqual(saved.rooms[1].box, [12,0,2,10,3.6,12]);
  assert.equal(saved.rooms[0].areaM2, 120);
  assert.deepEqual([saved.width, saved.height], [24,16]);
  const project = makeProject(saved, 'Clinic');
  assert.doesNotMatch(JSON.stringify(project), /private page bytes/);
  assert.equal(project.model.walls[0].material, 'brick');
  assert.equal(project.model.walls[0].thicknessM, 0.2);
  assert.equal(project.model.devices.filter(d => d.type === 'ap').length, 2);
  assert.equal(loss(project.model), EMPIRICAL_5GHZ.drywallPartition);
  for (const band of ['2.4', '6']) assert.ok(Number.isFinite(loss(project.model, 8, band)));
});

test('DXF plan preserves frame and page orientation, handles missing room polygons explicitly', () => {
  const raw = clinic();
  raw.source = { name: 'synthetic.dxf', kind: 'dxf' };
  raw.cad = { unitM: 0.001, frame: { res: 20, x0: 320, y1: 750, pad: 40 } };
  raw.rooms = [];
  raw.walls[0].layer = 'A-WALL';
  const draft = parseDrawing(raw);
  assert.deepEqual(draft.source.cadFrame, { x0: 320, y1: 750, padM: 2 });
  assert.deepEqual(draft.walls[0].a, [2,2]);
  assert.equal(draft.walls[0].layer, 'A-WALL');
  assert.match(draft.notes.join(' '), /rectangular footprint/);
  assert.deepEqual(draft.rooms[0].box, [2,0,2,20,3.6,12]);
  assert.equal(makeProject(draft).model.rooms.length, 1);
});

test('IFC layers survive reopen, window substitutes for host once, changing a material clears the stack', () => {
  const raw = clinic();
  raw.source.kind = 'ifc';
  Object.assign(raw.walls.at(-1), { material: 'concrete', layer: 'IfcWall', layers: [
    { material: 'concrete', thicknessM: 0.10 }, { material: 'plasterboard', thicknessM: 0.02 },
  ] });
  raw.walls.push({ id:'w6', a:[240,180], b:[240,140], role:'window', material:'glass', thicknessPx:0.2 });
  const draft = parseDrawing(raw);
  const { model } = makeProject(draft);
  assert.equal(model.walls.length, 7);
  const opened = reopenDrawing(model);
  assert.equal(opened.walls.length, 6);
  assert.equal(opened.walls[4].layers.length, 2);
  for (const band of ['2.4', '5', '6']) {
    assert.equal(loss(model, 8, band), draft.walls[5].lossDb[band]);
    assert.equal(loss(model, 5, band), draft.walls[4].lossDb[band]);
  }
  assert.equal(editWall(opened.walls[4], { material: 'wood' }).layers, undefined);
});

test('edit, add, delete and reload affect the engine and preserve moved APs, survey data and reset baseline', () => {
  const project = makeProject(parseDrawing(clinic()));
  const cache = new Map(), storage = { setItem: (k,v) => cache.set(k,v), getItem: k => cache.get(k) ?? null };
  writeStore(storage, { ...emptyStore(), projects: [project] });
  const model = project.model;
  model.devices.find(d => d.type === 'ap').pos[0] = 6.2;
  model.survey = { readings: [{ x: 10, z: 7, rssi: -61 }] };
  const drawing = reopenDrawing(model);
  drawing.walls[4] = editWall(drawing.walls[4], { material: 'heavyConcrete', a:[13,2], b:[13,14] });
  const changed = applyDrawing(model, drawing);
  assert.equal(loss(changed), EMPIRICAL_5GHZ.heavyConcrete);
  assert.equal(loss(model), EMPIRICAL_5GHZ.drywallPartition);
  drawing.walls.push(editWall({}, { id: 'w6', a:[8,3], b:[8,11] }));
  assert.equal(loss(applyDrawing(changed, drawing)), EMPIRICAL_5GHZ.heavyConcrete + EMPIRICAL_5GHZ.drywallPartition);
  drawing.walls.splice(4, 1);
  saveProjectModel(storage, project.id, applyDrawing(changed, drawing));
  const saved = readStore(storage).projects[0];
  assert.equal(reopenDrawing(saved.model).walls.at(-1).id, 'w6');
  assert.equal(saved.baseline.walls.at(-1).id, 'w5');
  assert.deepEqual(saved.model.devices, model.devices);
  assert.deepEqual(saved.model.survey, model.survey);
  assert.equal(loss(saved.model, 13), 0);
});

test('input guards reject malformed, unscaled, oversized and ambiguous drawings before placement', () => {
  for (const mutate of [
    o => { o.version = 10; }, o => { o.scale = {}; }, o => { o.scale.metresPerPixel = 100; },
    o => { o.image.width = 100; }, o => { o.walls[1].id = 'w1'; },
    o => { o.walls[0].b = o.walls[0].a; }, o => { o.walls[0].a[0] = -2; },
    o => { o.walls[0].material = 'metal'; }, o => { o.walls[0].material = 'constructor'; },
    o => { o.walls[0].thicknessPx = Infinity; }, o => { o.rooms[0].polygon[0][0] = NaN; },
    o => { o.walls = Array(1001).fill(o.walls[0]); }, o => { o.walls = []; },
  ]) { const o = clinic(); mutate(o); assert.throws(() => parseDrawing(o)); }
  const d = parseDrawing(clinic());
  d.rooms[1].floor = 2;
  assert.throws(() => makeProject(d), /one floor/);
  const o = clinic();
  o.rasterWalls = { width: 1e10, height: 1e10, runs: [] };
  assert.match(parseDrawing(o).notes[0], /raster/);
});

test('same wall count, changed material invalidates heatmap geometry and restoring the prior model reverses it', () => {
  const { model } = makeProject(parseDrawing(clinic()));
  const map = m => heatmap(m, DEFAULT_RF, { campus:'N', building:'A', floor:1 }, { cell:1, bands:['5'] });
  const before = map(model), edited = reopenDrawing(model);
  edited.walls[4] = editWall(edited.walls[4], { material:'heavyConcrete' });
  const next = map(applyDrawing(model, edited)), restored = map(model);
  assert.equal(next.walls[4].material, 'heavyConcrete');
  assert.equal(next.walls.length, before.walls.length);
  assert.ok(next.bands['5'].secondary.some((v,i) => v < before.bands['5'].secondary[i]));
  assert.deepEqual(restored.bands['5'].secondary, before.bands['5'].secondary);
  assert.deepEqual(restored.walls, before.walls);
});

test('review DXF sample passes the native parser, wall finder and room detector, flipping Y exactly once', () => {
  const file = parseDxf(dxf());
  assert.equal(file.unitM, 0.001);
  const prims = toMetres(file, file.unitM), frame = makeFrame(prims);
  const layers = file.layers.map(l => ({ ...l, ...guessLayer(l.name), include:true }));
  const walls = cadWalls(prims, layers).map((w,i) => ({ ...w, id:'w'+i, a:toPx(frame,w.a), b:toPx(frame,w.b),
    thicknessPx:w.thicknessM/frame.res }));
  const rooms = detectRooms(barrierMask(walls, null, frame.width, frame.height), frame.width, frame.height);
  const d = parseDrawing(serializeProject({ source:{kind:'dxf'}, image:frame, scale:{ metresPerPixel:frame.res },
    cad:{ unitM:file.unitM, frame, layers }, walls, rooms }));
  assert.deepEqual([d.width, d.height], [20,12]);
  assert.deepEqual(d.walls[0].a, [0.48,11.52]);
  assert.deepEqual(d.walls[2].a, [19.52,0.48]);
  assert.equal(d.walls.length, 5);
  assert.equal(d.rooms.length, 2);
  assert.equal(makeProject(d).model.devices.filter(d => d.type === 'ap').length, 2);
});

test('IFC metal assemblies need an explicit substitute, persisted without changing the input', async ()=>{
  const {metalGroups,useAssumptions}=await import('../../../explorer/field/drawing/substitute.js');
  const file=clinic();
  file.source.kind='ifc';
  file.walls[0].layers=[{material:'metal',thicknessM:0.09,name:'Studs'}];
  const before=JSON.stringify(file), [key]=metalGroups(file).keys();
  assert.throws(()=>useAssumptions(file,new Map()),/replacement/);
  const result=useAssumptions(file,new Map([[key,'drywallPartition']]));
  const draft=reopenDrawing(makeProject(result).model);
  assert.equal(draft.walls[0].material,'drywallPartition');
  assert.ok(draft.notes.some(n=>n.includes('IFC assumption')));
  assert.equal(JSON.stringify(file),before);
});
