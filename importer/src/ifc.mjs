// IFC (BIM) reader on top of web-ifc (ThatOpen engine_web-ifc, MPL-2.0, used unmodified). The caller passes an initialised
// IfcAPI and the web-ifc module (for type constants), so the same code runs in the browser bundle and in Node tests.
// web-ifc returns meshes in metres with Y up; plan coordinates here are (x, -z), i.e. IFC (x, y), y up like CAD.
import { p2040FromName } from './attenuation.mjs';

const val = (x) => (x == null ? null : typeof x !== 'object' ? x : x.value ?? x._representationValue ?? null);
const ref = (x) => (x && typeof x === 'object' && x.type === 5 ? x.value : null);
const vec = (v) => { const out = []; for (let i = 0; i < v.size(); i++) out.push(v.get(i)); return out; };

// The unit the project names (IfcUnitAssignment). A file in feet also holds a metre, the one its foot is defined with, so "the first length unit" is not enough.
function projectUnitM(api, W, id) {
  const si = (u) => ({ MILLI: 0.001, CENTI: 0.01, DECI: 0.1, KILO: 1000 }[val(u.Prefix)] ?? 1);
  for (const pid of vec(api.GetLineIDsWithType(id, W.IFCPROJECT))) {
    const list = ref(api.GetLine(id, pid).UnitsInContext);
    for (const r of (list && api.GetLine(id, list)?.Units) || []) {
      const u = ref(r) && api.GetLine(id, ref(r));
      if (!u || val(u.UnitType) !== 'LENGTHUNIT') continue;
      if (u.type === W.IFCSIUNIT) return si(u);
      const f = ref(u.ConversionFactor) && api.GetLine(id, ref(u.ConversionFactor)), base = f && ref(f.UnitComponent) && api.GetLine(id, ref(f.UnitComponent)), m = f ? Number(val(f.ValueComponent)) * (base ? si(base) : 1) : NaN;
      if (m > 0) return m;
    }
  }
  return null;
}
function lengthUnitM(api, W, id) {
  const named = projectUnitM(api, W, id);
  if (named) return named;
  for (const uid of vec(api.GetLineIDsWithType(id, W.IFCSIUNIT))) {
    const u = api.GetLine(id, uid);
    if (val(u.UnitType) !== 'LENGTHUNIT') continue;
    return { MILLI: 0.001, CENTI: 0.01, DECI: 0.1, KILO: 1000 }[val(u.Prefix)] ?? 1;
  }
  for (const uid of vec(api.GetLineIDsWithType(id, W.IFCCONVERSIONBASEDUNIT))) {
    const u = api.GetLine(id, uid), n = String(val(u.Name)).toUpperCase();
    if (val(u.UnitType) === 'LENGTHUNIT') return n.includes('FOOT') ? 0.3048 : n.includes('INCH') ? 0.0254 : 1;
  }
  return 1;
}

// Convex hull (monotone chain) and minimum-area enclosing rectangle (rotating over hull edges).
function hull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
  for (const q of p.reverse()) { while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}
export function minAreaRect(pts) {
  const h = hull(pts);
  if (h.length < 3) return null;
  let best = null;
  for (let i = 0; i < h.length; i++) {
    const a = h[i], b = h[(i + 1) % h.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 1e-9) continue;
    const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
    let s0 = Infinity, s1 = -Infinity, t0 = Infinity, t1 = -Infinity;
    for (const q of h) { const s = q[0] * ux + q[1] * uy, t = -q[0] * uy + q[1] * ux; s0 = Math.min(s0, s); s1 = Math.max(s1, s); t0 = Math.min(t0, t); t1 = Math.max(t1, t); }
    const area = (s1 - s0) * (t1 - t0);
    if (!best || area < best.area) best = { area, ux, uy, s0, s1, t0, t1 };
  }
  const { ux, uy, s0, s1, t0, t1 } = best, P = (s, t) => [s * ux - t * uy, s * uy + t * ux];
  // Axis along the long side, through the middle of the short side.
  const along = s1 - s0 >= t1 - t0, tm = (t0 + t1) / 2, sm = (s0 + s1) / 2;
  return along ? { a: P(s0, tm), b: P(s1, tm), thickness: t1 - t0, length: s1 - s0, hull: h } : { a: P(sm, t0), b: P(sm, t1), thickness: s1 - s0, length: t1 - t0, hull: h };
}

