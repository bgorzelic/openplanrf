// The importer's own steps for a drawing and for a picture, without the screen (importer/src/app.js: buildFromCad, and detect then name).
import { parseDxf, toMetres } from '../../importer/src/dxf.mjs';
import { guessLayer, cadWalls, cadRooms, cadTexts, makeFrame, mainArea, inArea, toPx } from '../../importer/src/cad.mjs';
import { polygonArea, defaultParams } from '../../importer/src/detect.mjs';
import { nameRoomsFromText } from '../../importer/src/names.mjs';
import { DEFAULT_MATERIAL } from '../../importer/src/materials-list.mjs';

// Today's code. make-saved.mjs passes a release's own modules instead, so that an old file never contains today's work.
const TODAY = { parseDxf, toMetres, guessLayer, cadWalls, cadRooms, cadTexts, makeFrame, mainArea, inArea, toPx, polygonArea, defaultParams, nameRoomsFromText, DEFAULT_MATERIAL };

export function importDrawing(dxf, name = 'two-rooms.dxf', code = TODAY) {
  const { parseDxf, toMetres, guessLayer, cadWalls, cadRooms, cadTexts, makeFrame, mainArea, inArea, toPx, polygonArea, defaultParams, nameRoomsFromText, DEFAULT_MATERIAL } = code;
  const d = parseDxf(dxf), every = toMetres(d, d.unitM), layers = d.layers.map((l) => ({ ...l, ...guessLayer(l.name), include: l.on && !l.frozen }));
  const prims = inArea ? inArea(every, mainArea(every, layers)) : every; // v0.2.0 and older framed the whole drawing
  const f = makeFrame(prims), at = (p) => toPx(f, p);
  const rooms = cadRooms(prims, layers).map((r, i) => { const polygon = r.polygon.map(at); return { id: `r${i + 1}`, name: `Room ${i + 1}`, archetype: 'other', polygon, areaPx: Math.round(polygonArea(polygon)) }; });
  const textLayer = cadTexts(prims, layers).map((t) => { const [x, y] = at([t.x, t.y]); return { str: t.str, x, y }; });
  nameRoomsFromText(rooms, textLayer).forEach((n, i) => { if (n) Object.assign(rooms[i], { name: n.name, archetype: n.archetype ?? 'other', nameSource: 'cad-text' }); });
  return {
    source: { name, kind: 'dxf', page: 1, pageCount: 1, dpi: 100 }, image: { width: f.width, height: f.height, rotation: 0, crop: null, dataUrl: null },
    scale: { metresPerPixel: f.res, points: null, distance: null, unit: 'm' }, detection: defaultParams(100), raster: null, textLayer,
    walls: cadWalls(prims, layers).map((w, i) => ({ id: `w${i + 1}`, a: at(w.a), b: at(w.b), thicknessPx: Math.max(w.thicknessM / f.res, 0.5), material: w.material ?? DEFAULT_MATERIAL, origin: 'cad', layer: w.layer, role: w.role })),
    rooms, exportOptions: { campus: 'N', building: 'A', floor: 1, floorHeightM: 4 }, cadFrame: { x0: f.x0, y1: f.y1, padPx: f.pad },
  };
}

// A floor of a design drawn as a black-on-white picture, the way a scanned plan arrives. Doors are gaps in the walls.
export function drawFloor(model, { pxPerM = 20, pad = 40, floor = 1 } = {}) {
  const rooms = model.rooms.filter((r) => r.floor === floor), walls = model.walls.filter((w) => w.floor === floor), doors = (model.doors ?? []).filter((d) => d.floor === floor);
  const x0 = Math.min(...rooms.map((r) => r.box[0])), z0 = Math.min(...rooms.map((r) => r.box[2])), x1 = Math.max(...rooms.map((r) => r.box[0] + r.box[3])), z1 = Math.max(...rooms.map((r) => r.box[2] + r.box[5]));
  const width = Math.round((x1 - x0) * pxPerM) + 2 * pad, height = Math.round((z1 - z0) * pxPerM) + 2 * pad, data = new Uint8ClampedArray(width * height * 4).fill(255);
  const fill = ({ a, b }, half, v) => {
    const [l, r] = [a[0], b[0]].sort((p, q) => p - q).map((x) => (x - x0) * pxPerM + pad), [t, u] = [a[1], b[1]].sort((p, q) => p - q).map((z) => (z - z0) * pxPerM + pad);
    for (let y = Math.round(t - half); y < Math.round(u + half); y++) for (let x = Math.round(l - half); x < Math.round(r + half); x++) data.fill(v, (y * width + x) * 4, (y * width + x) * 4 + 3);
  };
  for (const w of walls) fill(w, 2, 40);
  for (const d of doors) { const cut = 3 / pxPerM, [dx, dz] = Math.abs(d.a[1] - d.b[1]) < 0.01 ? [0, cut] : [cut, 0], lo = (k) => Math.min(d.a[k], d.b[k]), hi = (k) => Math.max(d.a[k], d.b[k]); fill({ a: [lo(0) - dx, lo(1) - dz], b: [hi(0) + dx, hi(1) + dz] }, 0, 255); }
  return { width, height, data, metresPerPixel: 1 / pxPerM };
}
