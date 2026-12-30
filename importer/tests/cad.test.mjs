import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDxf, toMetres, unitSanity, sniffCad, cleanMtext, DxfError } from '../src/dxf.mjs';
import { guessLayer, cadWalls, cadRooms, cadTexts, makeFrame, toPx, fromPx } from '../src/cad.mjs';
import { nameRoomsFromText } from '../src/names.mjs';
import { sampleDxf } from './fixtures-dxf.mjs';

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
