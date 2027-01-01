// Project file (schema openplan-wlan/plan-import v1) and the designer export. Documented in ../SCHEMA.md. Pure, no DOM.
import { polygonBBox, polygonArea } from './detect.mjs';
import { DEFAULT_MATERIAL } from './materials-list.mjs';
import { wallLoss } from './attenuation.mjs';

// Optional per-wall fields (CAD/IFC provenance and loss choice) carried through save and load unchanged.
const WALL_EXTRAS = ['layer', 'role', 'materialSource', 'thicknessSource', 'lossModel', 'layers', 'ifcType', 'name'];
const extras = (w) => Object.fromEntries(WALL_EXTRAS.filter((k) => w[k] !== undefined && w[k] !== null).map((k) => [k, JSON.parse(JSON.stringify(w[k]))]));

export const SCHEMA = 'openplan-wlan/plan-import';
export const VERSION = 1;
export const DESIGNER_SCHEMA = 'openplan-wlan/designer-rooms';
export const ARCHETYPES = ['classroom', 'auditorium', 'gym', 'cafeteria', 'library', 'office', 'corridor', 'storage', 'other'];
export const FT = 0.3048;

// Run-length encoding of a mask, row by row: flat [y, x, length, ...].
export function encodeRle(mask, width, height) {
  const runs = [];
  for (let y = 0; y < height; y++) {
    let x = 0;
    while (x < width) {
      if (!mask[y * width + x]) { x++; continue; }
      const s = x;
      while (x < width && mask[y * width + x]) x++;
      runs.push(y, s, x - s);
    }
  }
  return { encoding: 'rle-rows-v1', width, height, runs };
}
export function decodeRle(rle) {
  if (!rle || rle.encoding !== 'rle-rows-v1') throw new Error('rasterWalls: unsupported encoding');
  const { width, height, runs } = rle, m = new Uint8Array(width * height);
  if (runs.length % 3) throw new Error('rasterWalls: runs length is not a multiple of 3');
  for (let i = 0; i < runs.length; i += 3) {
    const [y, x, n] = [runs[i], runs[i + 1], runs[i + 2]];
    if (y < 0 || y >= height || x < 0 || x + n > width) throw new Error('rasterWalls: run outside the image');
    m.fill(1, y * width + x, y * width + x + n);
  }
  return m;
}

const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;
const isPt = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
const fail = (msg) => { throw new Error(`Project file: ${msg}`); };

// The page list on screen has one entry per page, so a number from a damaged or hostile file must not decide its length.
const MAX_PAGES = 10000;
const pageNumber = (v, name) => { const n = v ?? 1; if (!Number.isInteger(n) || n < 1 || n > MAX_PAGES) fail(`source.${name} must be a whole number from 1 to ${MAX_PAGES}`); return n; };

export const roomAreaM2 = (room, mpp) => (mpp ? room.areaPx * mpp * mpp : null);

// state: {source, image:{width,height,rotation,crop,dataUrl}, scale:{metresPerPixel,points,distance,unit}, detection, walls, raster, rooms, exportOptions}
export function serializeProject(s) {
  const mpp = s.scale?.metresPerPixel ?? null;
  return {
    schema: SCHEMA,
    version: VERSION,
    savedAt: s.savedAt ?? new Date().toISOString(),
    source: { name: s.source?.name ?? null, kind: s.source?.kind ?? null, page: s.source?.page ?? 1, pageCount: s.source?.pageCount ?? 1, dpi: s.source?.dpi ?? null },
    image: { width: s.image.width, height: s.image.height, rotation: s.image.rotation ?? 0, crop: s.image.crop ?? null, dataUrl: s.image.dataUrl ?? null },
    scale: { metresPerPixel: mpp, points: s.scale?.points ?? null, distance: s.scale?.distance ?? null, unit: s.scale?.unit ?? 'm' },
    detection: { ...(s.detection ?? {}) },
    walls: s.walls.map((w) => ({ id: w.id, a: w.a.slice(), b: w.b.slice(), thicknessPx: w.thicknessPx, material: w.material, origin: w.origin ?? 'detected', ...extras(w) })),
    rasterWalls: s.raster ? encodeRle(s.raster, s.image.width, s.image.height) : null,
    rooms: s.rooms.map((r) => ({ id: r.id, name: r.name, archetype: r.archetype, polygon: r.polygon.map((p) => p.slice()), areaPx: r.areaPx, areaM2: mpp ? round(roomAreaM2(r, mpp), 2) : null, ...(r.nameSource ? { nameSource: r.nameSource } : {}) })),
    textLayer: s.textLayer ? s.textLayer.map((t) => ({ str: t.str, x: round(t.x, 1), y: round(t.y, 1) })) : null,
    exportOptions: { campus: 'N', building: 'A', floor: 1, floorHeightM: 4, ...(s.exportOptions ?? {}) },
    ...(s.cad ? { cad: s.cad } : {}),
  };
}

