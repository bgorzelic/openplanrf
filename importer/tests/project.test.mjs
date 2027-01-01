import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serializeProject, parseProject, toDesigner, encodeRle, decodeRle, SCHEMA, VERSION } from '../src/project.mjs';
import { createHistory } from '../src/history.mjs';
import { MATERIALS, DEFAULT_MATERIAL } from '../src/materials-list.mjs';

function sample(mpp = 0.05) {
  const w = 40, h = 30, raster = new Uint8Array(w * h);
  raster.fill(1, 5 * w + 3, 5 * w + 9); raster[29 * w + 39] = 1;
  return {
    source: { name: 'plan.pdf', kind: 'pdf', page: 2, pageCount: 3, dpi: 150 },
    image: { width: w, height: h, rotation: 90, crop: { x: 1, y: 2, w: 40, h: 30 }, dataUrl: null },
    scale: { metresPerPixel: mpp, points: [[0, 0], [20, 0]], distance: 1, unit: 'm' },
    detection: { threshold: 175 },
    walls: [{ id: 'w1', a: [0, 10], b: [40, 10], thicknessPx: 4, material: DEFAULT_MATERIAL }],
    raster,
    rooms: [{ id: 'r1', name: 'Classroom 221', archetype: 'classroom', polygon: [[10, 20], [30, 20], [30, 30], [10, 30]], areaPx: 200 }],
    exportOptions: { building: 'A', floor: 2, floorHeightM: 4 },
  };
}

test('RLE round trip', () => {
  const s = sample(), rle = encodeRle(s.raster, 40, 30);
  assert.deepEqual(rle.runs, [5, 3, 6, 29, 39, 1]);
  assert.deepEqual(decodeRle(rle), s.raster);
});

test('project round trip through JSON keeps everything', () => {
  const s = sample(), json = JSON.stringify(serializeProject(s)), back = parseProject(json);
  assert.equal(JSON.parse(json).schema, SCHEMA); assert.equal(JSON.parse(json).version, VERSION);
  assert.deepEqual(back.walls, [{ ...s.walls[0], origin: 'detected' }]);
  assert.deepEqual(back.rooms, s.rooms);
  assert.deepEqual(back.raster, s.raster);
  assert.deepEqual(back.image, s.image); assert.deepEqual(back.source, s.source);
  assert.equal(back.scale.metresPerPixel, 0.05);
  assert.equal(JSON.parse(json).rooms[0].areaM2, 0.5);
  assert.deepEqual(serializeProject({ ...back, savedAt: 'x' }), serializeProject({ ...s, savedAt: 'x' }), 'second round trip is stable');
});

test('CAD wall provenance survives a round trip', () => {
  const s = sample(); s.walls[0] = { ...s.walls[0], layer: 'A-WALL', role: 'wall', materialSource: 'layer-guess', thicknessSource: 'paired parallel lines', lossModel: 'p2040', layers: [{ name: 'Brick', material: 'brick', thicknessM: 0.1 }] };
  const back = parseProject(JSON.stringify(serializeProject(s)));
  assert.deepEqual(back.walls[0], { ...s.walls[0], origin: 'detected' });
  assert.equal(toDesigner(back).walls[0].lossModel, 'p2040');
});

test('parse rejects wrong schema, newer version and broken walls', () => {
  const ok = serializeProject(sample());
  assert.throws(() => parseProject({ ...ok, schema: 'other' }), /schema/);
  assert.throws(() => parseProject({ ...ok, version: VERSION + 1 }), /newer/);
  assert.throws(() => parseProject({ ...ok, walls: [{ a: [0, 0], b: [1], thicknessPx: 2 }] }), /wall 0/);
  assert.throws(() => parseProject('{not json'), /JSON/);
  assert.equal(parseProject({ ...ok, rooms: [{ ...ok.rooms[0], archetype: 'spaceship' }] }).rooms[0].archetype, 'other');
});

