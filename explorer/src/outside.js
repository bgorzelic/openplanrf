// The outside of a site in the Physical view: fronts with real windows, roofs, the ground around the buildings, roads, trees and the sky.
// Drawing only: every wall, room and door comes from the model, the rest is dressing. The prediction reads none of it.
import * as THREE from 'three';
import { GRASS, ASPHALT, CONCRETE, PAVERS } from './surface-data.js';
import { TREES, TREE_ANGLES, TREE_SHEET } from './tree-data.js';
import { isOutdoorRoom } from './building.js';

// ---------- surfaces: a photograph laid over the world in metres, so boxes of any size share one unbroken surface ----------
let onReady = () => {}; export const whenReady = (f) => { onReady = f; };
const texCache = new Map();
function picture(src, o = {}) {
  if (texCache.has(src)) return texCache.get(src);
  const t = typeof document === 'undefined' ? new THREE.Texture() : new THREE.TextureLoader().load(src, () => onReady()); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = o.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping; t.anisotropy = 8; texCache.set(src, t); return t;
}
export const SURFACES = { grass: GRASS, asphalt: ASPHALT, concrete: CONCRETE, pavers: PAVERS };
// size: metres one copy of the photograph covers. vary: how much of the photograph's own light and dark is kept. bump: relief taken from it.
// pattern: on floors 1 draws sheet joints every 1.2 m and 2 wood boards; on walls 3 draws brick courses and 4 stone blocks; 5 draws slates on a roof.
// Drawing in software (no graphics card): plain colours, a sky without clouds and a third of the trees, so that a frame stays usable. app.js sets it before anything is built.
export const lean = { on: false };
export function surface(m, { of, size = 3, vary = 0.7, bump = 0.4, pattern = 0 }) {
  if (lean.on) return m;
  const s = SURFACES[of], tex = picture(s.src);
  m.onBeforeCompile = (p) => {
    Object.assign(p.uniforms, { uTex: { value: tex }, uMean: { value: new THREE.Vector3(...s.mean) }, uSurf: { value: new THREE.Vector3(1 / size, vary, bump) }, uPat: { value: pattern } });
    p.vertexShader = p.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp; varying vec3 vWn;').replace('#include <project_vertex>', `#include <project_vertex>
      vec4 wq = vec4(transformed, 1.0); vec3 wn = objectNormal;
      #ifdef USE_INSTANCING
        wq = instanceMatrix * wq; wn = mat3(instanceMatrix) * wn;
      #endif
      vWp = (modelMatrix * wq).xyz; vWn = normalize(mat3(modelMatrix) * wn);`);
    p.fragmentShader = p.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp; varying vec3 vWn; uniform sampler2D uTex; uniform vec3 uMean; uniform vec3 uSurf; uniform float uPat;\nfloat hs(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }\nfloat jt(float x, float w){ float f = fwidth(x) + 1e-5, d = abs(fract(x - 0.5) - 0.5); return (1.0 - smoothstep(w, w + f, d)) * min(1.0, 2.0 * w / f + 0.15); }')
      .replace('#include <map_fragment>', `vec3 aw = abs(vWn); vec2 suv = (aw.y > max(aw.x, aw.z) ? vWp.xz : aw.x > aw.z ? vWp.zy : vWp.xy) * uSurf.x;
        vec3 sa = texture2D(uTex, suv).rgb / uMean, sb = texture2D(uTex, suv.yx * 0.173 + 0.37).rgb / uMean; vec3 st = sa * mix(vec3(1.0), sb, 0.55); diffuseColor.rgb *= mix(vec3(1.0), st, uSurf.y);
        if (aw.y > 0.6 && uPat < 2.5) { vec2 p = vWp.xz; if (uPat > 1.5) { float r = floor(p.y / 0.16); vec2 b = vec2(p.x / 1.6 + hs(vec2(r, 3.0)), p.y / 0.16); diffuseColor.rgb *= 0.80 + 0.36 * hs(floor(b)) + 0.05 * sin(p.x * 23.0 + 9.0 * hs(floor(b)) + 6.0 * sin(p.y * 60.0)); diffuseColor.rgb *= 1.0 - 0.4 * max(jt(b.y, 0.02), jt(b.x, 0.002)); } else if (uPat > 0.5) diffuseColor.rgb *= 1.0 - 0.13 * max(jt(p.x / 1.2, 0.004), jt(p.y / 1.2, 0.004)); }
        if (uPat > 2.5 && aw.y < 0.9) { float u = aw.x > aw.z ? vWp.z : vWp.x; vec2 q = uPat < 3.5 ? vec2(u / 0.22, vWp.y / 0.075) : uPat < 4.5 ? vec2(u / 0.9, vWp.y / 0.45) : vec2(u / 0.3, vWp.y / 0.22); float r = floor(q.y), k = q.x + 0.5 * mod(r, 2.0), seen = clamp(1.0 - fwidth(q.y) * 1.2, 0.0, 1.0); diffuseColor.rgb *= mix(1.0, (0.84 + 0.3 * hs(vec2(floor(k), r))) * (1.0 - (uPat < 3.5 ? -0.25 : 0.3) * max(jt(q.y, 0.05), jt(k, 0.025))), seen * (uPat > 3.5 && uPat < 4.5 ? 0.45 : 0.9)); }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { float hh = dot(sa, vec3(0.333)) * uSurf.z * 0.02 / uSurf.x; vec3 sp = -vViewPosition, X = dFdx(sp), Y = dFdy(sp), R1 = cross(Y, normal), R2 = cross(normal, X); float det = dot(X, R1); float far = clamp(1.0 - length(vViewPosition) / 90.0, 0.0, 1.0);
          normal = normalize(abs(det) * normal - far * sign(det) * (dFdx(hh) * R1 + dFdy(hh) * R2) * 0.35); }`);
  };
  m.customProgramCacheKey = () => 'surface'; return m;
}

const UNIT = new THREE.BoxGeometry(1, 1, 1); UNIT.translate(0, 0.5, 0);
// Boxes of one material: [x, z, width, depth, y, height, turn, tint?]
export function blocks(g, items, mat, o = {}) {
  if (!items.length) { mat.dispose(); return null; }
  const k = new THREE.InstancedMesh(UNIT, mat, items.length), t = new THREE.Object3D(), c = new THREE.Color();
  items.forEach(([x, z, w, d, y, h, turn = 0, tint], i) => { t.position.set(x, y, z); t.scale.set(w, h, d); t.rotation.y = -turn; t.updateMatrix(); k.setMatrixAt(i, t.matrix); if (o.tint) k.setColorAt(i, c.set(tint ?? '#ffffff')); });
  k.castShadow = !!o.cast; k.receiveShadow = o.receive !== false; k.raycast = () => {}; k.renderOrder = o.order ?? 0; g.add(k); return k;
}
const std = (color, roughness = 0.8, metalness = 0, o = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...o });
const rng = (s) => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const round = (v) => Math.round(v * 100) / 100;

// What stands behind a stretch of outside wall decides its front: open glass, ordinary windows, or a closed wall.
const GLASSY = new Set(['seating', 'tables', 'none', 'stairs', 'court', 'pitch']), CLOSED = new Set(['servers', 'lift', 'imaging', 'shelving', 'racks', 'pallets', 'packing', 'bench']);
export function frontFor(r) {
  if (!r) return 'window'; const a = String(r.archetype || '').toLowerCase();
  if (CLOSED.has(r.fixture) || ['mechanical', 'shaft', 'storage', 'warehouse', 'auditorium'].includes(a)) return 'closed'; if (r.fixture === 'stalls' || a === 'restroom' || a === 'gym') return 'slot';
  return GLASSY.has(r.fixture) || ['corridor', 'stair', 'cafeteria', 'library'].includes(a) ? 'glass' : 'window';
}
// Outside walls joined into straight runs, so windows line up along a front and from floor to floor.
export function runsOf(walls) {
  const lines = new Map();
  for (const w of walls) if (w.ext) { const v = Math.abs(w.a[0] - w.b[0]) < 0.01, sl = !v && Math.abs(w.a[1] - w.b[1]) > 0.01; if (sl) { lines.set(`s${lines.size}`, [{ slant: w }]); continue; } const c = v ? w.a[0] : w.a[1], i = v ? 1 : 0, k = `${v}|${round(c)}|${w.h ?? ''}`; (lines.get(k) ?? lines.set(k, []).get(k)).push({ v, c, lo: Math.min(w.a[i], w.b[i]), hi: Math.max(w.a[i], w.b[i]), t: w.t ?? 0.3, h: w.h }); }
  const out = []; for (const list of lines.values()) { if (list[0].slant) { out.push(list[0]); continue; } list.sort((p, q) => p.lo - q.lo); let cur = null; for (const s of list) if (cur && s.lo <= cur.hi + 0.05) cur.hi = Math.max(cur.hi, s.hi); else out.push((cur = { ...s })); }
  return out;
}
const inside = (rooms, x, z) => rooms.find((r) => x > r.box[0] && x < r.box[0] + r.box[3] && z > r.box[2] && z < r.box[2] + r.box[5]);

export const OUT = {
  light: { panel: '#F0EDE6', band: '#D9D5CC', closed: '#A48F79', frame: '#2F363A', glass: '#A9C2CB', roof: '#A7A8A4', cope: '#7C8285', grass: '#66753F', asphalt: '#5F6265', pavers: '#BDB6AA', kerb: '#BEBCB6', paint: '#EDEBE3', lit: 0, inner: '#EFEDE8' },
  dark: { panel: '#D3CDC2', band: '#B9B3A8', closed: '#8C7A66', frame: '#1D2225', glass: '#8FA6B4', roof: '#6F7274', cope: '#5A6063', grass: '#56643A', asphalt: '#4B4F54', pavers: '#8F8B84', kerb: '#8F8E8B', paint: '#D8D6CE', lit: 1, inner: '#E8DFD0' },
};

// The full-height front of one floor. rooms: this floor's rooms; walls, doors: this floor's.
export function buildFront(g, { rooms, walls, doors, wallH, look }) {
  const O = OUT[look], ins = rooms.filter((r) => !isOutdoorRoom(r)), L = { panel: [], closed: [], band: [], frame: [], glass: [], joint: [], inner: [], canopy: [], leaf: [], ceiling: [] }, rnd = rng(Math.round(ins[0]?.box[1] * 97 + ins.length * 13) || 1); if (!ins.length) return;
  const y0 = Math.min(...ins.map((r) => r.box[1]));
  for (const run of runsOf(walls)) {
    if (run.slant) { const w = run.slant, dx = w.b[0] - w.a[0], dz = w.b[1] - w.a[1]; L.panel.push([(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2, Math.hypot(dx, dz), w.t ?? 0.3, y0 - 0.15, wallH, Math.atan2(dz, dx)]); continue; }
    const { v, c, lo, hi, t } = run, len = hi - lo, mid = (lo + hi) / 2, H = run.h ?? wallH, base = y0 - 0.15, at = (u, off) => (v ? [c + off, u] : [u, c + off]), look1 = (u, s) => inside(ins, ...at(u, s * 0.6));
    let s = 0; for (const u of [mid, lo + 0.6, hi - 0.6]) if (!s) s = look1(u, 1) ? -1 : look1(u, -1) ? 1 : 0; if (!s) continue; // s: which way is out
    const put = (list, u0, u1, off, th, yb, h, tint) => { const [x, z] = at((u0 + u1) / 2, off * s); L[list].push(v ? [x, z, th, u1 - u0, base + yb, h, 0, tint] : [x, z, u1 - u0, th, base + yb, h, 0, tint]); };
    const e = t / 2, n = Math.max(1, Math.round(len / 3.4)), b = len / n, gaps = doors.filter((d) => Math.abs(d.a[v ? 0 : 1] - c) < 0.02 && Math.abs(d.b[v ? 0 : 1] - c) < 0.02).map((d) => [Math.min(d.a[v ? 1 : 0], d.b[v ? 1 : 0]), Math.max(d.a[v ? 1 : 0], d.b[v ? 1 : 0]), d]).filter((q) => q[1] > lo && q[0] < hi);
    put('band', lo - e, hi + e, 0.03, t + 0.1, 0, 0.42);
    const top = H - 0.42;
    for (let i = 0; i < n; i++) {
      const p = lo + i * b, q = p + b, P = i ? p : p - e, Q = i < n - 1 ? q : q + e, r = look1((p + q) / 2, -s), door = gaps.find((d) => d[1] > p + 0.05 && d[0] < q - 0.05); let kind = door ? 'glass' : b < 1.6 ? 'closed' : frontFor(r); const lit = rnd() < 0.62 ? '#ffffff' : '#20262a';
      if (kind === 'glass') {
        const m = Math.max(1, Math.round((q - p) / 1.5)), k = (q - p) / m, hd = H * 0.68; put('glass', p, q, 0.02, 0.05, 0.42, H - 0.42, lit); put('frame', P, Q, 0.03, 0.12, hd, 0.07); put('frame', P, Q, 0.03, 0.12, 0.42, 0.06); put('frame', P, Q, 0.03, 0.12, H - 0.1, 0.1);
        for (let j = 0; j <= m; j++) put('frame', p + j * k - 0.035, p + j * k + 0.035, 0.05, 0.16, 0.42, H - 0.42); continue;
      }
      if (kind === 'closed') { put('closed', P, Q, 0, t, 0.42, H - 0.42); if (i) put('joint', p - 0.018, p + 0.018, e, 0.01, 0.42, H - 0.42); continue; }
      const sill = kind === 'slot' ? H * 0.58 : Math.min(0.95, H * 0.24), head = Math.min(top, kind === 'slot' ? H * 0.8 : H * 0.78), w0 = p + b * 0.1, w1 = q - b * 0.1;
      put('panel', P, Q, 0, t, 0.42, sill - 0.42); put('panel', P, Q, 0, t, head, H - head); put('panel', P, w0, 0, t, sill, head - sill); put('panel', w1, Q, 0, t, sill, head - sill); if (i) put('joint', p - 0.014, p + 0.014, e, 0.01, 0.42, H - 0.42);
      put('glass', w0, w1, -0.02, 0.04, sill, head - sill, lit); put('frame', w0, w1, e - 0.03, 0.12, sill - 0.05, 0.05);
      for (const u of [w0 + 0.03, w0 + (w1 - w0) * 0.36, w1 - 0.03]) put('frame', u - 0.03, u + 0.03, 0.0, 0.09, sill, head - sill); put('frame', w0, w1, 0.0, 0.09, head - 0.05, 0.05); put('frame', w0, w1, 0.0, 0.09, sill, 0.05);
    }
    if (y0 < 0.5) for (const [d0, d1, d] of gaps) { // an entrance: a wide canopy on slim columns, and the doors themselves
      const wide = d1 - d0 >= 2 && d.kind !== 'roll', m = (d0 + d1) / 2, hw = wide ? Math.max(3.2, (d1 - d0) * 1.3) : (d1 - d0) / 2 + 0.5, deep = wide ? 3.6 : 1.3; put('canopy', m - hw, m + hw, e + deep / 2, deep, 3.05, 0.28); if (wide) for (const j of [-1, 1]) put('frame', m + j * (hw - 0.3) - 0.07, m + j * (hw - 0.3) + 0.07, e + deep - 0.35, 0.14, 0.15, 2.9);
      put('frame', d0 - 0.05, d1 + 0.05, 0.05, 0.2, 2.45, 0.12); for (const u of [d0, m, d1]) put('frame', u - 0.05, u + 0.05, 0.06, 0.2, 0.2, 2.3);
    }
  }
  for (const w of walls) if (!w.ext) { const dx = w.b[0] - w.a[0], dz = w.b[1] - w.a[1]; L.inner.push([(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2, Math.hypot(dx, dz), w.t ?? 0.12, y0 + 0.15, wallH - 0.3, Math.atan2(dz, dx)]); }
  for (const r of ins) { const [x, y, z, w, h, d] = r.box; L.ceiling.push([x + w / 2, z + d / 2, w, d, y + h - 0.28, 0.05]); }
  blocks(g, L.panel, surface(std(O.panel, 0.82), { of: 'concrete', size: 4, vary: 0.35, bump: 0.25 }), { cast: true }); blocks(g, L.band, surface(std(O.band, 0.85), { of: 'concrete', size: 3, vary: 0.5, bump: 0.3 }), { cast: true }); blocks(g, L.closed, surface(std(O.closed, 0.8), { of: 'concrete', size: 5, vary: 0.45, bump: 0.3 }), { cast: true });
  blocks(g, L.frame, std(O.frame, 0.4, 0.6), { cast: true }); blocks(g, L.canopy, std(O.band, 0.5, 0.1), { cast: true }); blocks(g, L.inner, std(O.inner, 0.9), { receive: true });
  blocks(g, L.ceiling, std(O.inner, 0.9, 0, { emissive: O.lit ? '#FFD9A6' : '#FFFFFF', emissiveIntensity: O.lit ? 1.6 : 0.25 }), { cast: true });
  blocks(g, L.glass, std(O.glass, 0.06, 0.88, { transparent: true, opacity: O.lit ? 0.4 : 0.52, depthWrite: false, envMapIntensity: 1.25 }), { receive: false, order: 2 });
  if (O.lit) blocks(g, L.glass.filter((q) => q[7] === '#ffffff'), new THREE.MeshBasicMaterial({ color: '#FFB765', transparent: true, opacity: 0.5, depthWrite: false }), { receive: false, order: 3 });
}

// ---------- roofs: every indoor room with nothing above it ----------
export function roofCells(rooms, above) {
  const a = rooms.filter((r) => !isOutdoorRoom(r)), up = above.filter((r) => !isOutdoorRoom(r)), xs = [...new Set([...a, ...up].flatMap((r) => [round(r.box[0]), round(r.box[0] + r.box[3])]))].sort((p, q) => p - q), zs = [...new Set([...a, ...up].flatMap((r) => [round(r.box[2]), round(r.box[2] + r.box[5])]))].sort((p, q) => p - q);
  const top = (i, j) => { if (i < 0 || j < 0 || i >= xs.length - 1 || j >= zs.length - 1) return null; const x = (xs[i] + xs[i + 1]) / 2, z = (zs[j] + zs[j + 1]) / 2, r = inside(a, x, z); return !r ? null : inside(up, x, z) ? Infinity : round(r.box[1] + r.box[4]); };
  const cells = [], edges = [];
  for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < xs.length - 1; i++) {
    const h = top(i, j); if (h == null || h === Infinity) continue; cells.push([xs[i], zs[j], xs[i + 1], zs[j + 1], h]);
    for (const [di, dj] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) { const o = top(i + di, j + dj); if (o === Infinity || (o != null && o >= h)) continue; const x = di < 0 ? xs[i] : xs[i + 1], z = dj < 0 ? zs[j] : zs[j + 1]; edges.push(di ? [x, zs[j], x, zs[j + 1], h] : [xs[i], z, xs[i + 1], z, h]); }
  }
  return { cells, edges };
}
export function buildRoof(g, { rooms, above, look, extra }) {
  const O = OUT[look], { cells, edges } = roofCells(rooms, above); if (!cells.length) return []; const roof = [], wall = [], cope = [];
  for (const [x0, z0, x1, z1, h] of cells) roof.push([(x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, h - 0.2, 0.22]);
  for (const [x0, z0, x1, z1, h] of edges) { const v = x0 === x1, l = v ? z1 - z0 : x1 - x0, b = [(x0 + x1) / 2, (z0 + z1) / 2]; wall.push([...b, v ? 0.34 : l + 0.34, v ? l + 0.34 : 0.34, h - 0.15, 0.95]); cope.push([...b, v ? 0.46 : l + 0.46, v ? l + 0.46 : 0.46, h + 0.8, 0.07]); }
  blocks(g, roof, surface(std(O.roof, 0.95), { of: 'concrete', size: 7, vary: 0.8, bump: 0.3 }), { cast: true }); blocks(g, wall, surface(std(O.panel, 0.82), { of: 'concrete', size: 4, vary: 0.35, bump: 0.25 }), { cast: true }); blocks(g, cope, std(O.cope, 0.45, 0.5), { cast: true });
  // Air handlers and vents on the larger roofs, kept off the helipad and the parapet
  const rnd = rng(cells.length * 31 + Math.round(cells[0][4])), pad = extra?.helipad, unit = [], fan = [], duct = [], groups = new Map(); for (const c of cells) (groups.get(c[4]) ?? groups.set(c[4], []).get(c[4])).push(c);
  const over = (x, z, m, h) => [[-m, -m], [m, -m], [-m, m], [m, m]].every(([p, q]) => cells.some((c) => c[4] === h && x + p >= c[0] && x + p <= c[2] && z + q >= c[1] && z + q <= c[3])), used = [];
  for (const [h, list] of groups) { const x0 = Math.min(...list.map((c) => c[0])), x1 = Math.max(...list.map((c) => c[2])), z0 = Math.min(...list.map((c) => c[1])), z1 = Math.max(...list.map((c) => c[3])), area = list.reduce((s, c) => s + (c[2] - c[0]) * (c[3] - c[1]), 0); let left = Math.min(9, Math.floor(area / 65));
    for (let k = 0; k < 160 && left > 0; k++) { const x = x0 + rnd() * (x1 - x0), z = z0 + rnd() * (z1 - z0); if (!over(x, z, 2.6, h) || (pad && above.length === 0 && Math.hypot(x - pad[0], z - pad[1]) < 11.5) || used.some((u) => Math.hypot(u[0] - x, u[1] - z) < 5)) continue; used.push([x, z]); left--; const big = rnd() < 0.55, w = big ? 3.4 : 1.9, d = big ? 2 : 1.7, t = big ? 1.75 : 1.2;
      unit.push([x, z, w, d, h + 0.2, t]); for (let i = 0; i < (big ? 2 : 1); i++) fan.push([x + (big ? (i - 0.5) * 1.5 : 0), z, h + 0.2 + t, big ? 0.6 : 0.62]); if (big) duct.push([x - w / 2 - 0.7, z, 1.4, 0.7, h + 0.2, 0.75]); duct.push([x, z, w + 0.3, d + 0.3, h + 0.02, 0.2]); } }
  blocks(g, unit, std('#C4C8C8', 0.5, 0.35), { cast: true }); blocks(g, duct, std('#A3A9AB', 0.45, 0.5), { cast: true });
  if (fan.length) { const k = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 0.16, 28), std('#23292C', 0.6, 0.3), fan.length), t = new THREE.Object3D(); fan.forEach(([x, z, y, r], i) => { t.position.set(x, y + 0.06, z); t.scale.set(r, 1, r); t.updateMatrix(); k.setMatrixAt(i, t.matrix); }); k.castShadow = true; k.raycast = () => {}; g.add(k); }
  return cells;
}
const canvas = (w, h, draw) => { const c = Object.assign(document.createElement('canvas'), { width: w, height: h }); draw(c.getContext('2d')); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
export function buildPad(g, [x, z, y], look) {
  const R = 7.4, tex = canvas(1024, 1024, (c) => { c.fillStyle = '#4a4f52'; c.fillRect(0, 0, 1024, 1024); c.strokeStyle = '#e9e8e2'; c.lineWidth = 26; c.beginPath(); c.arc(512, 512, 430, 0, 7); c.stroke(); c.lineWidth = 12; c.beginPath(); c.arc(512, 512, 250, 0, 7); c.stroke(); c.fillStyle = '#b3352b'; for (const [a, b, w, h] of [[404, 372, 52, 280], [568, 372, 52, 280], [404, 486, 216, 52]]) c.fillRect(a, b, w, h); });
  const m = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 0.3, 72), [std('#8D9294', 0.7), std('#ffffff', 0.85, 0, { map: tex }), std('#8D9294', 0.7)]); m.position.set(x, y + 0.75, z); m.castShadow = m.receiveShadow = true; m.raycast = () => {}; g.add(m);
  const legs = [], lamps = []; for (let i = 0; i < 8; i++) legs.push([x + 6 * Math.cos(i * Math.PI / 4), z + 6 * Math.sin(i * Math.PI / 4), 0.28, 0.28, y, 0.65]); for (let i = 0; i < 20; i++) lamps.push([x + 7.15 * Math.cos(i * Math.PI / 10), z + 7.15 * Math.sin(i * Math.PI / 10), 0.16, 0.16, y + 0.9, 0.1]);
  blocks(g, legs, std('#8A9093', 0.4, 0.6), { cast: true }); blocks(g, lamps, std('#DDE6DD', 0.4, 0, { emissive: '#8CFFB0', emissiveIntensity: look === 'dark' ? 4 : 0.1 }), {});
}
export function buildSign(g, { text, at: [x, y, z], h = 1.5, turn = 0, red }, look) {
  const px = 160, w = canvas(8, 8, () => {}); w.dispose(); const probe = document.createElement('canvas').getContext('2d'), font = `800 ${px}px Archivo, "Helvetica Neue", Arial, sans-serif`; probe.font = font; const W = Math.ceil(probe.measureText(text).width + 40), dark = look === 'dark', ink = red ? '#c22a20' : dark ? '#ffffff' : '#2a3236';
  const tex = canvas(W, px * 1.1, (c) => { c.font = font; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = ink; c.fillText(text, W / 2, px * 0.59); });
  const m = new THREE.Mesh(new THREE.PlaneGeometry((h * W) / (px * 1.1), h), std('#ffffff', 0.5, 0, { map: tex, transparent: true, alphaTest: 0.4, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: dark ? (red ? 3.2 : 1.6) : 0 })); m.position.set(x, y, z); m.rotation.y = turn; m.castShadow = true; m.raycast = () => {}; g.add(m);
}

// ---------- plants: one picture each, turned to the camera, chosen by viewing angle ----------
const sunDir = new THREE.Vector3(-0.55, 0.95, 0.5).normalize(), light = { uSun: { value: new THREE.Color() }, uSky: { value: new THREE.Color() }, uGround: { value: new THREE.Color() } };
const PLANT_COMMON = `attribute vec4 iAt; attribute vec4 iKind; uniform vec2 uEl; uniform vec3 uDir; varying vec2 vQ; varying vec3 vN; varying vec4 vPick; varying vec3 vTint;
  void place(vec3 eye, out vec3 world, out vec3 d){ vec3 c = iAt.xyz + vec3(0.0, iKind.z * iAt.w, 0.0); d = normalize(eye - c); vec3 r = normalize(cross(vec3(0.0, 1.0, 0.0), d + vec3(1e-4, 0.0, 0.0))), u = cross(d, r); vQ = position.xy; world = c + (r * position.x + u * position.y) * iKind.y * iAt.w; vN = r * position.x + u * position.y; }
  void pick(vec3 d){ float a = mod((atan(d.x, d.z) + iKind.w) / 6.2831853 * AZ, AZ), e = degrees(asin(clamp(d.y, -1.0, 1.0))); float f = e < uEl.x ? 0.0 : e < uEl.y ? (e - uEl.x) / (uEl.y - uEl.x) : 1.0 + min(1.0, (e - uEl.y) / (ELT - uEl.y)); vPick = vec4(a, f, iKind.x, 0.0); }`;
const PLANT_READ = `uniform sampler2D uSheet; varying vec2 vQ; varying vec3 vN; varying vec4 vPick; varying vec3 vTint;
  vec4 tile(float a, float e){ vec2 q = clamp(vQ * 0.5 + 0.5, 0.006, 0.994); return texture2D(uSheet, vec2((mod(a, AZ) + q.x) / AZ, 1.0 - (vPick.z * ELN + e + 1.0 - q.y) / ROWS)); }
  vec4 plant(){ float a = floor(vPick.x), fa = smoothstep(0.3, 0.7, fract(vPick.x)), e = min(floor(vPick.y), ELN - 2.0), fe = smoothstep(0.3, 0.7, vPick.y - e); return mix(mix(tile(a, e), tile(a + 1.0, e), fa), mix(tile(a, e + 1.0), tile(a + 1.0, e + 1.0), fa), fe); }`;
export function plants(list, dusk) { // list: { kind, x, y, z, s, turn, tint }
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = list.length;
  const at = new Float32Array(list.length * 4), kd = new Float32Array(list.length * 4), tn = new Float32Array(list.length); list.forEach((p, i) => { const k = TREES[p.kind]; at.set([p.x, p.y, p.z, p.s], i * 4); kd.set([k.row, k.r, k.c, p.turn ?? 0], i * 4); tn[i] = p.tint ?? 1; });
  g.setAttribute('iAt', new THREE.InstancedBufferAttribute(at, 4)); g.setAttribute('iKind', new THREE.InstancedBufferAttribute(kd, 4)); g.setAttribute('iTint', new THREE.InstancedBufferAttribute(tn, 1));
  const E = TREE_ANGLES.els, defines = { AZ: TREE_ANGLES.az.toFixed(1), ELN: E.length.toFixed(1), ELT: E.at(-1).toFixed(1), ROWS: TREE_ANGLES.rows.toFixed(1) }, sheet = picture(TREE_SHEET, { clamp: true }), base = { uSheet: { value: sheet }, uEl: { value: new THREE.Vector2(E[0], E[1]) }, uDir: { value: sunDir } };
  const m = new THREE.ShaderMaterial({ defines, fog: true, side: THREE.DoubleSide, alphaToCoverage: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, // coverage must not leave the page showing through
     uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...base, ...light },
    vertexShader: `#include <fog_pars_vertex>\nattribute float iTint;\n${PLANT_COMMON}\nvoid main(){ vec3 w, d; place(cameraPosition, w, d); pick(d); vN += d * sqrt(max(0.0, 1.0 - dot(position.xy, position.xy) * 0.7)) ; vTint = vec3(iTint, 1.0, 1.0); vec4 mvPosition = viewMatrix * vec4(w, 1.0); gl_Position = projectionMatrix * mvPosition;\n#include <fog_vertex>\n}`,
    fragmentShader: `#include <common>\n#include <fog_pars_fragment>\n${PLANT_READ}\nuniform vec3 uSun, uSky, uGround, uDir;\nvoid main(){ vec4 t = plant(); float al = clamp((t.a - 0.42) / max(fwidth(t.a), 0.0001) + 0.5, 0.0, 1.0); if (al < 0.05) discard; vec3 n = normalize(vN + vec3(0.0, 0.25, 0.0)); float s = clamp(dot(n, uDir) * 0.75 + 0.3, 0.0, 1.0); vec3 lit = mix(uGround, uSky, n.y * 0.5 + 0.5) + uSun * s * s; gl_FragColor = vec4(mix(vec3(dot(t.rgb, vec3(0.3, 0.6, 0.1))), t.rgb, 0.78) * vTint.x * lit, al);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n#include <fog_fragment>\n}` });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.raycast = () => {}; mesh.castShadow = true;
  mesh.customDepthMaterial = new THREE.ShaderMaterial({ defines, side: THREE.DoubleSide, uniforms: base, vertexShader: `${PLANT_COMMON}\nvoid main(){ vec3 w, d, c = iAt.xyz + uDir * 5000.0; place(c, w, d); pick(d); gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }`, fragmentShader: `#include <packing>\n${PLANT_READ}\nvoid main(){ if (plant().a < 0.45) discard; gl_FragColor = packDepthToRGBA(gl_FragCoord.z); }` });
  mesh.userData.noAO = true; return mesh;
}

