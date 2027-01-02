// Review bridge between the offline Importer's vector exports and Explorer projects.
// Only metre geometry is persisted. No floor-plan image, PDF or raw CAD file is retained.
import { ARCHETYPES, SCHEMA, DESIGNER_SCHEMA, parseProject } from '../../../importer/src/project.mjs';
import { polygonArea, polygonBBox } from '../../../importer/src/detect.mjs';
import { MATERIALS as choices, DEFAULT_MATERIAL, isKnownMaterial } from '../../../importer/src/materials-list.mjs';
import { wallLoss } from '../../../importer/src/attenuation.mjs';
import { P2040 } from '../../../engine/src/materials.mjs';
import { attachWalls } from '../../../engine/src/rf.mjs';
import { buildModel, scenarioPlan, newId } from '../../../explorer/src/projects.js';

// Conductive metal slabs overflow the current loss model at ordinary wall thicknesses.
export const MATERIALS = choices.filter(m => m.id !== 'metal');
const floor = { campus: 'N', building: 'A', floor: 1 };
const copy = o => JSON.parse(JSON.stringify(o));
const requireField = (ok, msg) => { if (!ok) throw new Error(msg); };
const label = (v, fallback = '') => typeof v === 'string' && v.trim() ? v.trim().slice(0, 160) : fallback;
function thickness(t) {
  requireField(Number.isFinite(t) && t > 0 && t <= 3, 'Check wall thickness (over 0 to 3 m).');
  return t;
}
function point(p) {
  requireField(Array.isArray(p) && p.length === 2 && p.every(x => Number.isFinite(x) && x >= 0 && x <= 500),
    'A coordinate is outside the supported drawing (0–500 m). Check scale and origin.');
  return [...p];
}
function layer(l) {
  const material = l?.material;
  requireField(material === 'air' || Object.hasOwn(P2040, material), 'Unrecognised wall layer. Choose its material in Import.');
  return { material, thicknessM: thickness(l.thicknessM), name: label(l.name) };
}

export function editWall(wall, patch = {}) {
  const w = { ...wall, ...patch };
  const id = label(w.id), a = point(w.a), b = point(w.b);
  requireField(id && Math.hypot(a[0] - b[0], a[1] - b[1]) >= 0.01, 'Each wall needs an ID and at least 1 cm of length.');
  const material = w.material ?? DEFAULT_MATERIAL, role = w.role ?? 'wall';
  requireField(isKnownMaterial(material), 'Unrecognised material on ' + id + '.');
  requireField(['wall', 'door', 'window', 'column'].includes(role), 'Unsupported wall role on ' + id + '.');
  const out = { id, a, b, material, role, thicknessM: thickness(w.thicknessM ?? 0.12) };
  if (label(w.layer)) out.layer = label(w.layer);
  // Changing the material or thickness replaces an IFC stack with the user's single slab.
  if (wall && wall.material === w.material && wall.thicknessM === w.thicknessM) {
    if (w.layers?.length) {
      requireField(Array.isArray(w.layers) && w.layers.length <= 32, 'Use at most 32 layers per wall.');
      out.layers = w.layers.map(layer);
    }
    if (w.lossModel === 'p2040' || w.lossModel === 'measured') out.lossModel = w.lossModel;
  }
  const loss = wallLoss(out);
  requireField(Number.isFinite(loss.chosen?.[5]) &&
    (loss.measured && loss.model === 'measured' || [2.4, 6].every(band => Number.isFinite(loss.chosen[band]))),
    'No finite attenuation for ' + id + '. Review material and thickness in Import.');
  return { ...out, lossModel: loss.model, lossDb: loss.chosen };
}

function normalizeRoom(r, i, h, used) {
  const polygon = r.polygon.map(point), [x, z, right, bottom] = polygonBBox(polygon);
  const width = right - x, depth = bottom - z, areaM2 = polygonArea(polygon);
  requireField(areaM2 >= 0.01 && areaM2 <= width * depth + 1e-6, 'Check the outline of room ' + (i + 1) + '.');
  const base = label(r.name, 'Room ' + (i + 1));
  let name = base;
  for (let n = 2; used.has(name); n++) name = base.slice(0, 150) + ' (' + n + ')';
  used.add(name);
  return { ...floor, name, archetype: ARCHETYPES.includes(r.archetype) ? r.archetype : 'other',
    box: [x, 0, z, width, h, depth], areaM2, polygon,
    rectangular: polygon.length === 4 && Math.abs(areaM2 - width * depth) < 1e-6 };
}