const twice = ([a, b, c]) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const loopArea = (p) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;
// Outline of a flat triangle mesh: the edges that only one triangle has, chained into loops. The largest loop is the outside, the others are holes.
// Null when the edges do not chain up into a loop that holds all the triangles (the caller then falls back to the convex hull).
export function meshOutline(tris) {
  const key = (p) => `${Math.round(p[0] * 1000)},${Math.round(p[1] * 1000)}`, edges = new Map(), pt = new Map(), all = [];
  let area = 0;
  for (const t of tris) {
    const d = twice(t), c = d > 0 ? [t[0], t[1], t[2]] : [t[0], t[2], t[1]]; area += Math.abs(d) / 2;
    for (let i = 0; i < 3; i++) pt.set(key(c[i]), c[i]);
    all.push(c);
  }
  // A corner of one triangle can sit in the middle of its neighbour's side: cut each side at every corner on it, so that shared sides match.
  const cut = (a, b) => { const A = pt.get(a), B = pt.get(b), L = Math.hypot(B[0] - A[0], B[1] - A[1]), on = [[0, a], [L, b]]; for (const [k, P] of pt) { const s = ((P[0] - A[0]) * (B[0] - A[0]) + (P[1] - A[1]) * (B[1] - A[1])) / L; if (k !== a && k !== b && s > 0 && s < L && Math.abs(twice([A, B, P])) / L < 0.002) on.push([s, k]); } return on.sort((x, y) => x[0] - y[0]).map(([, k]) => k); };
  for (const c of all) for (let i = 0; i < 3; i++) {
    const a = key(c[i]), b = key(c[(i + 1) % 3]); if (a === b) continue;
    const ks = cut(a, b); for (let j = 1; j < ks.length; j++) { const back = edges.get(`${ks[j]}>${ks[j - 1]}`); if (back?.n) back.n--; else { const e = `${ks[j - 1]}>${ks[j]}`, had = edges.get(e); if (had) had.n++; else edges.set(e, { a: ks[j - 1], b: ks[j], n: 1 }); } }
  }
  const next = new Map(); for (const { a, b, n } of edges.values()) for (let i = 0; i < n; i++) next.set(a, [...(next.get(a) ?? []), b]);
  let best = null, most = 0;
  while (next.size) {
    const start = next.keys().next().value, loop = [];
    let k = start;
    do { const to = next.get(k); if (!to) return null; loop.push(pt.get(k)); const b = to.pop(); if (!to.length) next.delete(k); k = b; } while (k !== start);
    const A = loopArea(loop); if (A > most) { most = A; best = loop; }
  }
  if (!best || most < 0.99 * area) return null;
  // Points in the middle of a straight side come from the triangulation.
  return best.filter((p, i) => { const a = best[(i + best.length - 1) % best.length], b = best[(i + 1) % best.length]; return Math.abs(twice([a, p, b])) > 1e-3 * Math.hypot(b[0] - a[0], b[1] - a[1]); });
}
// The floor of a space: its lowest flat triangles.
const floorOutline = (g) => { const o = meshOutline(g.tris.filter((t) => t[4] - g.zMin < 0.01)); return o && o.length >= 3 ? o : null; };
// How much of its rectangle's thickness a wall's body covers in plan, from a grid of sample points, over the stretches where it is there at all (a straight
// wall can have gaps). A straight wall covers all of it; a curved or L-shaped one does not.
function rectFill(r, tris) {
  const L = r.length || 1, ux = (r.b[0] - r.a[0]) / L, uy = (r.b[1] - r.a[1]) / L, NS = 40, NT = 8;
  const inside = (p, [a, b, c]) => { const s = [twice([a, b, p]), twice([b, c, p]), twice([c, a, p])]; return s.every((v) => v >= 0) || s.every((v) => v <= 0); };
  let hits = 0, rows = 0;
  for (let i = 0; i < NS; i++) { const before = hits; for (let j = 0; j < NT; j++) { const s = ((i + 0.5) / NS) * L, t = ((j + 0.5) / NT - 0.5) * r.thickness, p = [r.a[0] + ux * s - uy * t, r.a[1] + uy * s + ux * t]; if (tris.some((q) => inside(p, q))) hits++; } if (hits > before) rows++; }
  return rows ? hits / (rows * NT) : 1;
}
const some = (names) => `${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}`;

