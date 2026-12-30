// CAD (DXF, IFC) to importer walls and rooms. Pure, works in metres; toFrame() maps metres to the importer's pixel frame.
import { DEFAULT_MATERIAL } from './materials-list.mjs';

// Layer-name guesses. Layer format per the US National CAD Standard V6, AIA CAD Layer Guidelines: Discipline Designator,
// Major Group, optional Minor Groups (e.g. A-WALL, A-WALL-FULL = Architectural, Wall, Full-height). Format, A-WALL and
// A-WALL-FULL were checked on the public NCS V6 sample "Layer Name Format" (nationalcadstandard.org/ncs6/pdfs/ncs6_clg_lnf.pdf,
// accessed 2026-10-30). The other codes (PRHT, EXTR, GLAZ, DOOR, AREA, COLS, FLOR, CLNG, IDEN) are from memory of the AIA
// guidelines and are NOT verified against the licensed standard. Every guess is shown as "guessed from layer name" until confirmed.
const RULES = [
  [/(^|[-_ ])(A[-_]?AREA|A[-_]ROOM|A[-_]SPCE|ROOMS?|SPACES?|AREAS?)([-_ ]|$)/i, 'room', null, 'room or area outlines'],
  [/IDEN|ANNO|TEXT|NOTE|DIMS?|TITLE/i, 'text', null, 'annotation'],
  [/(^|[-_])(A[-_]FLOR|A[-_]CLNG|FLOOR|CEIL|FURN|EQPM|FIXT|PLMB|CASE)/i, 'other', null, 'floor, ceiling, furniture or fixtures: not walls'],
  [/(^|[-_])S[-_]?(COLS?|COLUMN)|COLUMN/i, 'column', 'concrete', 'structural columns (concrete guessed)'],
  [/(^|[-_])S[-_]?WALL/i, 'wall', 'concrete', 'structural wall (concrete guessed)'],
  [/CURTAIN|A[-_]?WALL[-_]?GLAZ|A[-_]?GLAZ|GLAZ|GLASS|WINDOW|A[-_]WIND/i, 'window', 'glass', 'glazing'],
  [/(^|[-_])A[-_]?DOOR|DOOR/i, 'door', 'wood', 'doors (wood guessed)'],
  [/WALL[-_]?EXT|EXTR|EXTERIOR/i, 'wall', 'brick', 'exterior wall (masonry guessed)'],
  [/PRHT|PARTIAL/i, 'wall', DEFAULT_MATERIAL, 'partial-height partition'],
  [/(^|[-_])A[-_]?WALL|WALLS?|PARTITION|PARTN/i, 'wall', DEFAULT_MATERIAL, 'partition (drywall guessed)'],
];
export function guessLayer(name) {
  const hit = RULES.find(([re]) => re.test(name));
  return hit ? { role: hit[1], material: hit[2], why: hit[3] } : { role: 'other', material: null, why: 'no wall keyword' };
}
export const WALL_ROLES = new Set(['wall', 'window', 'door']);

const dist = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]);

// Explode polylines into straight pieces (drawing order kept). Arcs and circles are not walls (door swings, columns).
function pieces(prims, layerSet) {
  const out = [];
  for (const p of prims) {
    if (!layerSet.has(p.layer) || p.kind === 'text' || p.kind === 'arc' || p.kind === 'circle') continue;
    const n = p.closed ? p.pts.length : p.pts.length - 1;
    for (let i = 0; i < n; i++) { const a = p.pts[i], b = p.pts[(i + 1) % p.pts.length]; if (dist(a, b) > 1e-6) out.push({ a, b, layer: p.layer, width: p.width || 0 }); }
  }
  return out;
}