// How a drawing was read: {unitM, storey, frame, layers}. Only what re-opening the drawing needs; null when it is missing or makes no sense (the drawing is then read afresh).
const LAYER_ROLES = ['wall', 'window', 'door', 'room', 'column', 'text', 'other'];
function parseCad(c) {
  const f = c?.frame;
  if (!(c?.unitM > 0) || !f || !(f.res > 0) || ![f.x0, f.y1, f.pad].every(Number.isFinite)) return null;
  const layers = (Array.isArray(c.layers) ? c.layers : []).filter((l) => l && typeof l.name === 'string' && LAYER_ROLES.includes(l.role));
  return { unitM: c.unitM, storey: Number.isInteger(c.storey) && c.storey >= 0 ? c.storey : null, frame: { res: f.res, x0: f.x0, y1: f.y1, pad: f.pad },
    layers: layers.map((l) => ({ name: l.name, role: l.role, include: l.include !== false, material: typeof l.material === 'string' ? l.material : null, materialSource: typeof l.materialSource === 'string' ? l.materialSource : null })) };
}

export function parseProject(input) {
  let o;
  try { o = typeof input === 'string' ? JSON.parse(input) : input; } catch (e) { fail(`not valid JSON (${e.message})`); }
  if (!o || typeof o !== 'object') fail('not an object');
  if (o.schema !== SCHEMA) fail(`schema is "${o.schema}", expected "${SCHEMA}"`);
  if (!Number.isInteger(o.version) || o.version < 1) fail('missing version');
  if (o.version > VERSION) fail(`version ${o.version} is newer than this importer (v${VERSION})`);
  const { width, height } = o.image ?? {};
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) fail('image width/height must be positive integers');
  const mpp = o.scale?.metresPerPixel ?? null;
  if (mpp !== null && !(Number.isFinite(mpp) && mpp > 0)) fail('scale.metresPerPixel must be a positive number or null');
  if (!Array.isArray(o.walls)) fail('walls must be an array');
  const walls = o.walls.map((w, i) => {
    if (!isPt(w.a) || !isPt(w.b)) fail(`wall ${i}: a and b must be [x, y]`);
    if (!(w.thicknessPx > 0)) fail(`wall ${i}: thicknessPx must be > 0`);
    return { id: String(w.id ?? `w${i + 1}`), a: w.a.slice(), b: w.b.slice(), thicknessPx: w.thicknessPx, material: typeof w.material === 'string' ? w.material : DEFAULT_MATERIAL, origin: w.origin ?? 'detected', ...extras(w) };
  });
  if (!Array.isArray(o.rooms)) fail('rooms must be an array');
  const rooms = o.rooms.map((r, i) => {
    if (!Array.isArray(r.polygon) || r.polygon.length < 3 || !r.polygon.every(isPt)) fail(`room ${i}: polygon needs at least 3 [x, y] points`);
    if (!(r.areaPx >= 0)) fail(`room ${i}: areaPx must be >= 0`);
    const room = { id: String(r.id ?? `r${i + 1}`), name: String(r.name ?? ''), archetype: ARCHETYPES.includes(r.archetype) ? r.archetype : 'other', polygon: r.polygon.map((p) => p.slice()), areaPx: r.areaPx };
    if (typeof r.nameSource === 'string') room.nameSource = r.nameSource;
    return room;
  });
  let raster = null;
  if (o.rasterWalls) {
    if (o.rasterWalls.width !== width || o.rasterWalls.height !== height) fail('rasterWalls size does not match the image');
    raster = decodeRle(o.rasterWalls);
  }
  return {
    savedAt: o.savedAt ?? null,
    source: { name: o.source?.name ?? null, kind: o.source?.kind ?? null, page: pageNumber(o.source?.page, 'page'), pageCount: pageNumber(o.source?.pageCount, 'pageCount'), dpi: o.source?.dpi ?? null },
    image: { width, height, rotation: o.image.rotation ?? 0, crop: o.image.crop ?? null, dataUrl: o.image.dataUrl ?? null },
    scale: {
      metresPerPixel: mpp,
      points: Array.isArray(o.scale?.points) && o.scale.points.length === 2 && o.scale.points.every(isPt) ? o.scale.points.map((p) => p.slice()) : null,
      distance: Number.isFinite(o.scale?.distance) ? o.scale.distance : null,
      unit: o.scale?.unit === 'ft' ? 'ft' : 'm',
    },
    detection: { ...(o.detection ?? {}) },
    walls, raster, rooms,
    textLayer: Array.isArray(o.textLayer) ? o.textLayer.filter((t) => t && typeof t.str === 'string' && Number.isFinite(t.x) && Number.isFinite(t.y)).map((t) => ({ str: t.str, x: t.x, y: t.y })) : null,
    exportOptions: { campus: 'N', building: 'A', floor: 1, floorHeightM: 4, ...(o.exportOptions ?? {}) },
    cad: parseCad(o.cad),
  };
}