function planPoints(api, id, W, types) {
  const byId = new Map();
  api.StreamAllMeshesWithTypes(id, types, (mesh) => {
    const pts = [], tris = []; // tris: [plan point, plan point, plan point, lowest height, highest height], without the upright ones
    let yMin = Infinity, yMax = -Infinity;
    for (let k = 0; k < mesh.geometries.size(); k++) {
      const pg = mesh.geometries.get(k), geo = api.GetGeometry(id, pg.geometryExpressID), v = api.GetVertexArray(geo.GetVertexData(), geo.GetVertexDataSize()), m = pg.flatTransformation;
      const first = pts.length, ys = [], ix = api.GetIndexArray(geo.GetIndexData(), geo.GetIndexDataSize());
      for (let i = 0; i < v.length; i += 6) {
        const x = v[i], y = v[i + 1], z = v[i + 2], wy = m[1] * x + m[5] * y + m[9] * z + m[13];
        pts.push([m[0] * x + m[4] * y + m[8] * z + m[12], -(m[2] * x + m[6] * y + m[10] * z + m[14])]);
        yMin = Math.min(yMin, wy); yMax = Math.max(yMax, wy); ys.push(wy);
      }
      for (let i = 0; i + 2 < ix.length; i += 3) {
        const [p, q, r] = [ix[i], ix[i + 1], ix[i + 2]], t = [pts[first + p], pts[first + q], pts[first + r]];
        if (Math.abs(twice(t)) > 1e-7) tris.push([...t, Math.min(ys[p], ys[q], ys[r]), Math.max(ys[p], ys[q], ys[r])]);
      }
      geo.delete?.();
    }
    byId.set(mesh.expressID, { pts, tris, zMin: yMin, zMax: yMax });
  });
  return byId;
}

function materialLayers(api, id, W, unitM) {
  const out = new Map();
  const resolve = (mid) => {
    const m = api.GetLine(id, mid), t = m.type;
    if (t === W.IFCMATERIALLAYERSETUSAGE) return resolve(ref(m.ForLayerSet));
    if (t === W.IFCMATERIALLAYERSET) return (m.MaterialLayers || []).map((lr) => { const l = api.GetLine(id, ref(lr)), name = val(api.GetLine(id, ref(l.Material))?.Name) ?? '(unnamed)'; return { name, material: p2040FromName(name), thicknessM: val(l.LayerThickness) * unitM }; });
    if (t === W.IFCMATERIAL) { const name = val(m.Name); return [{ name, material: p2040FromName(name), thicknessM: null }]; }
    if (t === W.IFCMATERIALLIST) return (m.Materials || []).map((r) => { const name = val(api.GetLine(id, ref(r)).Name); return { name, material: p2040FromName(name), thicknessM: null }; });
    return [];
  };
  for (const rid of vec(api.GetLineIDsWithType(id, W.IFCRELASSOCIATESMATERIAL))) {
    const r = api.GetLine(id, rid), layers = resolve(ref(r.RelatingMaterial));
    for (const o of r.RelatedObjects || []) out.set(ref(o), layers);
  }
  // Materials assigned to a type (IfcWallType ...) apply to its occurrences unless they have their own.
  for (const rid of vec(api.GetLineIDsWithType(id, W.IFCRELDEFINESBYTYPE))) {
    const r = api.GetLine(id, rid), tl = out.get(ref(r.RelatingType));
    if (tl) for (const o of r.RelatedObjects || []) if (!out.has(ref(o))) out.set(ref(o), tl);
  }
  return out;
}

const ROLE = (W) => new Map([[W.IFCWALL, ['wall', 'IfcWall']], [W.IFCWALLSTANDARDCASE, ['wall', 'IfcWallStandardCase']], [W.IFCCURTAINWALL, ['window', 'IfcCurtainWall']], [W.IFCDOOR, ['door', 'IfcDoor']], [W.IFCWINDOW, ['window', 'IfcWindow']]]);