// Importer has already flipped CAD Y into page coordinates. Page Y maps directly to Z.
// Keep full precision for thin layers, which can disappear in a centimetre-rounded export.
function fromPixels(o) {
  // Do not allocate a raster mask from file-supplied dimensions.
  const p = parseProject({ ...o, rasterWalls: null });
  const m = p.scale.metresPerPixel;
  requireField(m, 'Set the drawing scale in Import first.');
  const toMetres = xy => xy.map(n => n * m);
  const frame = p.cad?.frame, source = { ...p.source, metresPerPixel: m };
  if (frame) source.cadFrame = { x0: frame.x0, y1: frame.y1, padM: frame.pad * m };
  return {
    width: p.image.width * m, height: p.image.height * m, source,
    floorHeightM: p.exportOptions?.floorHeightM, originalFloor: p.exportOptions?.floor,
    rooms: p.rooms.map(r => ({ ...r, polygon: r.polygon.map(toMetres) })),
    walls: p.walls.map(w => ({ ...w, a: toMetres(w.a), b: toMetres(w.b), thicknessM: w.thicknessPx * m })),
    notes: o.rasterWalls ? ['Only vector walls are included. Trace any remaining raster walls in Import.'] : [],
  };
}

export function parseDrawing(raw) {
  if (typeof raw === 'string') {
    requireField(raw.length <= 32 * 1024 * 1024, 'Large file. Use the smaller designer JSON export.');
    try { raw = JSON.parse(raw); } catch { throw new Error('Choose a valid plan or designer JSON file from Import.'); }
  }
  const plan = raw?.schema === SCHEMA;
  requireField(raw?.version === 1 && (plan || raw.schema === DESIGNER_SCHEMA && raw.units === 'm'),
    'Expected a version 1 plan or metre-based designer export from Import.');
  requireField(Array.isArray(raw.walls) && raw.walls.length && raw.walls.length <= 1000, 'Include 1–1,000 vector walls. Trace raster walls before exporting.');
  requireField(Array.isArray(raw.rooms) && raw.rooms.length <= 200 &&
    raw.rooms.every(r => Array.isArray(r?.polygon) && r.polygon.length >= 3 && r.polygon.length <= 500) &&
    raw.rooms.reduce((n, r) => n + r.polygon.length, 0) <= 10000, 'Check room outlines (200 rooms, 500 vertices per room maximum).');
  requireField(raw.walls.every(w => w && (!plan || Number.isFinite(w.thicknessPx)) &&
    (w.layers == null || Array.isArray(w.layers) && w.layers.length <= 32)), 'Invalid wall or layer data.');
  const d = plan ? fromPixels(raw) : raw;
  const h = d.floorHeightM ?? 4;
  requireField(Number.isFinite(h) && h >= 2.4 && h <= 30, 'Check the floor height (2.4–30 m).');
  const levels = new Set([...d.rooms, ...d.walls].map(q => q.floor).filter(f => f != null));
  requireField(levels.size <= 1, 'Import one floor at a time.');
  const walls = d.walls.map(w => editWall(w));
  requireField(new Set(walls.map(w => w.id)).size === walls.length, 'Duplicate wall IDs. Check the drawing.');
  const notes = Array.isArray(d.notes) ? d.notes.slice(0, 16).map(n => label(n)).filter(Boolean) : [];
  if ((d.originalFloor ?? [...levels][0] ?? 1) !== 1) notes.push('This storey opens as floor 1 in its own project.');
  const used = new Set(), rooms = d.rooms.map((r, i) => normalizeRoom(r, i, h, used));
  const [x, z, right, bottom] = polygonBBox([...walls.flatMap(w => [w.a, w.b]), ...rooms.flatMap(r => r.polygon)]);
  const width = d.width ?? right, height = d.height ?? bottom;
  requireField([width, height].every(n => Number.isFinite(n) && n > 0 && n <= 500) && width * height <= 40000 &&
    right <= width + 1e-6 && bottom <= height + 1e-6, 'Check drawing bounds and scale (500 m per side, 40,000 m² maximum).');
  if (!rooms.length) {
    rooms.push(normalizeRoom({ name: 'Assumed footprint', polygon: [[x,z],[right,z],[right,bottom],[x,bottom]] }, 0, h, used));
    notes.push('No room polygons. Coverage uses a rectangular footprint around the walls. Verify in Import.');
  }
  requireField(rooms.reduce((n, r) => n + r.box[3] * r.box[5], 0) <= 80000, 'Excessive overlapping room bounds. Check scale.');
  const s = d.source ?? {}, source = { name: label(s.name, 'Imported drawing'), kind: label(s.kind, 'drawing'),
    page: Number.isInteger(s.page) && s.page > 0 ? s.page : 1 };
  if (Number.isFinite(s.metresPerPixel) && s.metresPerPixel > 0) source.metresPerPixel = s.metresPerPixel;
  if (s.cadFrame) {
    const { x0, y1, padM } = s.cadFrame;
    if ([x0, y1, padM].every(Number.isFinite)) source.cadFrame = { x0, y1, padM };
  }
  return { schema: DESIGNER_SCHEMA, version: 1, units: 'm', source, floorHeightM: h, width, height, walls, rooms, notes };
}

