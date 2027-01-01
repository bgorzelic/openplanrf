import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDxf, toMetres, unitSanity, sniffCad, cleanMtext, DxfError } from '../src/dxf.mjs';
import { guessLayer, cadWalls, cadRooms, cadTexts, makeFrame, mainArea, inArea, skippedCurves, noWallsNote, keepRoomEdits, toPx, fromPx } from '../src/cad.mjs';
import { nameRoomsFromText } from '../src/names.mjs';
import { sampleDxf, tinyDxf } from './fixtures-dxf.mjs';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);
const enc = (s) => new TextEncoder().encode(s);

function model() {
  const d = parseDxf(sampleDxf()), prims = toMetres(d, d.unitM);
  const layers = d.layers.map((l) => ({ ...l, ...guessLayer(l.name), include: l.on && !l.frozen, materialSource: 'layer-guess' }));
  return { d, prims, layers };
}

test('header units, layer table and entity counts', () => {
  const { d } = model();
  assert.equal(d.unitM, 0.001); assert.match(d.unitSource, /INSUNITS 4 \(millimetres\)/);
  assert.equal(d.layers.length, 7);
  const flor = d.layers.find((l) => l.name === 'A-FLOR');
  assert.equal(flor.on, false); assert.equal(flor.frozen, true); assert.equal(flor.colour, 8);
  const byLayer = (n) => d.prims.filter((p) => p.layer === n).length;
  assert.equal(byLayer('A-WALL'), 3); assert.equal(byLayer('A-DOOR'), 2, 'arc + nested leaf, both inherit the INSERT layer'); assert.equal(byLayer('A-AREA-IDEN'), 2);
});

test('INSERT expands nested blocks with rotation', () => {
  const { prims } = model();
  const leaf = prims.find((p) => p.layer === 'A-DOOR' && p.kind === 'line');
  // LEAF (0,0)-(900,0) mm, inside DOOR90 inserted at (3000,0) rotated 90 degrees -> (3,0)-(3,0.9) m
  near(leaf.pts[0][0], 3, 1e-9, 'x0'); near(leaf.pts[0][1], 0, 1e-9, 'y0'); near(leaf.pts[1][0], 3, 1e-9, 'x1'); near(leaf.pts[1][1], 0.9, 1e-9, 'y1');
  const arc = prims.find((p) => p.kind === 'arc');
  near(Math.hypot(arc.pts[0][0] - 3, arc.pts[0][1]), 0.9, 1e-9, 'arc radius');
});

test('units fall back to $MEASUREMENT, then to unknown', () => {
  assert.equal(parseDxf(sampleDxf({ insunits: 0 })).unitM, 0.001);
  assert.equal(parseDxf(sampleDxf({ insunits: 6 })).unitM, 1);
  assert.equal(parseDxf(sampleDxf({ insunits: 1 })).unitM, 0.0254);
  const noHeader = sampleDxf().replace(/0\r\nSECTION\r\n2\r\nHEADER[\s\S]*?ENDSEC\r\n/, '');
  assert.equal(parseDxf(noHeader).unitM, null);
});

test('binary DXF and DWG are recognised and refused', () => {
  assert.equal(sniffCad(enc('AutoCAD Binary DXF\r\n\x1a\x00')), 'dxf-binary');
  assert.equal(sniffCad(enc('AC1032\x00\x00')), 'dwg');
  assert.equal(sniffCad(enc(sampleDxf())), 'dxf-ascii');
  assert.throws(() => parseDxf('AutoCAD Binary DXF\r\n'), DxfError);
  assert.throws(() => parseDxf('0\r\nSECTION\r\n2\r\nHEADER\r\n0\r\nENDSEC\r\n0\r\nEOF'), /ENTITIES/);
});