// Returns {unitM, storeys:[{id, name, elevationM, walls:[...], spaces:[...]}], warnings}. Coordinates in metres.
export function readIfc(api, W, bytes) {
  const id = api.OpenModel(bytes), warnings = [];
  try {
    const unitM = lengthUnitM(api, W, id), roles = ROLE(W), types = [...roles.keys()];
    const bent = [], rough = [];
    const geom = planPoints(api, id, W, [...types, W.IFCSPACE]), mats = materialLayers(api, id, W, unitM);
    const storeyOf = new Map(), storeys = new Map();
    for (const sid of vec(api.GetLineIDsWithType(id, W.IFCBUILDINGSTOREY))) { const s = api.GetLine(id, sid); storeys.set(sid, { id: sid, name: val(s.Name) || val(s.LongName) || `Storey ${sid}`, elevationM: (val(s.Elevation) ?? 0) * unitM, walls: [], spaces: [] }); }
    for (const rid of vec(api.GetLineIDsWithType(id, W.IFCRELCONTAINEDINSPATIALSTRUCTURE))) { const r = api.GetLine(id, rid); for (const e of r.RelatedElements || []) storeyOf.set(ref(e), ref(r.RelatingStructure)); }
    for (const rid of vec(api.GetLineIDsWithType(id, W.IFCRELAGGREGATES))) { const r = api.GetLine(id, rid); if (storeys.has(ref(r.RelatingObject))) for (const e of r.RelatedObjects || []) storeyOf.set(ref(e), ref(r.RelatingObject)); }
    const storeyFor = (eid) => { let s = storeys.get(storeyOf.get(eid)); if (!s) { s = storeys.get('none') ?? { id: 'none', name: 'No storey', elevationM: 0, walls: [], spaces: [] }; storeys.set('none', s); } return s; };
    for (const t of types) for (const eid of vec(api.GetLineIDsWithType(id, t))) {
      const g = geom.get(eid), e = api.GetLine(id, eid), [role, ifcType] = roles.get(t);
      if (!g || g.pts.length < 3) { warnings.push(`${ifcType} #${eid} has no body geometry; skipped`); continue; }
      const r = minAreaRect(g.pts);
      if (!r) continue;
      const layers = mats.get(eid) ?? [];
      if (role === 'wall' && g.tris.length && rectFill(r, g.tris) < 0.7) bent.push(val(e.Name) || `${ifcType} #${eid}`);
      const layerSum = layers.every((l) => l.thicknessM > 0) && layers.length ? layers.reduce((s, l) => s + l.thicknessM, 0) : null;
      storeyFor(eid).walls.push({ id: eid, name: val(e.Name) || `${ifcType} #${eid}`, ifcType, role, a: r.a, b: r.b, thicknessM: r.thickness, lengthM: r.length, heightM: g.zMax - g.zMin, layers, layerSum });
    }
    for (const sid of vec(api.GetLineIDsWithType(id, W.IFCSPACE))) {
      const g = geom.get(sid), s = api.GetLine(id, sid);
      if (!g || g.pts.length < 3) { warnings.push(`IfcSpace #${sid} has no body geometry; skipped`); continue; }
      const name = [val(s.LongName), val(s.Name)].filter(Boolean).join(' ').trim() || `Space ${sid}`;
      const floor = floorOutline(g); if (!floor) rough.push(name);
      storeyFor(sid).spaces.push({ id: sid, name, number: val(s.Name), longName: val(s.LongName), polygon: floor ?? hull(g.pts) });
    }
    if (bent.length) warnings.unshift(`${bent.length} ${bent.length === 1 ? 'wall is' : 'walls are'} curved or bent but came in as one straight, thick block: ${some(bent)}. Redraw ${bent.length === 1 ? 'it' : 'them'} by hand`);
    if (rough.length) warnings.unshift(`${rough.length} ${rough.length === 1 ? 'space has' : 'spaces have'} no flat floor to trace, so the outline is a simplified one that can be too large: ${some(rough)}`);
    if (!storeys.size) warnings.push('No building storeys found: this IFC may be a site, landscape or infrastructure model (IfcSite/IfcFacility content outside storeys is not read).');
    return { unitM, storeys: [...storeys.values()].sort((a, b) => a.elevationM - b.elevationM), warnings };
  } finally {
    api.CloseModel(id);
  }
}
