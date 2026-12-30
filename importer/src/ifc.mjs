// IFC (BIM) reader on top of web-ifc (ThatOpen engine_web-ifc, MPL-2.0, used unmodified). The caller passes an initialised
// IfcAPI and the web-ifc module (for type constants), so the same code runs in the browser bundle and in Node tests.
// web-ifc returns meshes in metres with Y up; plan coordinates here are (x, -z), i.e. IFC (x, y), y up like CAD.
import { p2040FromName } from './attenuation.mjs';

const val = (x) => (x == null ? null : typeof x !== 'object' ? x : x.value ?? x._representationValue ?? null);
const ref = (x) => (x && typeof x === 'object' && x.type === 5 ? x.value : null);
const vec = (v) => { const out = []; for (let i = 0; i < v.size(); i++) out.push(v.get(i)); return out; };

function lengthUnitM(api, W, id) {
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

function planPoints(api, id, W, types) {
  const byId = new Map();
  api.StreamAllMeshesWithTypes(id, types, (mesh) => {
    const pts = [];
    let yMin = Infinity, yMax = -Infinity;
    for (let k = 0; k < mesh.geometries.size(); k++) {
      const pg = mesh.geometries.get(k), geo = api.GetGeometry(id, pg.geometryExpressID), v = api.GetVertexArray(geo.GetVertexData(), geo.GetVertexDataSize()), m = pg.flatTransformation;
      for (let i = 0; i < v.length; i += 6) {
        const x = v[i], y = v[i + 1], z = v[i + 2], wy = m[1] * x + m[5] * y + m[9] * z + m[13];
        pts.push([m[0] * x + m[4] * y + m[8] * z + m[12], -(m[2] * x + m[6] * y + m[10] * z + m[14])]);
        yMin = Math.min(yMin, wy); yMax = Math.max(yMax, wy);
      }
      geo.delete?.();
    }
    byId.set(mesh.expressID, { pts, zMin: yMin, zMax: yMax });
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
      const layerSum = layers.every((l) => l.thicknessM > 0) && layers.length ? layers.reduce((s, l) => s + l.thicknessM, 0) : null;
      storeyFor(eid).walls.push({ id: eid, name: val(e.Name) || `${ifcType} #${eid}`, ifcType, role, a: r.a, b: r.b, thicknessM: r.thickness, lengthM: r.length, heightM: g.zMax - g.zMin, layers, layerSum });
    }
    for (const sid of vec(api.GetLineIDsWithType(id, W.IFCSPACE))) {
      const g = geom.get(sid), s = api.GetLine(id, sid);
      if (!g || g.pts.length < 3) { warnings.push(`IfcSpace #${sid} has no body geometry; skipped`); continue; }
      const name = [val(s.LongName), val(s.Name)].filter(Boolean).join(' ').trim() || `Space ${sid}`;
      storeyFor(sid).spaces.push({ id: sid, name, number: val(s.Name), longName: val(s.LongName), polygon: hull(g.pts) });
    }
    if (!storeys.size) warnings.push('No building storeys found: this IFC may be a site, landscape or infrastructure model (IfcSite/IfcFacility content outside storeys is not read).');
    return { unitM, storeys: [...storeys.values()].sort((a, b) => a.elevationM - b.elevationM), warnings };
  } finally {
    api.CloseModel(id);
  }
}