// Walls in metres from wall-role layers: polyline width -> thickness; otherwise parallel lines within [pairMinM, pairMaxM]
// that overlap are paired into a centre line; leftovers longer than minLenM become single-line walls with defaultThickM.
export function cadWalls(prims, layers, { pairMinM = 0.05, pairMaxM = 0.4, angTolDeg = 1, defaultThickM = 0.1, minLenM = 0.3 } = {}) {
  const roles = new Map(layers.filter((l) => l.include && WALL_ROLES.has(l.role)).map((l) => [l.name, l]));
  const all = pieces(prims, new Set(roles.keys())), walls = [];
  const lines = [];
  for (const s of all) {
    if (s.width > 0) walls.push({ a: s.a, b: s.b, thicknessM: s.width, layer: s.layer, thicknessSource: 'polyline width' });
    else lines.push({ ...s, L: dist(s.a, s.b), used: [] });
  }
  // Candidate pairs, nearest first.
  const cand = [], cosTol = Math.cos((angTolDeg * Math.PI) / 180);
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
    const p = lines[i], q = lines[j];
    if (p.layer !== q.layer) continue;
    const ux = (p.b[0] - p.a[0]) / p.L, uy = (p.b[1] - p.a[1]) / p.L, vx = (q.b[0] - q.a[0]) / q.L, vy = (q.b[1] - q.a[1]) / q.L;
    if (Math.abs(ux * vx + uy * vy) < cosTol) continue;
    const off = (pt) => -(pt[0] - p.a[0]) * uy + (pt[1] - p.a[1]) * ux, d = (off(q.a) + off(q.b)) / 2;
    if (Math.abs(d) < pairMinM || Math.abs(d) > pairMaxM) continue;
    const proj = (pt) => (pt[0] - p.a[0]) * ux + (pt[1] - p.a[1]) * uy, s0 = Math.max(0, Math.min(proj(q.a), proj(q.b))), s1 = Math.min(p.L, Math.max(proj(q.a), proj(q.b)));
    if (s1 - s0 < Math.max(minLenM, 0.5 * Math.min(p.L, q.L))) continue;
    cand.push({ i, j, d, s0, s1, ux, uy });
  }
  cand.sort((x, y) => Math.abs(x.d) - Math.abs(y.d));
  const overlaps = (used, s0, s1) => used.some(([u0, u1]) => Math.min(u1, s1) - Math.max(u0, s0) > 0.5 * (s1 - s0));
  for (const c of cand) {
    const p = lines[c.i], q = lines[c.j];
    const projQ = (pt) => (pt[0] - q.a[0]) * ((q.b[0] - q.a[0]) / q.L) + (pt[1] - q.a[1]) * ((q.b[1] - q.a[1]) / q.L);
    const at = (s) => [p.a[0] + c.ux * s, p.a[1] + c.uy * s], qa = projQ(at(c.s0)), qb = projQ(at(c.s1)), q0 = Math.min(qa, qb), q1 = Math.max(qa, qb);
    if (overlaps(p.used, c.s0, c.s1) || overlaps(q.used, q0, q1)) continue;
    p.used.push([c.s0, c.s1]); q.used.push([q0, q1]);
    const h = c.d / 2, mid = (s) => [p.a[0] + c.ux * s - c.uy * h, p.a[1] + c.uy * s + c.ux * h];
    walls.push({ a: mid(c.s0), b: mid(c.s1), thicknessM: Math.abs(c.d), layer: p.layer, thicknessSource: 'paired parallel lines' });
  }
  // Unpaired stretches of lines.
  for (const p of lines) {
    const used = p.used.slice().sort((x, y) => x[0] - y[0]), free = [];
    let s = 0;
    for (const [u0, u1] of used) { if (u0 - s >= minLenM) free.push([s, u0]); s = Math.max(s, u1); }
    if (p.L - s >= minLenM) free.push([s, p.L]);
    const ux = (p.b[0] - p.a[0]) / p.L, uy = (p.b[1] - p.a[1]) / p.L;
    for (const [f0, f1] of free) walls.push({ a: [p.a[0] + ux * f0, p.a[1] + uy * f0], b: [p.a[0] + ux * f1, p.a[1] + uy * f1], thicknessM: defaultThickM, layer: p.layer, thicknessSource: 'single line: default thickness' });
  }
  return walls.map((w) => { const l = roles.get(w.layer); return { ...w, role: l.role, material: l.material ?? DEFAULT_MATERIAL, materialSource: l.materialSource }; });
}

// Closed polylines on room-role layers -> room outlines (metres). Texts -> {str, x, y} for naming.
export function cadRooms(prims, layers) {
  const roomLayers = new Set(layers.filter((l) => l.include && l.role === 'room').map((l) => l.name));
  return prims.filter((p) => roomLayers.has(p.layer) && p.kind === 'poly' && p.closed && p.pts.length >= 3).map((p) => ({ polygon: p.pts, layer: p.layer }));
}
export const cadTexts = (prims, layers) => { const on = new Set(layers.filter((l) => l.include).map((l) => l.name)); return prims.filter((p) => p.kind === 'text' && on.has(p.layer)).map((p) => ({ str: p.str, x: p.pts[0][0], y: p.pts[0][1] })); };

// Metres (y up) -> importer pixels (y down) with a margin; resolution picked so the long side stays under maxPx.
export function makeFrame(prims, { maxPx = 3000, minRes = 0.02, pad = 24 } = {}) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of prims) for (const [x, y] of p.pts) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  if (!Number.isFinite(x0)) throw new Error('The drawing has no geometry on the included layers');
  const res = Math.max(minRes, Math.max(x1 - x0, y1 - y0) / (maxPx - 2 * pad));
  return { res, x0, y1, pad, width: Math.ceil((x1 - x0) / res) + 2 * pad, height: Math.ceil((y1 - y0) / res) + 2 * pad };
}
export const toPx = (f, [x, y]) => [Math.round(((x - f.x0) / f.res + f.pad) * 10) / 10, Math.round(((f.y1 - y) / f.res + f.pad) * 10) / 10];
export const fromPx = (f, [px, py]) => [(px - f.pad) * f.res + f.x0, f.y1 - (py - f.pad) * f.res];