test('layer names map to roles and guessed materials', () => {
  const cases = { 'A-WALL': ['wall', 'drywallPartition'], 'A-WALL-FULL': ['wall', 'drywallPartition'], 'A-WALL-PRHT': ['wall', 'drywallPartition'], 'A-WALL-EXTR': ['wall', 'brick'],
    'A-WALL-EXT': ['wall', 'brick'], 'A-GLAZ': ['window', 'glass'], 'A-WALL-GLAZ': ['window', 'glass'], CURTAINWALL: ['window', 'glass'], 'A-DOOR': ['door', 'wood'],
    'S-COLS': ['column', 'concrete'], 'S-WALL': ['wall', 'concrete'], WALLS: ['wall', 'drywallPartition'], PARTITION: ['wall', 'drywallPartition'], GLASS: ['window', 'glass'],
    'A-AREA': ['room', null], 'A-FLOR': ['other', null], 'A-CLNG': ['other', null], 'A-FLOR-IDEN': ['text', null], '0': ['other', null] };
  for (const [n, [role, mat]] of Object.entries(cases)) { const gl = guessLayer(n); assert.deepEqual([gl.role, gl.material], [role, mat], n); }
});

test('walls: polyline width, paired parallel lines, single lines, glazing and door leaves', () => {
  const { prims, layers } = model(), walls = cadWalls(prims, layers);
  const ext = walls.filter((w) => w.layer === 'A-WALL-EXTR');
  assert.equal(ext.length, 4); for (const w of ext) { near(w.thicknessM, 0.3, 1e-9, 'exterior width'); assert.equal(w.material, 'brick'); assert.equal(w.thicknessSource, 'polyline width'); }
  const paired = walls.filter((w) => w.thicknessSource === 'paired parallel lines');
  assert.equal(paired.length, 1); near(paired[0].thicknessM, 0.1, 1e-9, 'pair thickness'); near(paired[0].a[0], 6, 1e-9, 'centre line x'); near(Math.abs(paired[0].b[1] - paired[0].a[1]), 3.7, 1e-9, 'length');
  const single = walls.filter((w) => w.layer === 'A-WALL' && w.thicknessSource.startsWith('single'));
  assert.equal(single.length, 1, 'old-style POLYLINE becomes one single-line wall'); near(single[0].thicknessM, 0.1, 1e-9, 'default thickness');
  assert.equal(walls.filter((w) => w.role === 'window').length, 1); assert.equal(walls.filter((w) => w.role === 'door').length, 1, 'door leaf; the swing arc is not a wall');
  assert.equal(walls.filter((w) => w.layer === 'A-FLOR').length, 0);
});

test('rooms from area outlines, named from TEXT and MTEXT inside them', () => {
  const { prims, layers } = model(), rooms = cadRooms(prims, layers), texts = cadTexts(prims, layers);
  assert.equal(rooms.length, 2);
  assert.equal(cleanMtext('{\\fArial|b1|i0;Band}\\PRoom 102'), 'Band Room 102');
  const named = nameRoomsFromText(rooms, texts).map((r) => [r?.name, r?.archetype]);
  assert.deepEqual(named, [['Classroom 101', 'classroom'], ['Band Room 102', 'classroom']]);
});

test('metres <-> pixel frame round trip', () => {
  const { prims } = model(), f = makeFrame(prims);
  assert.ok(f.res >= 0.02 && f.width <= 3000);
  const p = toPx(f, [6, 2]), back = fromPx(f, p);
  near(back[0], 6, f.res, 'x'); near(back[1], 2, f.res, 'y');
  assert.ok(toPx(f, [0, 4])[1] < toPx(f, [0, 0])[1], 'y flips: CAD up is image up');
});

test('unit sanity: flags a drawing that is implausibly small or large in metres', () => {
  const prims = [{ pts: [[0, 0], [40000, 25000]] }];
  assert.equal(unitSanity(prims, 0.001), null); // a 40 m building drawn in mm
  assert.match(unitSanity(prims, 0.0001) ?? '', /only/);
  assert.match(unitSanity(prims, 1) ?? '', /check the units/);
  assert.equal(unitSanity([], 1), null);
});