// Designer export in metres, matching the campus model rooms (explorer/model.json):
// box = [x, y, z, w, h, d] with y up: plan x -> x, plan y -> z, y = (floor - 1) * floorHeightM, h = floorHeightM.
export function toDesigner(s, opts = {}) {
  const mpp = s.scale?.metresPerPixel;
  if (!mpp) throw new Error('Set a scale before exporting to the designer: the designer works in metres.');
  const o = { campus: 'N', building: 'A', floor: 1, floorHeightM: 4, ...(s.exportOptions ?? {}), ...opts };
  const y = round((o.floor - 1) * o.floorHeightM), m = (v) => round(v * mpp);
  let rasterPx = 0;
  if (s.raster) for (let i = 0; i < s.raster.length; i++) rasterPx += s.raster[i];
  return {
    schema: DESIGNER_SCHEMA,
    version: 1,
    units: 'm',
    source: { name: s.source?.name ?? null, page: s.source?.page ?? 1, metresPerPixel: mpp,
      // CAD drawings: model x = cadX - x0 + padPx * metresPerPixel; model z = y1 - cadY + padPx * metresPerPixel (CAD y is up, plan z is down).
      ...(s.cadFrame ? { cadFrame: { x0: round(s.cadFrame.x0, 4), y1: round(s.cadFrame.y1, 4), padM: round(s.cadFrame.padPx * mpp, 4) } } : {}) },
    floorHeightM: o.floorHeightM,
    rooms: s.rooms.map((r) => {
      const [x0, y0, x1, y1] = polygonBBox(r.polygon);
      return {
        campus: o.campus, building: o.building, floor: o.floor, name: r.name || r.id, archetype: r.archetype,
        box: [m(x0), y, m(y0), m(x1 - x0), round(o.floorHeightM), m(y1 - y0)],
        // True outline in metres [x, z] (the box is kept for campus-3d); rectangular = the outline fills its box.
        polygon: r.polygon.map(([x, z]) => [m(x), m(z)]),
        rectangular: r.polygon.length === 4 && polygonArea(r.polygon) >= 0.98 * (x1 - x0) * (y1 - y0),
        areaM2: round(r.areaPx * mpp * mpp),
      };
    }),
    walls: s.walls.map((w) => {
      const L = wallLoss({ ...w, thicknessM: w.thicknessPx * mpp });
      return { id: w.id, a: [m(w.a[0]), m(w.a[1])], b: [m(w.b[0]), m(w.b[1])], thicknessM: m(w.thicknessPx), material: w.material, role: w.role ?? 'wall',
        lossModel: L.model, lossDb: L.chosen ? { '2.4': L.chosen[2.4], 5: L.chosen[5], 6: L.chosen[6] } : null,
        ...(w.layer ? { layer: w.layer } : {}), ...(w.layers?.length ? { layers: w.layers } : {}) };
    }),
    notes: rasterPx ? [`${rasterPx} px of raster (non-orthogonal) walls are not exported; draw them as vector walls to include them.`] : [],
  };
}