// A window/door placed on the centreline of a continuous host substitutes for
// that part of the host. Keep the original unsplit wall for the next edit.
function segments(w, openings) {
  if (w.role !== 'wall' || !openings.length) return [w];
  const [x,z] = w.a, dx = w.b[0]-x, dz = w.b[1]-z, length = Math.hypot(dx,dz);
  const project = ([u,v]) => ((u-x)*dx + (v-z)*dz)/length;
  const aligned = ([u,v]) => Math.abs((u-x)*dz - (v-z)*dx)/length <= 0.01;
  const intervals = openings.filter(o => aligned(o.a) && aligned(o.b))
    .map(o => [project(o.a), project(o.b)].sort((a,b) => a-b)).sort((a,b) => a[0]-b[0]);
  const at = t => [x+dx*t/length, z+dz*t/length];
  let start = 0;
  const parts = [];
  for (const [lo,hi] of intervals) {
    if (hi <= start || lo >= length) continue;
    if (lo > start) parts.push({ ...w, a: at(start), b: at(lo) });
    start = hi;
  }
  if (!start) return [w];
  if (start < length) parts.push({ ...w, a: at(start), b: w.b });
  return parts;
}

function modelWalls(d) {
  const openings = d.walls.filter(w => ['door','window'].includes(w.role));
  const walls = [];
  for (const original of d.walls) {
    for (const w of segments(original, openings)) {
      requireField(walls.length < 2000, 'Too many overlapping openings. Check duplicated wall layers.');
      walls.push({ ...copy(w), ...floor, boundary: true, t: Math.min(0.5, Math.max(0.05, w.thicknessM)) });
    }
  }
  return walls;
}

export function reopenDrawing(model) {
  const drawing = model?.import?.drawing;
  return drawing ? parseDrawing(drawing) : null;
}

export function applyDrawing(model, draft) {
  const original = reopenDrawing(model);
  requireField(original, 'Open the project created from this drawing.');
  const d = parseDrawing(draft);
  requireField(d.width === original.width && d.height === original.height && JSON.stringify(d.rooms) === JSON.stringify(original.rooms),
    'Rooms and scale changed. Create a new project to place APs on the new geometry.');
  const next = { ...model, walls: modelWalls(d), rooms: [...model.rooms], import: { ...model.import, drawing: d } };
  attachWalls(next);
  return next;
}

export function makeProject(draft, name) {
  const d = parseDrawing(draft);
  // The conventional planBuilding() pass assumes brick outside walls and joins
  // gaps. Feed the reviewed segments to the native builder BEFORE AP placement.
  const model = buildModel({ ...scenarioPlan('blank', 1), autoPlace: true, rooms: d.rooms,
    walls: modelWalls(d), floorHeight: d.floorHeightM, source: d.source, importNotes: d.notes });
  model.import.drawing = d;
  attachWalls(model);
  const clean = label(name, d.source.name), now = new Date().toISOString();
  return { id: newId(clean), name: clean, scenario: 'import', floors: 1, createdAt: now,
    updatedAt: now, model, baseline: copy(model) };
}
