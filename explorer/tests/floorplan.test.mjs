import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectFloorPlan, referenceScale } from '../src/floorplan.js';
import { createImportedProject, emptyStore, upsertProject, writeStore, readStore, saveProjectForOpen } from '../src/projects.js';
import { attachWalls, pathGeometry, pointInRoom, rfReport, DEFAULT_RF } from '../../engine/src/rf.mjs';
import { ASSUMPTIONS, DEFAULT_HM } from '../src/heatmap.js';

// Synthetic plan only: a white page with a dark outer box and one dividing wall.
const blank = (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(255) });
function rect(img, x, y, w, h, v = 40) {
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
    const p = (j * img.width + i) * 4;
    img.data[p] = img.data[p + 1] = img.data[p + 2] = v;
  }
}
function twoRooms() {
  const img = blank(400, 240);
  rect(img, 40, 40, 300, 4); rect(img, 40, 196, 300, 4);
  rect(img, 40, 40, 4, 160); rect(img, 336, 40, 4, 160); rect(img, 188, 40, 4, 160);
  return img;
}
const storage = () => {
  const values = new Map();
  return { getItem: (k) => values.get(k) ?? null, setItem: (k, v) => values.set(k, String(v)), removeItem: (k) => values.delete(k) };
};

test('reference scale accepts metres and feet and rejects unusable references', () => {
  assert.equal(referenceScale([[10, 10], [110, 10]], 10), 0.1);
  assert.ok(Math.abs(referenceScale([[10, 10], [110, 10]], 10, 'ft') - 0.03048) < 1e-12);
  assert.throws(() => referenceScale([[10, 10], [110, 10]], 0), /positive distance/);
  assert.throws(() => referenceScale([[10, 10], [110, 10]], NaN), /positive distance/);
  assert.throws(() => referenceScale([[10, 10], [12, 10]], 10), /too close/);
  assert.throws(() => referenceScale([], 10), /two points/);
});

test('synthetic raster detection returns plain metre-scaled rooms, walls and warnings', () => {
  const design = detectFloorPlan(twoRooms(), { metresPerPixel: 0.05, sourceName: 'synthetic.png' });
  assert.equal(design.rooms.length, 2);
  assert.ok(design.walls.length >= 5);
  assert.equal(design.stats.rooms, 2);
  assert.ok(design.rooms.every((r) => r.polygon.length >= 4 && r.areaM2 > 0));
  assert.ok(design.notes.some((n) => /drywall-partition assumption/.test(n)));
  assert.deepEqual(JSON.parse(JSON.stringify(design)), design, 'no image buffers or typed arrays leak into the stored design');
});

test('failed detection explains the problem instead of creating an empty project', () => {
  assert.throws(() => detectFloorPlan(blank(400, 240), { metresPerPixel: 0.05 }), /No vector walls/);
  const open = blank(400, 240); rect(open, 40, 40, 300, 4);
  assert.throws(() => detectFloorPlan(open, { metresPerPixel: 0.05 }), /No enclosed rooms/);
  for (const scale of [0, -1, NaN, undefined]) assert.throws(() => detectFloorPlan(twoRooms(), { metresPerPixel: scale }), /positive scale/);
});

test('raster omissions and material assumptions remain visible after reopening', () => {
  const img = twoRooms();
  for (let i = 0; i <= 50; i++) rect(img, 60 + i, 60 + i, 1, 1); // synthetic diagonal ink left as raster
  const design = detectFloorPlan(img, { metresPerPixel: 0.05, params: { vectorizeDiagonals: false } });
  assert.ok(design.stats.residualPx > 0);
  assert.ok(design.notes.some((n) => /raster.*not exported/.test(n)));
  const project = createImportedProject({ name: 'Raster warning', design });
  const st = storage(); writeStore(st, upsertProject(emptyStore(), project));
  const reopened = readStore(st).projects[0];
  const assumptions = ASSUMPTIONS(DEFAULT_RF, DEFAULT_HM, reopened.model).join(' ');
  assert.match(assumptions, /Imported plan: .*raster.*not exported/);
  assert.match(assumptions, /Imported plan: .*drywall-partition assumption/);
});

test('an imported project keeps polygons and scoped walls, places APs inside, and survives storage', () => {
  const design = detectFloorPlan(twoRooms(), { metresPerPixel: 0.05, sourceName: 'synthetic.png' });
  const project = createImportedProject({ name: 'Synthetic import', design, now: 1000, id: 'p-import' });
  assert.equal(project.scenario, 'import');
  assert.equal(project.model.rooms.length, 2);
  assert.ok(project.model.rooms.every((r) => r.polygon && pointInRoom(r, r.box[0] + 1, r.box[2] + 1)));
  assert.ok(project.model.walls.length > 0);
  assert.ok(project.model.walls.every((w) => w.campus === 'N' && w.building === 'A' && w.floor === 1));
  assert.equal(project.model.import.source.metresPerPixel, 0.05);
  assert.ok(project.model.import.notes.length > 0);

  const aps = project.model.devices.filter((d) => d.type === 'ap');
  assert.equal(aps.length, 2);
  for (const ap of aps) {
    const room = project.model.rooms.find((r) => r.name === ap.room);
    assert.ok(room && pointInRoom(room, ap.pos[0], ap.pos[2]), `${ap.id} is inside its detected polygon`);
  }
  attachWalls(project.model);
  const geometry = pathGeometry(aps[0], aps[1], project.model.rooms);
  assert.ok(geometry.segs.length > 0, 'the RF path uses the imported wall segments');

  const st = storage(), store = upsertProject(emptyStore(), project);
  writeStore(st, store);
  assert.deepEqual(readStore(st).projects[0], project);
});