// ---------- the ground round the buildings ----------
const box = (r, m = 0) => [r.box[0] - m, r.box[2] - m, r.box[0] + r.box[3] + m, r.box[2] + r.box[5] + m], hits = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
const HARD = new Set(['parking', 'outdoor', 'yard', 'plaza']);
// land: a landmark's ground (period.js): how far off the road is, and how high the ground stands. It has its own paths, so no driveway.
export function siteLayout(rooms, avoid = [], land = null) { // pure: where the road, the driveways, the lamps and the plants go. avoid: rectangles another site uses
  const out = rooms.filter(isOutdoorRoom), ins = rooms.filter((r) => !isOutdoorRoom(r) && (r.floor ?? 1) === 1), all = [...out, ...ins], X0 = Math.min(...all.map((r) => r.box[0])), Z0 = Math.min(...all.map((r) => r.box[2])), X1 = Math.max(...all.map((r) => r.box[0] + r.box[3])), Z1 = Math.max(...all.map((r) => r.box[2] + r.box[5]));
  const far = land?.setback ?? 9, lift = land?.at ?? (() => 0), road = [X0 - 170, Z1 + far, X1 + 170, Z1 + far + 7], drives = [];
  for (const r of out.filter((q) => HARD.has(String(q.archetype).toLowerCase()) && String(q.archetype).toLowerCase() !== 'plaza')) { const b = box(r), cx = (b[0] + b[2]) / 2, w = Math.min(7, (b[2] - b[0]) * 0.4), d = [cx - w / 2, b[3] - 0.1, cx + w / 2, road[1] + 0.1]; if (!ins.some((q) => hits(box(q, 1), d)) && !out.some((q) => q !== r && hits(box(q), d))) drives.push(d); }
  if (!drives.length && !land) { const p = (X0 + X1) / 2; if (!ins.some((q) => hits(box(q, 1), [p - 3, Z1, p + 3, road[1]]))) drives.push([p - 3, Z1 + 2, p + 3, road[1] + 0.1]); }
  const keep = [...avoid, ...(land ? [[X0 - (land.at ? 24 : 6), land.at ? Z0 - 34 : Z0, X1 + (land.at ? 24 : 6), road[1]]] : []), ...ins.map((r) => box(r, 5.2)), ...out.map((r) => box(r, 3.4)), [road[0], road[1] - 4.4, road[2], road[3] + 3], ...drives.map((d) => [d[0] - 3.4, d[1], d[2] + 3.4, d[3]])], rnd = rng(Math.round(X1 * 7 + Z1 * 3)), trees = [], free = (x, z) => !keep.some((k) => x > k[0] && x < k[2] && z > k[1] && z < k[3]);
  const add = (x, z, k, s) => trees.push({ kind: k, x, y: lift(x, z) - 0.1, z, s, turn: rnd() * 6.28, tint: 0.88 + rnd() * 0.3 });
  for (let x = X0 - 40; x < X1 + 40; x += 13) for (const z of [road[1] - 6.2, road[3] + 5.5]) { const px = x + rnd() * 2; if (free(px, z)) add(px, z, 'ash', 0.72 + rnd() * 0.2); }
  const clump = (x, z) => Math.sin(x * 0.055 + 1.3) * Math.cos(z * 0.06 - 0.7) + 0.5 * Math.sin(x * 0.13 - z * 0.09);
  for (let z = Z0 - 60; z < Z1 + 75; z += 8) for (let x = X0 - 75; x < X1 + 75; x += 8) { const px = x + rnd() * 6, pz = z + rnd() * 6, o = Math.max(X0 - px, px - X1, Z0 - pz, pz - Z1, 0); if (!free(px, pz) || clump(px, pz) + Math.min(1, o / 45) - (pz > road[3] ? 1.15 : 0.5) < rnd() * 1.1) continue; add(px, pz, rnd() < 0.62 ? 'oak' : 'ash', 0.75 + rnd() * 0.5); }
  for (let i = 0; i < 520; i++) { const a = rnd() * 6.2832, r = 120 + rnd() * rnd() * 260, x = (X0 + X1) / 2 + Math.cos(a) * (r + (X1 - X0) / 2), z = (Z0 + Z1) / 2 + Math.sin(a) * (r + (Z1 - Z0) / 2); if (free(x, z)) add(x, z, rnd() < 0.7 ? 'oak' : 'ash', 1 + rnd() * 0.7); }
  if (!land) for (const r of ins) for (const [ax, az, bx, bz, nx, nz] of [[r.box[0], r.box[2], r.box[0] + r.box[3], r.box[2], 0, -1], [r.box[0], r.box[2] + r.box[5], r.box[0] + r.box[3], r.box[2] + r.box[5], 0, 1], [r.box[0], r.box[2], r.box[0], r.box[2] + r.box[5], -1, 0], [r.box[0] + r.box[3], r.box[2], r.box[0] + r.box[3], r.box[2] + r.box[5], 1, 0]]) {
    const l = Math.hypot(bx - ax, bz - az); for (let u = 0.9; u < l - 0.5; u += 1.35) { const x = ax + ((bx - ax) * u) / l + nx * 1.25, z = az + ((bz - az) * u) / l + nz * 1.25; if (frontFor(r) !== 'glass' && !rooms.some((q) => { const b = box(q, 0.7); return q !== r && x > b[0] && x < b[2] && z > b[1] && z < b[3]; })) trees.push({ kind: 'hedge', x, y: 0.02, z, s: 0.62 + rnd() * 0.2, turn: rnd() * 6.28, tint: 0.9 + rnd() * 0.25 }); }
  }
  const lamps = []; for (let x = X0 - 55; x < X1 + 60; x += 27) if (!drives.some((d) => x > d[0] - 1.5 && x < d[2] + 1.5)) lamps.push([x, road[1] - 1.6, -Math.PI / 2]);
  for (const r of out) if (['stalls-cars', 'dock-yard', 'crossing', 'trailers'].includes(r.fixture)) { const [x0, z0, x1, z1] = box(r, 0.7); for (const [x, z, t] of [[x0, (z0 + z1) / 2, 0], [x1, (z0 + z1) / 2, Math.PI]]) if (!ins.some((q) => hits(box(q, 0.6), [x, z, x, z]))) lamps.push([x, z, t]); }
  return { road, drives, trees, lamps, bounds: [X0, Z0, X1, Z1] };
}
export function buildSite(g, rooms, look, avoid, land = null) {
  const O = OUT[look], { road, drives, trees, lamps } = siteLayout(rooms, avoid, land), up = land?.at ? land.at(road[0], road[3]) : 0, ins = rooms.filter((r) => !isOutdoorRoom(r) && (r.floor ?? 1) === 1), rect = ([a, b, c, d], y, h) => [(a + c) / 2, (b + d) / 2, c - a, d - b, y, h], all = g; if (up) { g = new THREE.Group(); g.position.y = up; all.add(g); }
  blocks(g, (land?.at ? [] : ins).map((r) => rect(box(r, 2.6), -0.11, 0.1)), surface(std(O.pavers, 0.9), { of: 'pavers', size: 2.4, vary: 0.8, bump: 0.6 })); const walk = [[road[0], road[1] - 2.6, road[2], road[1] - 0.6], [road[0], road[3] + 0.6, road[2], road[3] + 2.6]]; blocks(g, walk.map((r) => rect(r, -0.11, 0.13)), surface(std(O.kerb, 0.9), { of: 'concrete', size: 2, vary: 0.6, bump: 0.3 }));
  blocks(g, [road, ...drives].map((r, i) => rect(r, -0.11, i ? 0.17 : 0.05)), surface(std(O.asphalt, 0.95), { of: 'asphalt', size: 3, vary: 0.8, bump: 0.7 }));
  const paint = [], mid = (road[1] + road[3]) / 2; for (let x = road[0]; x < road[2]; x += 9) paint.push([x + 1.5, mid, 3, 0.13, -0.06, 0.012]); for (const z of [road[1] + 0.3, road[3] - 0.3]) paint.push([(road[0] + road[2]) / 2, z, road[2] - road[0], 0.12, -0.06, 0.012]); blocks(g, paint, std(O.paint, 0.8));
  const kerbs = []; for (const r of rooms) if (isOutdoorRoom(r) && !r.seating) {
    if (r.polygon) { r.polygon.forEach(([ax, az], i) => { const [bx, bz] = r.polygon[(i + 1) % r.polygon.length]; kerbs.push([(ax + bx) / 2, (az + bz) / 2, Math.hypot(bx - ax, bz - az) + 0.16, 0.16, -0.11, 0.28, Math.atan2(bz - az, bx - ax)]); }); continue; }
    const b = box(r); for (const [x0, z0, x1, z1] of [[b[0], b[1], b[2], b[1]], [b[0], b[3], b[2], b[3]], [b[0], b[1], b[0], b[3]], [b[2], b[1], b[2], b[3]]]) { const v = x0 === x1, cut = v ? [] : drives.filter((d) => Math.abs(d[1] + 0.1 - z0) < 0.3); let at = v ? z0 : x0; const end = v ? z1 : x1, piece = (p, q) => q - p > 0.1 && kerbs.push(v ? [x0, (p + q) / 2, 0.16, q - p + 0.16, -0.11, 0.28] : [(p + q) / 2, z0, q - p + 0.16, 0.16, -0.11, 0.28]); for (const d of cut) { piece(at, d[0]); at = d[2]; } piece(at, end); } }
  blocks(g, kerbs, surface(std(O.kerb, 0.9), { of: 'concrete', size: 2, vary: 0.5, bump: 0.2 }), { cast: true });
  if (O.lit) { // pools of light under the lamps, painted on the ground
    const t = canvas(128, 128, (c) => { const q = c.createRadialGradient(64, 64, 0, 64, 64, 64); q.addColorStop(0, 'rgba(255,214,150,0.75)'); q.addColorStop(0.4, 'rgba(255,196,120,0.28)'); q.addColorStop(1, 'rgba(255,180,100,0)'); c.fillStyle = q; c.fillRect(0, 0, 128, 128); }), k = new THREE.InstancedMesh(new THREE.PlaneGeometry(17, 17).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.55, fog: false }), lamps.length), o = new THREE.Object3D();
    lamps.forEach(([x, z, a], i) => { o.position.set(x + Math.cos(a) * 1.2, 0.1, z - Math.sin(a) * 1.2); o.updateMatrix(); k.setMatrixAt(i, o.matrix); }); k.raycast = () => {}; k.userData.noAO = true; g.add(k);
  }
  all.add(plants(lean.on ? trees.filter((_, i) => i % 3 === 0) : trees)); return { road, drives, lamps, up };
}