const wallLine = (x1, y1, x2, y2, ...more) => [0, 'LINE', 8, 'A-WALL', 10, x1, 20, y1, 11, x2, 21, y2, ...more];
const WALL = [{ name: 'A-WALL', role: 'wall', include: true }];

test('a drawing with 150,000 points does not run out of stack', () => {
  const prims = Array.from({ length: 75000 }, (_, i) => ({ pts: [[i % 300, 0], [i % 300, 200]] }));
  assert.equal(unitSanity(prims, 0.1), null);
});

test('US survey feet are feet, not inches', () => {
  const d = parseDxf(tinyDxf(wallLine(0, 0, 500, 0), { insunits: 21 }));
  near(d.unitM * 500, 152.4003, 1e-3, '500 ft'); assert.match(d.unitSource, /US survey feet/);
});

test('what is not read is counted and named, with its layer', () => {
  const d = parseDxf(tinyDxf([...wallLine(0, 0, 5000, 0), 0, 'MLINE', 8, 'A-WALL', 0, 'MLINE', 8, 'A-WALL', 0, 'SPLINE', 8, 'S-WALL', 0, 'ELLIPSE', 8, '0', 0, 'VIEWPORT', 8, '0',
    0, 'INSERT', 8, 'A-AREA-IDEN', 66, 1, 2, 'TAG', 10, 0, 20, 0, 0, 'ATTRIB', 8, 'A-AREA-IDEN', 1, 'Room 7', 0, 'SEQEND']));
  const note = d.warnings.find((w) => w.startsWith('Not read'));
  for (const part of ['2 MLINE on A-WALL', '1 SPLINE on S-WALL', '1 ELLIPSE on 0', '1 ATTRIB']) assert.ok(note?.includes(part), `${part} in: ${note}`);
  assert.ok(!note.includes('VIEWPORT')); assert.deepEqual(parseDxf(sampleDxf()).warnings, []);
});

test('arcs on a wall layer are named; door swings are not', () => {
  const { prims, layers } = model(); assert.equal(skippedCurves(prims, layers), null);
  assert.match(skippedCurves([...prims, { kind: 'arc', layer: 'A-WALL', pts: [[0, 0], [1, 1]] }], layers), /1 curve on A-WALL/);
});

test('a file that stops early says so', () => {
  const warned = (s) => parseDxf(s).warnings.some((w) => /stops early/.test(w));
  assert.equal(warned(tinyDxf(wallLine(0, 0, 5000, 0), { eof: false })), true); assert.equal(warned(tinyDxf(wallLine(0, 0, 5000, 0))), false);
});

test('a block mirrored with a negative x scale is mirrored, not turned', () => {
  const d = parseDxf(tinyDxf([0, 'INSERT', 8, 'A-WALL', 2, 'B', 10, 0, 20, 0, 41, -1], { blocks: [0, 'BLOCK', 2, 'B', 10, 0, 20, 0, ...wallLine(0, 0, 1000, 500), 0, 'ENDBLK'] }));
  assert.deepEqual(d.prims[0].pts.map((p) => p.map(Math.round)), [[0, 0], [-1000, 500]]);
});

test('parts seen from behind (extrusion 0, 0, -1) land on the right side', () => {
  const back = [210, 0, 220, 0, 230, -1], blocks = [0, 'BLOCK', 2, 'B', 10, 0, 20, 0, ...wallLine(0, 0, 1000, 500), 0, 'ENDBLK'], pts = (e) => parseDxf(tinyDxf(e, { blocks })).prims[0].pts.map((p) => p.map((v) => Math.round(v) + 0));
  assert.deepEqual(pts([0, 'LWPOLYLINE', 8, 'A-WALL', 90, 2, 70, 0, 10, 100, 20, 0, 10, 900, 20, 50, ...back]), [[-100, 0], [-900, 50]]);
  assert.deepEqual(pts([0, 'INSERT', 8, 'A-WALL', 2, 'B', 10, 200, 20, 0, ...back]), [[-200, 0], [-1200, 500]]);
  assert.deepEqual(pts(wallLine(100, 0, 900, 50, ...back)), [[100, 0], [900, 50]], 'a LINE is in world coordinates whatever its extrusion');
});