test('a concave imported polygon survives AP placement and the RF client-point path', () => {
  const polygon = [[0, 0], [8, 0], [8, 3], [4, 3], [4, 6], [0, 6]];
  const design = {
    schema: 'openplan-wlan/designer-rooms', version: 1, units: 'm', floorHeightM: 4,
    source: { name: 'synthetic-l', metresPerPixel: 0.1 }, notes: [],
    rooms: [{ campus: 'N', building: 'A', floor: 1, name: 'L room', archetype: 'other', box: [0, 0, 0, 8, 4, 6], polygon, rectangular: false, areaM2: 36 }],
    walls: [{ id: 'w1', a: [4, 3], b: [8, 3], thicknessM: 0.1, material: 'drywallPartition', lossDb: { '2.4': 5.4, 5: 10.1, 6: 11.7 } }],
  };
  const project = createImportedProject({ name: 'L import', design });
  const ap = project.model.devices.find((d) => d.type === 'ap'), room = project.model.rooms[0];
  assert.deepEqual(room.polygon, polygon);
  assert.ok(ap && pointInRoom(room, ap.pos[0], ap.pos[2]));
  assert.equal(pointInRoom(room, 6, 5), false, 'the notch is not part of the room');
  const report = rfReport(project.model);
  assert.equal(report.rows.length, 1);
  assert.ok(Number.isFinite(report.rows[0].signalDbm) && Number.isFinite(report.rows[0].edgeDbm));
});

test('project creation reports denied durable storage instead of reloading into a lost project', () => {
  const design = detectFloorPlan(twoRooms(), { metresPerPixel: 0.05 });
  const project = createImportedProject({ name: 'Cannot persist', design });
  const denied = { getItem: () => null, setItem: () => { throw new Error('denied'); }, removeItem: () => {} };
  assert.throws(() => saveProjectForOpen(denied, emptyStore(), project), /could not be saved in browser storage/);
});

// A synthetic scanned sheet, 40 px to the metre: a double border with a title block, a hatched 0.5 m outside wall with windows and one door, a solid
// partition with a doorway, and thin lines that are not walls: dimensions outside and right across the rooms, floor tiles, steps.
function scannedSheet() {
  const img = blank(1200, 900), box = (x, y, w, h, t) => { rect(img, x, y, w, t); rect(img, x, y + h - t, w, t); rect(img, x, y, t, h); rect(img, x + w - t, y, t, h); };
  box(20, 20, 1160, 860, 2); box(30, 30, 1140, 840, 6); rect(img, 30, 790, 1140, 4); rect(img, 400, 790, 4, 80); rect(img, 900, 790, 4, 80);
  const hatched = (x, y, w, h) => { box(x, y, w, h, 2); for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if ((i + j) % 7 < 2) rect(img, i, j, 1, 1); };
  const [X, Y, W, H] = [250, 200, 600, 440], T = 20;
  for (const [y, gaps] of [[Y, [[350, 410], [650, 710]]], [Y + H - T, [[520, 580]]]]) { let x = X; for (const [a, b] of [...gaps, [X + W, 0]]) { hatched(x, y, a - x, T); x = b; } }
  hatched(X, Y, T, H); hatched(X + W - T, Y, T, H);
  for (const x of [350, 650]) { rect(img, x, Y + 8, 60, 2); rect(img, x, Y + 13, 60, 2); }
  rect(img, 560, Y, 6, 180); rect(img, 560, Y + 220, 6, H - 220);
  rect(img, X, 150, W, 2); rect(img, X, 140, 2, 20); rect(img, X + W - 2, 140, 2, 20); rect(img, X, 420, W, 2); rect(img, 400, Y, 2, H);
  for (let k = 0; k < 9; k++) rect(img, 600, 460 + 16 * k, 200, 2);
  return img;
}
test('a scanned sheet is read as its building: no border, title block, dimension lines or floor patterns', () => {
  const d = detectFloorPlan(scannedSheet(), { metresPerPixel: 1 / 40, sourceName: 'synthetic-sheet.png' }), areas = d.rooms.map((r) => r.areaM2).sort((a, b) => a - b);
  assert.equal(d.rooms.length, 2, `rooms ${areas}`);
  assert.ok(Math.abs(areas[0] - 66) < 4 && Math.abs(areas[1] - 72.5) < 4, `areas ${areas}`);
  for (const w of d.walls) for (const [x, z] of [w.a, w.b]) assert.ok(x > 5.7 && x < 21.8 && z > 4.5 && z < 16.5, `wall outside the building: ${JSON.stringify(w)}`);
  assert.ok(d.walls.length <= 12, `${d.walls.length} walls`);
  assert.ok(d.notes.some((n) => /sheet border.*left out/.test(n)));
});