// ---------- sky and light ----------
const SKY_F = `varying vec3 vD; uniform float uDusk; uniform vec3 uDir; uniform float uPlain; uniform float uLean; uniform vec3 uFog;
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); } float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * vn(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.1; a *= 0.5; } return s; }
void main(){ vec3 d = normalize(vD); float y = max(d.y, 0.0); vec3 sd = uDusk > 0.5 ? normalize(vec3(-0.8, 0.02, 0.35)) : uDir; float sa = max(dot(d, sd), 0.0);
  vec3 day = mix(vec3(0.62, 0.75, 0.88), vec3(0.10, 0.27, 0.60), pow(y, 0.55)), dusk = mix(mix(vec3(0.17, 0.25, 0.36), vec3(0.98, 0.46, 0.20), 0.05 + 0.95 * pow(sa, 1.8)), vec3(0.022, 0.045, 0.125), pow(y, 0.38)); vec3 c = mix(day, dusk, uDusk);
  c += mix(vec3(1.0, 0.92, 0.78) * (0.35 * pow(sa, 12.0) + 3.0 * pow(sa, 900.0)), vec3(1.0, 0.45, 0.18) * 0.5 * pow(sa, 10.0), uDusk);
  if (d.y > 0.01 && uLean < 0.5) { vec2 p = d.xz / (d.y + 0.14) * 1.1; float n = fbm(p + 3.0), m = smoothstep(0.50, 0.78, n) * smoothstep(0.0, 0.16, d.y), l = clamp((n - fbm(p + 3.0 + sd.xz * 0.16)) * 3.0 + 0.6, 0.0, 1.0); c = mix(c, mix(mix(vec3(0.62, 0.68, 0.76), vec3(1.12, 1.09, 1.04), l), mix(vec3(0.10, 0.09, 0.15), vec3(0.62, 0.34, 0.28), l * (0.12 + 0.88 * sa)), uDusk), m * 0.85); }
  if (d.y < 0.0 && uPlain > 0.5) c = mix(vec3(0.20, 0.22, 0.16), vec3(0.03, 0.035, 0.035), uDusk);
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  if (uPlain < 0.5) gl_FragColor.rgb = mix(uFog, gl_FragColor.rgb, smoothstep(-0.005, 0.13, d.y)); // meets the ground in the colour of the haze
}`;
export function skyDome() {
  const u = { uDusk: { value: 0 }, uDir: { value: sunDir }, uPlain: { value: 0 }, uLean: { value: +lean.on }, uFog: { value: new THREE.Vector3() } }, mat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: u, vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; }', fragmentShader: SKY_F });
  const m = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), mat); m.frustumCulled = false; m.renderOrder = -10; m.raycast = () => {}; return m;
}
export const AIRLIGHT = { light: { fog: 0xB9CBDA, sun: 0xFFF0DA, sunI: 3.6, env: 0.95, exposure: 0.96 }, dark: { fog: 0x625C66, sun: 0x9DB4DC, sunI: 0.42, env: 0.95, exposure: 1.1 } };
export function plantLight(look) { const d = look === 'dark'; light.uSun.value.set(d ? '#3a4256' : '#fff0d6').multiplyScalar(d ? 0.6 : 2.1); light.uSky.value.set(d ? '#3b4a68' : '#a9c4e2'); light.uGround.value.set(d ? '#120f10' : '#56603f').multiplyScalar(d ? 1 : 0.7); }
export { sunDir as SUN_DIR };
