// Raster floor-plan intake for the project wizard. Detection and export stay pure and DOM-free;
// the browser-only file decoding and preview live in projects-ui.js. Only the plain designer JSON
// returned here is persisted, never the source image, RGBA buffer or detection masks.
import { defaultParams, detectWalls, barrierMask, detectRooms } from '../../importer/src/detect.mjs';
import { DEFAULT_MATERIAL } from '../../importer/src/materials-list.mjs';
import { doorLeaves } from './plan3d.js';
import { clearSheet, crossStubs, looseWalls } from './plansheet.js';
import { toDesigner, FT } from '../../importer/src/project.mjs';

export function referenceScale(points, distance, unit = 'm') {
  if (!Array.isArray(points) || points.length !== 2 || !points.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))) {
    throw new Error('Click two points on a known dimension in the floor plan.');
  }
  const d = Number(distance);
  if (!Number.isFinite(d) || d <= 0) throw new Error('Enter a positive distance for the reference dimension.');
  const px = Math.hypot(points[1][0] - points[0][0], points[1][1] - points[0][1]);
  if (px < 5) throw new Error('The reference points are too close together. Pick points further apart.');
  return (unit === 'ft' ? d * FT : d) / px;
}

const cm = (v) => Math.round(v * 100) / 100;
// Walls, open door leaves and rooms of one picture. `closed` marks doorways that count as shut in the room search.
function readPlan(image, mpp, p, closed = null) {
  const found = detectWalls(image, p);
  const all = found.walls.map((w, i) => ({ id: `w${i + 1}`, ...w, material: DEFAULT_MATERIAL, origin: 'detected' }));
  const metres = all.map((w) => ({ id: w.id, a: w.a.map((v) => v * mpp), b: w.b.map((v) => v * mpp), thicknessM: w.thicknessPx * mpp })), leaves = doorLeaves(metres), walls = all.filter((w) => !leaves.some((l) => l.id === w.id));
  const barrier = barrierMask(walls, found.residual, image.width, image.height);
  if (closed) for (let i = 0; i < barrier.length; i++) if (closed[i]) barrier[i] = 1;
  const rooms = detectRooms(barrier, image.width, image.height, {
    gapPx: p.doorGapM / mpp,
    minAreaPx: p.minRoomAreaM2 / mpp ** 2,
    simplifyPx: p.simplifyPx,
  }).sort((a, b) => (Math.round(a.bbox[1] / 40) - Math.round(b.bbox[1] / 40)) || a.bbox[0] - b.bbox[0])
    .map((r, i) => ({ id: `r${i + 1}`, name: `Room ${i + 1}`, archetype: 'other', ...r }));
  const stray = new Set(closed ? [...crossStubs(walls), ...looseWalls(walls, rooms, image.width, image.height, mpp)] : []); // left out only now: the room search needs them
  return { p, found, walls: walls.filter((w) => !stray.has(w)), leaves, rooms };
}
export function detectFloorPlan(image, { metresPerPixel, sourceName = 'Floor plan', floorHeightM = 4, params = {} } = {}) {
  if (!image || !Number.isInteger(image.width) || !Number.isInteger(image.height) || image.width <= 0 || image.height <= 0 || image.data?.length !== image.width * image.height * 4) {
    throw new Error('Choose a valid PNG or JPEG floor plan.');
  }
  const mpp = Number(metresPerPixel);
  if (!Number.isFinite(mpp) || mpp <= 0) throw new Error('Set a positive scale before detecting the floor plan.');
  const base = { ...defaultParams(100), ...params };
  const sheet = clearSheet(image, mpp, base), scan = sheet && readPlan(sheet.image, mpp, { ...base, ...sheet.params, ...params }, sheet.closed);
  const { p, found, walls, leaves, rooms } = scan?.rooms.length ? scan : readPlan(image, mpp, base);
  if (!found.walls.length) throw new Error('No vector walls were detected. Try a clearer, higher-contrast plan or the full importer for manual editing.');
  if (!rooms.length) throw new Error('No enclosed rooms were detected. Check the scale and plan, or use the full importer to review walls and rooms.');

  const design = toDesigner({
    source: { name: sourceName, page: 1 },
    scale: { metresPerPixel: mpp },
    walls,
    raster: found.residual,
    rooms,
    exportOptions: { campus: 'N', building: 'A', floor: 1, floorHeightM },
  });
  return {
    ...design,
    ...(leaves.length ? { leaves: leaves.map((w) => ({ ...w, a: w.a.map(cm), b: w.b.map(cm), thicknessM: cm(w.thicknessM) })) } : {}),
    stats: { ...found.stats, walls: walls.length, rooms: rooms.length },
    notes: [
      ...design.notes,
      ...(scan?.rooms.length ? sheet.notes : []),
      'All detected walls use the drywall-partition assumption; review materials before relying on predicted dBm.',
      'Automatic detection is a first pass; review the detected room outlines and walls before deployment.',
    ],
  };
}