test('a wall drawn with a width keeps its thickness in a scaled block', () => {
  const d = parseDxf(tinyDxf([0, 'INSERT', 8, 'A-WALL', 2, 'B', 10, 0, 20, 0, 41, 1000, 42, 1000], { blocks: [0, 'BLOCK', 2, 'B', 10, 0, 20, 0, 0, 'LWPOLYLINE', 8, 'A-WALL', 90, 2, 70, 0, 43, 0.2, 10, 0, 20, 0, 10, 5, 20, 0, 0, 'ENDBLK'] }));
  near(cadWalls(toMetres(d, d.unitM), WALL)[0].thicknessM, 0.2, 1e-9, 'thickness in m');
});

test('the printed sheet is not part of the building, unless it is all there is', () => {
  const border = wallLine(0, 0, 420, 0, 67, 1), d = parseDxf(tinyDxf([...wallLine(0, 0, 5000, 0), ...border]));
  assert.equal(d.prims.length, 1); assert.match(d.warnings.join(), /1 item of the printed sheet/); assert.equal(parseDxf(tinyDxf(border)).prims.length, 1);
});

test('one point far away does not shrink the plan; a building in several parts stays whole', () => {
  const at = (x, n = 12) => Array.from({ length: n }, (_, i) => ({ kind: 'line', layer: 'A-WALL', pts: [[x + i * 3, 5e6], [x + i * 3, 5e6 + 20]] })), far = { kind: 'line', layer: 'DEFPOINTS', pts: [[0, 0], [0, 1]] };
  const keep = (prims) => inArea(prims, mainArea(prims, WALL));
  assert.ok(makeFrame([...at(4e5), far]).res > 1000, 'the whole extent: 1 px is over a kilometre');
  assert.equal(keep([...at(4e5), far]).length, 12); assert.equal(makeFrame(keep([...at(4e5), far])).res, 0.02);
  assert.equal(keep([...at(4e5), { ...far, layer: 'A-WALL' }]).length, 12, 'also when the point is on the wall layer');
  assert.equal(keep([...at(4e5), ...at(4e5 + 2000)]).length, 24, 'two halves of a campus, 2 km apart');
  const mm = at(4e5).map((p) => ({ ...p, pts: p.pts.map(([x, y]) => [x * 1000, y * 1000]) })); assert.equal(keep(mm).length, 12, 'millimetres read as metres');
});

test('rebuilt rooms keep typed names and chosen types, not the names a drawing gave', () => {
  const box = (x) => [[x, 0], [x + 10, 0], [x + 10, 10], [x, 10]], L = [[30, 0], [60, 0], [60, 4], [34, 4], [34, 30], [30, 30]];
  const old = [{ name: 'Band', nameSource: 'user', archetype: 'auditorium', polygon: box(0) }, { name: 'From text', nameSource: 'cad-text', archetype: 'other', polygon: box(10) }, { name: 'Corridor', nameSource: 'user', archetype: 'corridor', polygon: L }];
  const now = [box(0.5), box(10), L, box(90)].map((polygon, i) => ({ name: `Room ${i + 1}`, archetype: 'other', polygon }));
  assert.deepEqual(keepRoomEdits(now, old).map((r) => [r.name, r.archetype]), [['Band', 'auditorium'], ['Room 2', 'other'], ['Corridor', 'corridor'], ['Room 4', 'other']]);
});

test('no walls found: each kind of file gets a next step', () => {
  assert.match(noWallsNote('dxf'), /No walls were found.*role of the layer/); assert.match(noWallsNote('ifc'), /another storey/); assert.match(noWallsNote('pdf'), /ink threshold/);
});