test('page numbers outside a sane range are refused, not shown', () => {
  const ok = serializeProject(sample()), at = (source) => () => parseProject({ ...ok, source: { ...ok.source, ...source } });
  for (const bad of [3e7, 0, -1, 1.5, '9', Infinity]) assert.throws(at({ pageCount: bad }), /pageCount/);
  assert.throws(at({ page: 0 }), /page must/); assert.equal(at({ pageCount: 400, page: 399 })().source.page, 399); assert.equal(at({ pageCount: undefined })().source.pageCount, 1);
});

test('how a drawing was read survives a round trip; nonsense is dropped', () => {
  const cad = { unitM: 0.0254, storey: null, frame: { res: 0.02, x0: 12.5, y1: 40, pad: 24 }, layers: [{ name: 'A-WALL', role: 'wall', include: false, material: 'brick', materialSource: 'user' }] }, ok = serializeProject({ ...sample(), cad });
  assert.deepEqual(parseProject(JSON.stringify(ok)).cad, cad); assert.equal(parseProject(serializeProject(sample())).cad, null);
  for (const bad of [5, { ...cad, unitM: 'x' }, { ...cad, frame: { ...cad.frame, res: 0 } }, { ...cad, frame: null }]) assert.equal(parseProject({ ...ok, cad: bad }).cad, null);
  assert.deepEqual(parseProject({ ...ok, cad: { ...cad, layers: [null, { name: 'X', role: 'moat' }] } }).cad.layers, []);
});

test('designer export converts pixels to metres in the campus box format', () => {
  const d = toDesigner(sample(0.05));
  assert.equal(d.units, 'm');
  // bbox x 10..30, y 20..30 px -> x 0.5 m, z 1.0 m, w 1.0 m, d 0.5 m; floor 2 at 4 m -> y 4, h 4
  assert.deepEqual(d.rooms[0].box, [0.5, 4, 1, 1, 4, 0.5]);
  assert.deepEqual(d.rooms[0].polygon, [[0.5, 1], [1.5, 1], [1.5, 1.5], [0.5, 1.5]]); assert.equal(d.rooms[0].rectangular, true);
  assert.equal(d.rooms[0].name, 'Classroom 221'); assert.equal(d.rooms[0].floor, 2); assert.equal(d.rooms[0].areaM2, 0.5);
  assert.deepEqual(d.walls[0].a, [0, 0.5]); assert.deepEqual(d.walls[0].b, [2, 0.5]); assert.equal(d.walls[0].thicknessM, 0.2);
  assert.match(d.notes[0], /7 px of raster/);
  assert.equal(d.walls[0].lossModel, 'measured'); assert.deepEqual(d.walls[0].lossDb, { '2.4': null, 5: 10.1, 6: null }); assert.equal(d.walls[0].role, 'wall');
});

test('designer export refuses an unscaled plan', () => {
  const s = sample(); s.scale.metresPerPixel = null;
  assert.throws(() => toDesigner(s), /scale/);
});

test('undo keeps at least 50 steps; a new change clears redo', () => {
  const h = createHistory(100);
  let state = 0;
  for (let i = 0; i < 60; i++) { h.record(state); state = i + 1; }
  let steps = 0;
  while (h.canUndo) { state = h.undo(state); steps++; }
  assert.equal(steps, 60); assert.equal(state, 0);
  state = h.redo(state); assert.equal(state, 1);
  h.record(state); state = 99;
  assert.equal(h.canRedo, false);
});

test('materials list covers P.2040 and the measured partitions, default first', () => {
  assert.equal(MATERIALS[0].id, 'drywallPartition');
  assert.match(MATERIALS[0].label, /drywall partition \(measured 10\.1 dB @5 GHz, iBwave 2018\)/);
  assert.ok(MATERIALS.some((m) => m.id === 'concrete') && MATERIALS.some((m) => m.id === 'glass'));
  assert.equal(new Set(MATERIALS.map((m) => m.id)).size, MATERIALS.length);
});

test('history knows whether a file holds the work', () => {
  const h = createHistory(); assert.equal(h.unsaved, false);
  h.record(1); assert.equal(h.unsaved, true); h.saved(); assert.equal(h.unsaved, false); h.undo(2); assert.equal(h.unsaved, true); h.saved(); h.redo(1); assert.equal(h.unsaved, true);
  h.clear(); assert.equal(h.unsaved, true, 'dropping the undo steps saves nothing');
});
