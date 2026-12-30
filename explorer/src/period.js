// The outsides of the famous buildings in landmarks.js: masonry fronts with sash and arched windows, columns, balustrades, hipped and mansard roofs, a steeple.
// It takes the place of buildFront and buildRoof (outside.js) for a building whose look names a landmark. Drawing only: the prediction reads none of it.
// Sizes follow the measured drawings where landmarks.js says so; mouldings, roofs above the eaves and planting are drawn by eye.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { surface, lean, OUT } from './outside.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), M4 = () => new THREE.Matrix4(), PI = Math.PI;
const std = (color, roughness = 0.8, metalness = 0, o = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, side: THREE.DoubleSide, ...o });

// ---------- finishes ----------
const PAINT = {
  'white-house': { wall: ['#F4F2EC', '#D8D3C8'], trim: ['#FBFAF6', '#E4DFD4'], base: ['#EFEDE6', '#D0CBC0'], roof: ['#8E9396', '#54595C'], rail: ['#FAF9F5', '#E0DBD0'], dark: ['#2B3134', '#15191B'] },
  'independence-hall': { wall: ['#96604C', '#7A4C3C'], trim: ['#F1EDE2', '#D9D2C2'], base: ['#C9C2B2', '#9C968A'], roof: ['#6E6A62', '#45433F'], rail: ['#F3EFE5', '#D9D2C2'], dark: ['#2C3431', '#161B19'] },
  'iolani-palace': { wall: ['#E3D9C4', '#C4B9A4'], trim: ['#EFE7D6', '#D2C8B4'], base: ['#D4C8B1', '#AEA391'], roof: ['#5F6468', '#3C4043'], rail: ['#E9E0CD', '#CBC0AB'], dark: ['#33302B', '#1A1815'] },
};
function finishes(name, look) {
  const k = look === 'dark' ? 1 : 0, P = PAINT[name], O = OUT[look], tex = (c, r, o) => surface(std(c, r), { of: 'concrete', ...o });
  return {
    wall: tex(P.wall[k], 0.86, name === 'independence-hall' ? { size: 3, vary: 0.5, bump: 0.3, pattern: 3 } : { size: 5, vary: 0.35, bump: 0.2, pattern: name === 'white-house' ? 0 : 4 }),
    base: tex(P.base[k], 0.88, { size: 4, vary: 0.45, bump: 0.3, pattern: 4 }), trim: tex(P.trim[k], 0.75, { size: 4, vary: 0.2, bump: 0.1 }), rail: std(P.rail[k], 0.7), roof: tex(P.roof[k], 0.8, { size: 3, vary: 0.6, bump: 0.3, pattern: 5 }),
    dark: std(P.dark[k], 0.45, 0.4), path: tex(O.pavers, 0.9, { size: 3, vary: 0.7, bump: 0.4 }), grass: surface(std(O.grass, 1), { of: 'grass', size: 4, vary: 0.75, bump: 0.6 }), door: std(k ? '#4A3A2C' : '#5F4835', 0.55), gold: std('#C9A24A', 0.35, 0.8), copper: std(k ? '#4F6B62' : '#7FA092', 0.6, 0.2),
    glass: std(k ? '#2A3236' : '#4E6068', 0.08, 0.75, { envMapIntensity: 1.3 }), lit: k ? std('#FFCF8A', 0.5, 0, { emissive: '#FFB765', emissiveIntensity: 1.25 }) : std('#5A6C74', 0.08, 0.75, { envMapIntensity: 1.3 }), blind: std(k ? '#E8CFA2' : '#D9D6CC', 0.9, 0, k ? { emissive: '#C98E4A', emissiveIntensity: 0.55 } : {}), lamp: std('#FFF4DC', 0.4, 0, { emissive: '#FFCB7D', emissiveIntensity: k ? 5 : 0.3 }),
    red: std('#A8313A', 0.8), blue: std('#2C3E66', 0.8), bronze: std('#5A4A34', 0.4, 0.7),
    water: std(k ? '#24343C' : '#6E97A6', 0.05, 0.6), bark: std('#8A7B68', 0.95), frond: std(k ? '#46572F' : '#7E9448', 0.7), relief: std(k ? '#A89D89' : '#C9BEA6', 0.9),
  };
}

// ---------- parts used many times ----------
const lathe = (pts, n = 18) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), n);
const merged = (list) => mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)).map((g) => { for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); return g; }));
const boxAt = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z);
const leaves = (n, r0, r1, y, h) => Array.from({ length: n }, (_, i) => { const g = new THREE.ConeGeometry(r0, h, 4, 1); g.rotateX(PI); g.translate(0, y + h / 2, r1); g.rotateY((i / n) * 2 * PI); return g; });
// Shapes 1 m high (columns, balusters) or in metres (palm); columns scale in width by their diameter.
const PARTS = {
  box: () => new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
  // a shaft with the slight swelling of a classical column; the capitals are separate because they do not stretch with the height
  shaft: () => lathe([[0.62, 0], [0.62, 0.015], [0.66, 0.02], [0.66, 0.035], [0.54, 0.045], [0.5, 0.055], [0.5, 0.35], [0.47, 0.65], [0.42, 0.97], [0.46, 0.975], [0.46, 0.99], [0.42, 1]], 24),
  ionic: () => merged([lathe([[0.42, 0], [0.5, 0.12], [0.58, 0.26], [0.58, 0.32]], 24), boxAt(1.3, 0.16, 1.02, 0, 0.44, 0), boxAt(1.22, 0.14, 0.94, 0, 0.3, 0), ...[-1, 1].flatMap((s) => [new THREE.CylinderGeometry(0.24, 0.24, 1.04, 16).rotateX(PI / 2).translate(s * 0.52, 0.22, 0), new THREE.CylinderGeometry(0.1, 0.1, 1.1, 10).rotateX(PI / 2).translate(s * 0.52, 0.22, 0)])]),
  corinthian: () => merged([lathe([[0.42, 0], [0.44, 0.1], [0.46, 0.5], [0.58, 0.85], [0.66, 0.95]], 20), ...leaves(8, 0.15, 0.5, 0.08, 0.42), ...leaves(8, 0.15, 0.58, 0.4, 0.42).map((g) => g.rotateY(PI / 8)), boxAt(1.42, 0.16, 1.42, 0, 0.95, 0)]),
  baluster: () => lathe([[0.3, 0], [0.3, 0.08], [0.16, 0.14], [0.42, 0.34], [0.4, 0.46], [0.17, 0.78], [0.16, 0.86], [0.3, 0.92], [0.3, 1]], 10),
  // one 0.6 m panel of cast-iron railing, 1 m high
  iron: () => merged([boxAt(0.6, 0.04, 0.05, 0, 0.04, 0), boxAt(0.6, 0.05, 0.07, 0, 0.9, 0), boxAt(0.6, 0.03, 0.04, 0, 0.72, 0), ...[-0.225, -0.075, 0.075, 0.225].map((x) => boxAt(0.022, 1.02, 0.022, x, 0.04, 0)), new THREE.TorusGeometry(0.16, 0.016, 5, 18).translate(-0.15, 0.4, 0), new THREE.TorusGeometry(0.16, 0.016, 5, 18).translate(0.15, 0.4, 0), new THREE.TorusGeometry(0.08, 0.014, 5, 14).translate(0, 0.4, 0)]),
  ball: () => new THREE.SphereGeometry(0.5, 14, 10),
  disc: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 36).rotateX(PI / 2),
  drum: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 40).translate(0, 0.5, 0),
  trunk: () => lathe([[0.32, 0], [0.24, 0.6], [0.2, 2], [0.17, 9], [0.2, 9.6], [0.1, 10]], 9),
  crown: () => { const p = []; for (let i = 0; i < 22; i++) { const a = (i / 22) * 2 * PI + (i % 3) * 0.13, up = i % 2 ? 1.15 : 0.5, L = 3.1 + (i % 4) * 0.25, c = Math.cos(a), s = Math.sin(a), at = (t) => [c * L * t, 10 + up * 1.7 * t - 2.7 * t * t, s * L * t], N = 26;
    for (let k = 0; k < N; k++) { const t = 0.05 + (k / N) * 0.95, A = at(t), B = at(t + 0.95 / N * 0.8), w = 0.72 * Math.sqrt(Math.sin(PI * Math.min(0.97, t * 0.85 + 0.12))); for (const q of [-1, 1]) p.push(...A, ...B, B[0] - s * w * q + c * 0.32, B[1] - w * 0.5 - 0.05, B[2] + c * w * q + s * 0.32); p.push(A[0] - s * 0.03, A[1], A[2] + c * 0.03, A[0] + s * 0.03, A[1], A[2] - c * 0.03, ...B); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals(); return g; },
};
const partCache = new Map(), part = (k) => partCache.get(k) ?? partCache.set(k, PARTS[k]()).get(k);

// Collects everything of one storey, then draws it in one mesh per shape and finish.
class Pen {
  constructor(g, mats) { this.g = g; this.mats = mats; this.many = new Map(); this.one = new Map(); }
  put(name, mat, m) { const k = `${name}|${mat}`; (this.many.get(k) ?? this.many.set(k, []).get(k)).push(m); }
  add(mat, geo, m) { if (m) geo.applyMatrix4(m); (this.one.get(mat) ?? this.one.set(mat, []).get(mat)).push(geo); }
  // A box from one corner to the other
  box(mat, x0, x1, y0, y1, z0, z1, F) { const m = M4().compose(V((x0 + x1) / 2, y0, (z0 + z1) / 2), new THREE.Quaternion(), V(Math.abs(x1 - x0), y1 - y0, Math.abs(z1 - z0))); this.put('box', mat, F ? F.clone().multiply(m) : m); }
  at(name, mat, x, y, z, sx, sy, sz, turn = 0) { this.put(name, mat, M4().compose(V(x, y, z), new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), turn), V(sx, sy, sz))); }
  done() {
    const mesh = (k) => { k.castShadow = k.receiveShadow = true; k.raycast = () => {}; this.g.add(k); };
    for (const [k, list] of this.many) { const [n, mat] = k.split('|'), i = new THREE.InstancedMesh(part(n).clone(), this.mats[mat], list.length); list.forEach((m, j) => i.setMatrixAt(j, m)); mesh(i); }
    for (const [mat, list] of this.one) mesh(new THREE.Mesh(merged(list), this.mats[mat]));
  }
}

// ---------- a wall seen from outside: u along it, v up, w out ----------
// Going from a to b the outside is on the right-hand side of the plan: left to right along the front nearest the viewer.
const face = (a, b, y = 0) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), m = M4().makeRotationY(Math.atan2(a[1] - b[1], b[0] - a[0])); m.setPosition(a[0], y, a[1]); return Object.assign(m, { L }); };
const around = ([x0, z0, x1, z1], y) => ({ s: face([x0, z1], [x1, z1], y), e: face([x1, z1], [x1, z0], y), n: face([x1, z0], [x0, z0], y), w: face([x0, z0], [x0, z1], y) });
const holePath = (o) => { const p = new THREE.Path(), l = o.u - o.w / 2, r = o.u + o.w / 2; p.moveTo(l, o.v); p.lineTo(r, o.v); if (o.arch === 'round') { p.lineTo(r, o.v + o.h - o.w / 2); p.absarc(o.u, o.v + o.h - o.w / 2, o.w / 2, 0, PI, false); } else if (o.arch) { const c = o.arch * o.w, R = (o.w * o.w / 4 + c * c) / (2 * c), a = Math.asin(o.w / 2 / R); p.lineTo(r, o.v + o.h - c); p.absarc(o.u, o.v + o.h - R, R, PI / 2 - a, PI / 2 + a, false); } else { p.lineTo(r, o.v + o.h); p.lineTo(l, o.v + o.h); } p.lineTo(l, o.v); return p; };
// A wall slab from v0 to v1 with openings { u, v, w, h, arch }; u is the middle, v the sill. arch: 'round', or the rise as a part of the width.
function wall(P, F, mat, u0, u1, v0, v1, t, holes = []) {
  const s = new THREE.Shape(); s.moveTo(u0, v0); s.lineTo(u1, v0); s.lineTo(u1, v1); s.lineTo(u0, v1); s.closePath(); s.holes = holes.map(holePath);
  P.add(mat, new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: 10 }).translate(0, 0, -t / 2), F);
}
let seed = 1; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
// The window itself, set back in its opening: glass, sash bars, sometimes a blind; and its surround on the face of the wall.
function window_(P, F, o, t, { bars = [3, 4], hood, trim = 'trim', key, sill = true, frame = 0.14, quoins } = {}) {
  const l = o.u - o.w / 2, r = o.u + o.w / 2, top = o.v + o.h, w = t / 2 - 0.16, round = o.arch === 'round', rise = round ? o.w / 2 : o.arch ? o.arch * o.w : 0;
  const g = new THREE.ShapeGeometry(new THREE.Shape(holePath(o).getPoints(10)), 10); P.add(rnd() < 0.6 ? 'lit' : 'glass', g.translate(0, 0, w - 0.03), F);
  if (rnd() < 0.55 && !round) P.box('blind', l + 0.05, r - 0.05, top - rise - o.h * (0.12 + rnd() * 0.3), top - rise, w - 0.028, w - 0.02, F);
  for (let i = 0; i <= bars[0]; i++) { const u = l + (o.w * i) / bars[0], e = i === 0 || i === bars[0] ? 0.045 : 0.017, d = Math.abs(u - o.u), h = round ? Math.sqrt(Math.max(0, (o.w / 2) ** 2 - d * d)) + o.h - o.w / 2 : o.h - (rise ? rise * (d / (o.w / 2)) ** 2 : 0); P.box('trim', u - e, u + e, o.v, o.v + h, w - 0.02, w + 0.03, F); }
  for (let j = 0; j <= bars[1]; j++) { const v = o.v + ((o.h - rise) * j) / bars[1], e = j * 2 === bars[1] || j === 0 ? 0.045 : 0.017; P.box('trim', l, r, v - e, v + e, w - 0.02, w + 0.035, F); }
  const f = t / 2; if (sill) P.box(trim, l - frame - 0.06, r + frame + 0.06, o.v - 0.16, o.v, f - 0.02, f + 0.14, F);
  if (frame) {
    if (rise) { const s = new THREE.Shape(holePath({ ...o, u: o.u, w: o.w + 2 * frame, h: o.h + frame, arch: round ? 'round' : o.arch }).getPoints(12)); s.holes = [holePath(o)]; P.add(trim, new THREE.ExtrudeGeometry(s, { depth: 0.07, bevelEnabled: false, curveSegments: 12 }).translate(0, 0, f), F); }
    else { P.box(trim, l - frame, l, o.v, top + frame, f, f + 0.07, F); P.box(trim, r, r + frame, o.v, top + frame, f, f + 0.07, F); P.box(trim, l, r, top, top + frame, f, f + 0.07, F); }
  }
  if (quoins) for (let v = o.v + 0.1; v < top - rise - 0.2; v += 0.62) for (const s of [-1, 1]) P.box(trim, o.u + s * (o.w / 2 + frame), o.u + s * (o.w / 2 + frame + 0.16), v, v + 0.3, f, f + 0.09, F);
  if (key) P.box(trim, o.u - 0.13, o.u + 0.13, top - 0.04, top + frame + 0.2, f, f + 0.16, F);
  if (hood) { const y = top + frame, a = o.w / 2 + frame + 0.14; P.box(trim, o.u - a, o.u + a, y + 0.12, y + 0.24, f, f + 0.26, F); for (const s of [-1, 1]) P.box(trim, o.u + s * (a - 0.1) - 0.08, o.u + s * (a - 0.1) + 0.08, y - 0.18, y + 0.12, f, f + 0.18, F);
    if (hood !== 'flat') { const s = new THREE.Shape(); if (hood === 'round') { s.moveTo(-a, 0); s.lineTo(a, 0); s.quadraticCurveTo(0, a * 0.62, -a, 0); } else { s.moveTo(-a, 0); s.lineTo(a, 0); s.lineTo(0, a * 0.42); s.closePath(); } P.add(trim, new THREE.ExtrudeGeometry(s, { depth: 0.24, bevelEnabled: false, curveSegments: 8 }).translate(o.u, y + 0.24, f), F); } }
}
function door(P, F, o, t, o2 = {}) { window_(P, F, o, t, { bars: [2, 1], sill: false, ...o2 }); const w = t / 2 - 0.12; P.box('door', o.u - o.w / 2 + 0.05, o.u + o.w / 2 - 0.05, o.v, o.v + Math.min(o.h * 0.72, 2.7), w, w + 0.05, F); P.box('dark', o.u - 0.012, o.u + 0.012, o.v, o.v + Math.min(o.h * 0.72, 2.7), w + 0.03, w + 0.06, F); }
// A cornice: stacked strips that step outwards, with small brackets under the last one. Along u0 to u1 of a face.
function cornice(P, F, u0, u1, v, out, h, { mat = 'trim', brackets = 0.7, t = 0 } = {}) {
  P.box(mat, u0 - out * 0.3, u1 + out * 0.3, v, v + h * 0.35, -0.3, t + out * 0.3, F); P.box(mat, u0 - out * 0.75, u1 + out * 0.75, v + h * 0.62, v + h * 0.8, -0.3, t + out * 0.75, F); P.box(mat, u0 - out, u1 + out, v + h * 0.8, v + h, -0.3, t + out, F); P.box(mat, u0 - out * 0.3, u1 + out * 0.3, v + h * 0.35, v + h * 0.62, -0.3, t + out * 0.25, F);
  if (brackets) { const n = Math.max(1, Math.round((u1 - u0) / brackets)); for (let i = 0; i <= n; i++) { const u = u0 + ((u1 - u0) * i) / n; P.box(mat, u - 0.07, u + 0.07, v + h * 0.36, v + h * 0.62, t, t + out * 0.68, F); } }
}
// Posts and balusters with a rail. style: 'stone' or 'iron'
function railing(P, F, u0, u1, v, h, { w = 0, style = 'stone', post = 3, mat = 'rail', ends = true } = {}) {
  const L = u1 - u0; if (L < 0.3) return; const n = Math.max(1, Math.round(L / post)), at = (u, name, sx, sy, m = mat) => P.put(name, m, F.clone().multiply(M4().compose(V(u, v + (name === 'baluster' ? 0.12 * h : 0), w), new THREE.Quaternion(), V(sx, sy, name === 'iron' ? 1 : sx))));
  if (style === 'iron') { const k = Math.max(1, Math.round(L / 0.6)); for (let i = 0; i < k; i++) at(u0 + (L * (i + 0.5)) / k, 'iron', L / k / 0.6, h, mat); return; }
  P.box(mat, u0, u1, v, v + 0.12 * h, w - 0.13, w + 0.13, F); P.box(mat, u0, u1, v + 0.86 * h, v + h, w - 0.15, w + 0.15, F);
  for (let i = 0; i <= n; i++) if (ends || (i && i < n)) { const u = u0 + (L * i) / n; P.box(mat, u - 0.2, u + 0.2, v, v + h * 1.04, w - 0.2, w + 0.2, F); }
  const k = Math.round(L / (lean.on ? 0.6 : 0.27)); for (let i = 0; i < k; i++) at(u0 + (L * (i + 0.5)) / k, 'baluster', 0.19, h * 0.74);
}
function column(P, x, y, z, h, d, order, turn = 0, mat = 'trim') { const c = d * (order === 'corinthian' ? 1.1 : 0.62); P.at('box', mat, x, y, z, d * 1.36, d * 0.16, d * 1.36, turn); P.at('shaft', mat, x, y + d * 0.16, z, d, h - c - d * 0.16, d); P.at(order, mat, x, y + h - c, z, d * (order === 'corinthian' ? 0.95 : 1), c / (order === 'corinthian' ? 1.11 : 0.6), d * (order === 'corinthian' ? 0.95 : 1), turn); }
// A row of arches carried on columns: the wall between the tops of the arches and v1. bays: [u0, u1] pairs; rise as a part of the width, or 'round'
function arcade(P, F, mat, bays, spring, rise, v1, w0, w1) {
  const s = new THREE.Shape(), a = bays[0][0], b = bays.at(-1)[1]; s.moveTo(a, v1); s.lineTo(a, spring);
  for (const [p, q] of bays) { s.lineTo(p, spring); const n = 12, W = q - p, R = rise === 'round' ? W / 2 : rise * W; for (let i = 1; i <= n; i++) { const t = i / n; s.lineTo(p + W * t, spring + R * Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2))); } }
  s.lineTo(b, spring); s.lineTo(b, v1); s.closePath(); P.add(mat, new THREE.ExtrudeGeometry(s, { depth: w1 - w0, bevelEnabled: false }).translate(0, 0, w0), F);
}
// ---------- roofs ----------
// A roof whose foot is one rectangle and whose top is another: hipped, mansard, or a flat-topped gable. curve bends the sides in, as on a French mansard.
function roof(P, mat, [a, b, c, d], y0, [e, f, g, h], y1, curve = 0) {
  const n = curve ? 7 : 1, ring = (i) => { const t = i / n, k = curve ? 1 - (1 - t) ** (1 + curve) : t, y = y0 + (y1 - y0) * t; return [[a + (e - a) * k, y, b + (f - b) * k], [c + (g - c) * k, y, b + (f - b) * k], [c + (g - c) * k, y, d + (h - d) * k], [a + (e - a) * k, y, d + (h - d) * k]]; }, p = [], tri = (...q) => p.push(...q.flat());
  for (let i = 0; i < n; i++) { const A = ring(i), B = ring(i + 1); for (let k = 0; k < 4; k++) { const j = (k + 1) % 4; tri(A[k], B[k], B[j], A[k], B[j], A[j]); } } const T = ring(n); tri(T[0], T[3], T[2], T[0], T[2], T[1]);
  const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); q.computeVertexNormals(); P.add(mat, q);
}
const prism = (P, mat, F, pts, w0, w1) => { const s = new THREE.Shape(pts.map(([u, v]) => new THREE.Vector2(u, v))); P.add(mat, new THREE.ExtrudeGeometry(s, { depth: w1 - w0, bevelEnabled: false }).translate(0, 0, w0), F); };
function pediment(P, F, u0, u1, v, h, w0, w1) { const m = (u0 + u1) / 2, k = 0.45; prism(P, 'wall', F, [[u0 + k, v], [u1 - k, v], [m, v + h - k * 0.5]], w0, w1 - 0.35); prism(P, 'roof', F, [[u0, v + 0.1], [u1, v + 0.1], [m, v + h + 0.1]], w0, w1 - 0.5);
  for (const [a, b] of [[u0, m], [u1, m]]) prism(P, 'trim', F, a < b ? [[a - 0.25, v], [a + 0.7, v], [b, v + h - 0.34], [b, v + h + 0.12]] : [[a + 0.25, v], [b, v + h + 0.12], [b, v + h - 0.34], [a - 0.7, v]], w0, w1); }
// Part of a ring, seen from above: angles from the x axis towards +z
function ring(P, mat, x, z, r0, r1, a0, a1, y0, y1, n = 40) { const s = new THREE.Shape(), pt = (r, i) => [r * Math.cos(a0 + ((a1 - a0) * i) / n), -r * Math.sin(a0 + ((a1 - a0) * i) / n)]; for (let i = 0; i <= n; i++) { const [p, q] = pt(r1, i); i ? s.lineTo(p, q) : s.moveTo(p, q); } for (let i = n; i >= 0; i--) s.lineTo(...pt(r0, i)); s.closePath(); P.add(mat, new THREE.ExtrudeGeometry(s, { depth: y1 - y0, bevelEnabled: false }).rotateX(-PI / 2).translate(x, y0, z)); }
// A curved side wall whose top falls evenly from y0 at angle a0 to y1 at a1
function slope(P, mat, x, z, r, t, a0, a1, y0, y1, n = 48) {
  const pos = [], idx = [], at = (i) => { const k = i / n, a = a0 + (a1 - a0) * k, y = y0 + (y1 - y0) * k; return [[r - t / 2, 0], [r - t / 2, y], [r + t / 2, y], [r + t / 2, 0]].map(([q, h]) => [x + q * Math.cos(a), h, z + q * Math.sin(a)]); }, quad = (a, b, c, d) => { const o = pos.length / 3; pos.push(...a, ...b, ...c, ...d); idx.push(o, o + 1, o + 2, o, o + 2, o + 3); }, turn = a1 > a0;
  for (let i = 0; i < n; i++) { const p = at(i), q = at(i + 1); for (let k = 0; k < 3; k++) turn ? quad(p[k], p[k + 1], q[k + 1], q[k]) : quad(q[k], q[k + 1], p[k + 1], p[k]); }
  const [p, q] = [at(0), at(n)]; turn ? (quad(...p.slice().reverse()), quad(...q)) : (quad(...p), quad(...q.slice().reverse()));
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2)); g.setIndex(idx); g.computeVertexNormals(); P.add(mat, g.toNonIndexed());
}
const drumOf = (P, mat, sides, r0, r1, x, y0, y1, z, turn = PI / sides) => P.add(mat, new THREE.CylinderGeometry(r1, r0, y1 - y0, sides, 1, false, turn).toNonIndexed().translate(x, (y0 + y1) / 2, z));
function steps(P, mat, F, u0, u1, n, rise, run, top, w0) { for (let i = 0; i < n; i++) P.box(mat, u0, u1, top - (i + 1) * rise - 0.6, top - (i + 1) * rise, w0 + i * run, w0 + (i + 1) * run + 0.03, F); }
function pole(P, x, y, z, h, flag) { P.at('drum', 'rail', x, y, z, 0.13, h, 0.13); P.at('ball', 'gold', x, y + h, z, 0.3, 0.3, 0.3); if (flag) { const t = y + h - 0.4, s = 0.12; for (let i = 0; i < 13; i++) P.box(i % 2 ? 'trim' : 'red', x + 0.06, x + 2.9, t - (i + 1) * s, t - i * s, z - 0.015, z + 0.015); P.box('blue', x + 0.06, x + 1.2, t - 7 * s, t, z - 0.02, z + 0.02); } }
const lantern = (P, x, y, z, h = 3.2) => { P.at('drum', 'dark', x, y, z, 0.1, h, 0.1); P.at('drum', 'dark', x, y, z, 0.34, 0.4, 0.34); P.at('ball', 'lamp', x, y + h + 0.15, z, 0.4, 0.5, 0.4); P.at('drum', 'dark', x, y + h + 0.36, z, 0.26, 0.1, 0.26); };
// A carved round panel: a rim, a sunk field and a flower. w is the middle of its depth d.
const rosette = (P, F, u, v, r, w, d) => { const D = (mat, x, y, q, from, k) => P.put('disc', mat, F.clone().multiply(M4().compose(V(x, y, from), new THREE.Quaternion(), V(q, q, k)))); D('trim', u, v, r, w, d); D('relief', u, v, r * 0.78, w + d / 2 + 0.01, 0.03); D('trim', u, v, r * 0.24, w + d / 2 + 0.03, 0.08); for (let i = 0; i < 8; i++) { const a = (i / 8) * 2 * PI; D('trim', u + Math.cos(a) * r * 0.25, v + Math.sin(a) * r * 0.25, r * 0.16, w + d / 2 + 0.03, 0.06); } };
const quoin = (P, F, u, v0, v1, w, s, mat = 'trim') => { let i = 0; for (let v = v0; v < v1 - 0.3; v += 0.46, i++) { const l = i % 2 ? 0.85 : 0.55; P.box(mat, s > 0 ? u : u - l, s > 0 ? u + l : u, v + 0.03, v + 0.43, w, w + 0.07, F); } };

// ---------- the lie of the land ----------
// at: height of the ground beside a building that stands on a slope or over a sunk basement. hole: the building and its moat. setback: metres to the road.
// top: height of the highest roof or spire, so that the camera fits it in. Only the drawing uses any of it.
const ease = (t) => { const k = Math.max(0, Math.min(1, t)); return k * k * (3 - 2 * k); };
export const LAND = {
  'white-house': { at: (x, z) => 4.95 * (1 - ease((z - 1) / 25)), hole: [0, 0, 51.2, 26], setback: 62, top: 24 },
  'iolani-palace': { at: () => 2.72, hole: [-1.85, -1.85, 44.4, 32.1], setback: 42, top: 30 },
  'independence-hall': { setback: 7, top: 49 },
};
export function buildLand(g, look, name) {
  const L = LAND[name]; if (!L?.at) return; const [x0, z0, x1, z1] = L.hole, line = (a, b) => { const s = new Set([a, b]); for (let v = a - 380; v < b + 380; v += Math.abs(v - (a + b) / 2) < 70 ? 2.5 : 14) if (v < a - 1 || v > b + 1 || (v > a + 1 && v < b - 1)) s.add(v); return [...s].sort((p, q) => p - q); }, X = line(x0, x1), Z = line(z0, z1), p = [], P = new Pen(g, finishes(name, look));
  for (let j = 0; j + 1 < Z.length; j++) for (let i = 0; i + 1 < X.length; i++) { const [a, b, c, d] = [X[i], Z[j], X[i + 1], Z[j + 1]], mx = (a + c) / 2, mz = (b + d) / 2; if (mx > x0 && mx < x1 && mz > z0 && mz < z1) continue; const h = (x, z) => [x, L.at(x, z) - 0.1, z]; p.push(...h(a, b), ...h(a, d), ...h(c, d), ...h(a, b), ...h(c, d), ...h(c, b)); }
  const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); q.computeVertexNormals(); P.add('grass', q); GROUNDS[name]?.(P, L); P.done();
}

// ---------- ʻIolani Palace ----------
function iolani(at, cut, fh) {
  const Y1 = fh, Y2 = 2 * fh, Y3 = 3 * fh, T = 0.6, B = [0, 0, 42.55, 30.25], IN = [3.84, 3.86, 38.71, 26.39], C0 = 16.9, C1 = 25.65, mid = (C0 + C1) / 2, tw = 4.55;
  { // basement: a rusticated wall with low arched windows, half below the lawn
    const P = at(1), F = around(B, 0); for (const [k, f] of Object.entries(F)) { const long = k === 's' || k === 'n', us = long ? [2.3, 6.1, 9.2, 12.3, 15.2, 27.35, 30.25, 33.35, 36.45, 40.25] : [2.3, 6.4, 9.9, 20.35, 23.85, 27.95], hs = us.map((u) => ({ u, v: 1.2, w: 1.45, h: 2.9, arch: 0.2 })); const d = long ? [] : [{ u: 15.1, v: 0.15, w: 1.9, h: 3, arch: 0.2 }]; wall(P, f, 'base', 0, f.L, -0.1, Y1 - 0.25, T, [...hs, ...d]); hs.forEach((o) => window_(P, f, o, T, { bars: [2, 4], key: true, frame: 0.2, trim: 'base' })); d.forEach((o) => door(P, f, o, T)); P.box('trim', -0.25, f.L + 0.25, Y1 - 0.3, Y1, -0.35, 0.45, f); for (let u = 4.6; u < f.L - 4; u += long ? 3.07 : 3.5) if (!long || u < C0 || u > C1) P.box('base', u - 0.35, u + 0.35, 0, Y1 - 0.3, 0.3, 0.42, f); }
    const s = around([0, 0, 42.55, 30.25], 0); for (const [f, w0] of [[s.s, 0.3], [s.n, 0.3]]) { steps(P, 'base', f, C0 + 0.8, C1 - 0.8, 14, 0.177, 0.42, Y1, w0 + 0.3); for (const u of [C0 + 0.35, C1 - 0.35]) { prism(P, 'base', f.clone().multiply(M4().makeRotationY(-PI / 2).setPosition(u + 0.45, 0, 0)), [[0.3, -0.1], [7.6, -0.1], [7.6, Y1 - 2.3], [6.6, Y1 - 2.2], [0.9, Y1 + 0.35], [0.3, Y1 + 0.35]], 0, 0.9); const q = V(u, Y1 - 2.3, 7).applyMatrix4(f); P.at('box', 'base', q.x, q.y, q.z, 1.1, 0.5, 1.1); lantern(P, q.x, q.y + 0.5, q.z, 2.6); } }
  }
  for (const [f, y] of [[2, Y1], [3, Y2]]) {
    const P = at(f), up = f === 3, IFr = around(IN, y), slab = up ? 'trim' : 'path';
    for (const [k, F] of Object.entries(IFr)) { // the wall behind the veranda: tall windows and doors with quoined surrounds
      const long = k === 's' || k === 'n', bay = long ? 3.07 : 3.5, us = []; if (long) { for (let i = 0; i < 4; i++) { us.push(4.55 + (i + 0.5) * bay - 3.84, 25.65 + (i + 0.5) * bay - 3.84); } } else for (let i = 0; i < 6; i++) us.push(4.6 + (i + 0.5) * bay - 3.86);
      const hs = us.map((u) => ({ u, v: 0.75, w: 1.35, h: 3.05, arch: 0.18 })), ds = long ? (up ? [{ u: mid - 3.84, v: 0.05, w: 1.9, h: 3.5, arch: 0.2 }] : [-2.9, 0, 2.9].map((d) => ({ u: mid - 3.84 + d, v: 0.05, w: d ? 1.4 : 2, h: d ? 3.3 : 3.8, arch: 'round' }))) : [];
      if (up && long) hs.push(...[-2.9, 2.9].map((d) => ({ u: mid - 3.84 + d, v: 0.75, w: 1.35, h: 3.05, arch: 0.18 }))); wall(P, F, 'wall', 0, F.L, 0, fh, 0.56, [...hs, ...ds]); hs.forEach((o) => window_(P, F, o, 0.56, { bars: [2, 2], key: true, quoins: true })); ds.forEach((o) => door(P, F, o, 0.56, { key: true, frame: 0.2 }));
    }
    P.box(slab, 0.2, 42.35, y + fh - 0.42, y + fh - 0.3, 0.2, 30.05); // veranda ceilings
    if (up) P.box('trim', 0.1, 42.45, y - 0.3, y + 0.08, 0.1, 30.15);
    const OF = around(B, y); for (const [k, F] of Object.entries(OF)) { // the arcades between the towers
      const long = k === 's' || k === 'n', runs = long ? [[tw, C0, 4], [C1, 42.55 - tw, 4]] : [[tw, 30.25 - tw, 6]], sp = 3.35, w0 = -0.62, w1 = -0.22;
      for (const [a, b, n] of runs) { const L = (b - a) / n, bays = Array.from({ length: n }, (_, i) => [a + i * L + 0.12, a + (i + 1) * L - 0.12]); arcade(P, F, 'wall', bays, sp, 0.17, fh, w0, w1); arcade(P, F, 'trim', bays.map(([p, q]) => [p - 0.0, q + 0.0]), sp + 0.02, 0.17, sp + 0.85, w1, w1 + 0.05); P.box('trim', a, b, fh - 0.55, fh - 0.35, w0, w1 + 0.14, F);
        for (let i = 0; i <= n; i++) { const e = i === 0 ? 0.22 : i === n ? -0.22 : 0, q = V(a + i * L + e, 0, -0.42).applyMatrix4(F); P.at('box', 'trim', q.x, y, q.z, 0.62, 0.85, 0.62); column(P, q.x, y + 0.85, q.z, sp - 0.85, 0.36, 'corinthian'); if (i < n) railing(P, F, a + i * L + 0.34, a + (i + 1) * L - 0.34, 0.05, 0.85, { w: -0.42, style: up ? 'iron' : 'stone', ends: false, post: 9 }); if (i < n) P.box('trim', a + (i + 0.5) * L - 0.14, a + (i + 0.5) * L + 0.14, sp + 0.17 * L - 0.1, sp + 0.17 * L + 0.4, w1, w1 + 0.16, F); }
      }
      if (long) { // the central tower: paired columns, arches, quoined corners
        const m = mid, bays = [[C0 + 0.95, m - 2.05], [m - 1.45, m + 1.45], [m + 2.05, C1 - 0.95]]; for (const u of [C0, C1 - 0.95]) { P.box('wall', u, u + 0.95, 0, fh, -1, 0.35, F); for (let v = 0.1; v < fh - 0.4; v += 0.52) P.box('trim', u - 0.03, u + 0.98, v, v + 0.36, 0.3, 0.45, F); }
        arcade(P, F, 'wall', [[C0 + 0.95, m - 1.75], [m - 1.75, m + 1.75], [m + 1.75, C1 - 0.95]].map(([a, b], i) => (i === 1 ? [a + 0.35, b - 0.35] : i ? [a + 0.35, b] : [a, b - 0.35])), sp - 0.1, up ? 0.14 : 0.45, fh, -0.5, 0.22); P.box('trim', C0, C1, fh - 0.5, fh - 0.2, -0.5, 0.42, F);
        for (const u of [m - 2.05, m - 1.45, m + 1.45, m + 2.05, C0 + 1.15, C1 - 1.15]) { const q = V(u, 0, -0.1).applyMatrix4(F); if (up) P.at('box', 'trim', q.x, y, q.z, 0.56, 0.85, 0.56); column(P, q.x, y + (up ? 0.85 : 0), q.z, sp - 0.1 - (up ? 0.85 : 0), 0.34, 'corinthian'); } if (up) for (const [a, b] of bays) railing(P, F, a + 0.1, b - 0.1, 0.05, 0.85, { w: -0.1, style: 'iron' });
      }
      for (const u of [0, F.L - tw]) { const o = { u: u + tw / 2, v: 0.95, w: 1.25, h: 2.95, arch: 'round' }; wall(P, F, 'wall', u, u + tw, 0, fh, T, [o]); window_(P, F, o, T, { bars: [2, 2], key: true, frame: 0.24, quoins: true }); for (let v = 0.1; v < fh - 0.4; v += 0.52) for (const s of [0, tw - 0.8]) P.box('trim', u + s - 0.05, u + s + 0.85, v, v + 0.36, 0.28, 0.42, F); P.box('trim', u + 1.4, u + tw - 1.4, 0.15, 0.55, 0.28, 0.36, F); }
    }
    for (const [x, z] of [[tw, tw], [42.55 - tw, tw], [tw, 30.25 - tw], [42.55 - tw, 30.25 - tw]]) { P.box('wall', x - 0.25, x + 0.25, y, y + fh, z < 15 ? 0.3 : z, z < 15 ? z : 29.95); P.box('wall', x < 20 ? 0.3 : x, x < 20 ? x : 42.25, y, y + fh, z - 0.25, z + 0.25); }
  }
  const P = at(3), F = around(B, Y3 - 0.6); for (const f of Object.values(F)) { cornice(P, f, 0, f.L, 0, 0.75, 1.15, { t: 0.32, brackets: 0.77 }); railing(P, f, tw, f.L - tw, 1.15, 1.05, { w: 0, post: 3.1 }); }
  const yt = Y3 + 0.5; P.box('roof', 0.3, 42.25, yt - 0.1, yt, 0.3, 29.95); roof(P, 'roof', [1.6, 1.6, 40.95, 28.65], yt + 0.35, [12.5, 11.2, 30.05, 19.05], yt + 4.4); P.box('trim', 12.3, 30.25, yt + 4.35, yt + 4.6, 11, 19.25);
  for (const [x, z] of [[0, 0], [42.55 - tw, 0], [0, 30.25 - tw], [42.55 - tw, 30.25 - tw]]) { // corner towers
    const r = [x + 0.1, z + 0.1, x + tw - 0.1, z + tw - 0.1], cx = x + tw / 2, cz = z + tw / 2; P.box('trim', x, x + tw, yt, yt + 1.15, z, z + tw); P.box('trim', x - 0.15, x + tw + 0.15, yt + 1.15, yt + 1.32, z - 0.15, z + tw + 0.15); roof(P, 'roof', r, yt + 1.32, [x + 0.95, z + 0.95, x + tw - 0.95, z + tw - 0.95], yt + 3.9, 0.9); P.box('trim', x + 0.8, x + tw - 0.8, yt + 3.85, yt + 4.05, z + 0.8, z + tw - 0.8); P.box('trim', x + 0.6, x + tw - 0.6, yt + 4.05, yt + 4.25, z + 0.6, z + tw - 0.6); pole(P, cx, yt + 4.25, cz, 7.2);
    for (const f of Object.values(around([x, z, x + tw, z + tw], yt + 1.3))) { rosette(P, f, tw / 2, 1.2, 1.5, -0.62, 0.8); P.box('trim', tw / 2 - 0.9, tw / 2 + 0.9, 0, 0.5, -0.9, -0.18, f); }
  }
  for (const s of [0, 1]) { // the taller towers over the two entrances
    const z0 = s ? 30.25 - 6.4 : 0, r = [C0, z0, C1, z0 + 6.4], q = around(r, yt); for (const [k, f] of Object.entries(q)) { const L = f.L, us = L > 7 ? [-2.55, -0.85, 0.85, 2.55] : [-1.2, 1.2], hs = us.map((d) => ({ u: L / 2 + d, v: 1.35, w: 1.05, h: 2.5, arch: 'round' })); wall(P, f, 'wall', 0, L, 0, 5, 0.5, hs); hs.forEach((o) => window_(P, f, o, 0.5, { bars: [2, 2], key: true, frame: 0.16 })); P.box('trim', 0, L, 0.95, 1.2, 0.2, 0.42, f); for (const u of [0, L - 0.75]) for (let v = 0.1; v < 4.6; v += 0.52) P.box('trim', u - 0.04, u + 0.79, v, v + 0.36, 0.22, 0.38, f); cornice(P, f, 0, L, 4.55, 0.6, 0.85, { t: 0.25, brackets: 0.6 });
      rosette(P, f, L / 2, 6.05, 2.5, -0.6, 1.6); P.box('trim', L / 2 - 1.25, L / 2 + 1.25, 5.3, 6.05, -1.5, 0.2, f); }
    const y = yt + 5.4; roof(P, 'roof', [r[0], r[1], r[2], r[3]], y, [r[0] + 1.5, r[1] + 1.3, r[2] - 1.5, r[3] - 1.3], y + 4.3, 0.9); P.box('trim', r[0] + 1.3, r[2] - 1.3, y + 4.25, y + 4.5, r[1] + 1.1, r[3] - 1.1); P.box('trim', r[0] + 1.05, r[2] - 1.05, y + 4.5, y + 4.75, r[1] + 0.85, r[3] - 0.85); if (s) pole(P, (C0 + C1) / 2, y + 4.75, z0 + 3.2, 8.5);
  }
  for (const f of [2, 3]) for (const F2 of Object.values(around(B, (f - 1) * fh + 0.15))) for (let u = tw; u <= F2.L - tw + 0.1; u += F2.L > 35 ? 3.07 : 3.5) { const q = V(u, 0, -0.42).applyMatrix4(F2); if (F2.L > 35 && u > C0 - 0.5 && u < C1 + 0.5) continue; cut(f).at('drum', 'trim', q.x, q.y, q.z, 0.4, 1.5, 0.4); }
}

// ---------- Independence Hall ----------
function independence(at, cut, fh) { // the front (north) faces +z
  const X0 = 5.4, X1 = 38.6, Z0 = 38.9, Z1 = 52.15, T = 0.6, B = [X0, Z0, X1, Z1], L = X1 - X0, axes = [-13.78, -10.29, -6.8, -3.28, 0, 3.28, 6.8, 10.29, 13.78], H = 2 * fh, tx0 = 17.2, tx1 = 26.8, tz0 = 29.7;
  for (const f of [1, 2]) { const P = at(f), y = (f - 1) * fh, F = around(B, y);
    for (const k of ['s', 'n']) { const back = k === 'n', us = axes.map((a) => L / 2 + a).filter((u, i) => !(back && Math.abs(axes[i]) < 4)), hs = us.filter((u) => f === 2 || back || Math.abs(u - L / 2) > 1).map((u) => ({ u, v: 1.26, w: 1.42, h: f === 1 ? 3.3 : 2.95, arch: 0.1 })), ds = f === 1 && !back ? [{ u: L / 2, v: 0.35, w: 1.9, h: 4.1, arch: 'round' }] : []; wall(P, F[k], 'wall', 0, L, 0, fh, T, [...hs, ...ds]); hs.forEach((o) => { window_(P, F[k], o, T, { bars: [4, 6], key: true, frame: 0.07 }); if (!back) P.box('trim', o.u - 0.85, o.u + 0.85, o.v + o.h + 0.42, o.v + o.h + 0.42 + (f === 1 ? 0.9 : 0.5), 0.3, 0.34, F[k]); }); ds.forEach((o) => { door(P, F[k], o, T, { frame: 0.3, key: true, hood: 'peak' }); steps(P, 'base', F[k], o.u - 1.8, o.u + 1.8, 2, 0.17, 0.4, 0.35, 0.3); }); }
    for (const k of ['e', 'w']) { const hs = f === 2 ? [] : [], F1 = F[k]; wall(P, F1, 'wall', 0, F1.L, 0, fh, T, hs); }
    for (const F1 of Object.values(F)) { P.box('trim', -0.1, F1.L + 0.1, fh - 0.32, fh, 0.2, 0.4, F1); if (f === 1) P.box('base', -0.1, F1.L + 0.1, -0.1, 0.75, 0.2, 0.42, F1); for (const [u, s] of [[-0.3, 1], [F1.L + 0.3, -1]]) quoin(P, F1, u, f === 1 ? 0.75 : 0, fh - 0.35, 0.3, s); }
    const TF = around([tx0, tz0, tx1, Z0], y); for (const k of ['n', 'e', 'w']) { const F1 = TF[k], M = F1.L / 2, hs = k === 'n' && f === 2 ? [{ u: M - 1.75, v: 1.4, w: 0.8, h: 2.7 }, { u: M, v: 1.4, w: 1.6, h: 3.9, arch: 'round' }, { u: M + 1.75, v: 1.4, w: 0.8, h: 2.7 }] : [{ u: M - 2.2, v: 1.3, w: 1.2, h: 3.1, arch: 0.1 }, { u: M + 2.2, v: 1.3, w: 1.2, h: 3.1, arch: 0.1 }], ds = k === 'n' && f === 1 ? [{ u: M, v: 0.3, w: 1.7, h: 3.9, arch: 'round' }] : []; wall(P, F1, 'wall', 0, F1.L, 0, fh, T, [...hs, ...ds]); hs.forEach((o) => window_(P, F1, o, T, { bars: [3, 5], frame: k === 'n' && f === 2 ? 0.22 : 0.08, key: true })); ds.forEach((o) => door(P, F1, o, T, { frame: 0.32, hood: 'peak' })); P.box('trim', -0.1, F1.L + 0.1, fh - 0.32, fh, 0.2, 0.42, F1); if (f === 1) P.box('base', -0.1, F1.L + 0.1, -0.1, 0.75, 0.2, 0.44, F1); for (const [u, s] of [[-0.3, 1], [F1.L + 0.3, -1]]) quoin(P, F1, u, f === 1 ? 0.75 : 0, fh - 0.35, 0.3, s); } }
  const P = at(2), F = around(B, H), zm = (Z0 + Z1) / 2, ry = H + 4.1, zr = 2.1; for (const k of ['s', 'n']) cornice(P, F[k], 0, L, -0.1, 0.65, 0.85, { t: 0.3, brackets: 0.42 });
  roof(P, 'roof', [X0 + 0.1, Z0 - 0.35, X1 - 0.1, Z1 + 0.35], H + 0.7, [X0 + 0.1, zm - zr, X1 - 0.1, zm + zr], ry);
  for (const [k, x] of [['e', X1], ['w', X0]]) { const f = around(B, 0)[k], W = f.L, m = W / 2; prism(P, 'wall', f, [[-0.2, H], [W + 0.2, H], [m + zr + 0.3, ry + 0.25], [m - zr - 0.3, ry + 0.25]], -0.3, 0.3); for (const s of [-1, 1]) { prism(P, 'trim', f, s < 0 ? [[-0.4, H + 0.5], [m - zr - 0.3, ry + 0.2], [m - zr - 0.3, ry + 0.5], [-0.5, H + 0.8]] : [[W + 0.4, H + 0.5], [W + 0.5, H + 0.8], [m + zr + 0.3, ry + 0.5], [m + zr + 0.3, ry + 0.2]], -0.4, 0.42); const u = m + s * (zr + 0.9); P.box('wall', u - 0.85, u + 0.85, H, ry + 2.7, -0.55, 0.5, f); P.box('trim', u - 0.98, u + 0.98, ry + 2.7, ry + 2.95, -0.68, 0.63, f); P.box('wall', u - 0.8, u + 0.8, ry + 2.95, ry + 3.15, -0.5, 0.45, f); } // paired chimneys joined by a wall with an arch in it
      arcade(P, f, 'wall', [[m - zr - 0.1, m + zr + 0.1]], ry + 0.4, 0.36, ry + 2.5, -0.3, 0.25); P.box('trim', m - zr - 0.1, m + zr + 0.1, ry + 2.5, ry + 2.7, -0.4, 0.35, f); void x; }
  const deck = around([X0 + 0.9, zm - zr, X1 - 0.9, zm + zr], ry); railing(P, deck.s, 0, deck.s.L, 0, 1.15, { post: 3.6 }); railing(P, deck.n, 0, deck.n.L, 0, 1.15, { post: 3.6 }); P.box('trim', X0 + 0.3, X1 - 0.3, ry - 0.05, ry + 0.06, zm - zr - 0.2, zm + zr + 0.2);
  // the tower goes on in brick, then in white-painted wood
  const cx = (tx0 + tx1) / 2, cz = (tz0 + Z0) / 2, sq = (h) => [cx - h, cz - h, cx + h, cz + h]; let y = H; const TF = around([tx0, tz0, tx1, Z0], y), bh = 7.2;
  for (const f of Object.values(TF)) { const m = f.L / 2, hs = [{ u: m, v: 2.4, w: 1.7, h: 3.3, arch: 'round' }]; wall(P, f, 'wall', 0, f.L, 0, bh, T, hs); hs.forEach((o) => window_(P, f, o, T, { bars: [4, 5], key: true, frame: 0.2 })); P.box('trim', -0.1, f.L + 0.1, 1.5, 1.8, 0.2, 0.42, f); for (const [u, s] of [[-0.3, 1], [f.L + 0.3, -1]]) quoin(P, f, u, 0, bh, 0.3, s); cornice(P, f, 0, f.L, bh, 0.6, 0.9, { t: 0.3, brackets: 0.45 }); } y += bh + 0.9; P.box('trim', tx0, tx1, y - 0.2, y, tz0, Z0);
  for (const f of Object.values(around([tx0 + 0.2, tz0 + 0.2, tx1 - 0.2, Z0 - 0.2], y))) railing(P, f, 0, f.L, 0, 1.1, { post: 3 });
  { const h = 3.15, s = 5.2; for (const f of Object.values(around(sq(h), y))) { const m = f.L / 2; wall(P, f, 'trim', 0, f.L, 0, s, 0.3, []); for (const u of [0.45, f.L - 0.45]) P.box('rail', u - 0.32, u + 0.32, 0, s, 0.1, 0.32, f); const D = (mat, r, w, d) => P.put('disc', mat, f.clone().multiply(M4().compose(V(m, 2.9, w), new THREE.Quaternion(), V(r, r, d)))); D('rail', 3.2, 0.18, 0.2); D('dark', 2.8, 0.25, 0.14); D('rail', 2.55, 0.29, 0.1); D('dark', 0.2, 0.36, 0.08); P.box('dark', m - 0.035, m + 0.035, 2.9, 3.85, 0.34, 0.38, f); P.box('dark', m, m + 0.72, 2.86, 2.94, 0.34, 0.38, f); for (let i = 0; i < 12; i++) { const a = (i / 12) * 2 * PI; P.box('dark', m + Math.sin(a) * 1.08 - 0.04, m + Math.sin(a) * 1.08 + 0.04, 2.9 + Math.cos(a) * 1.08 - 0.07, 2.9 + Math.cos(a) * 1.08 + 0.07, 0.33, 0.36, f); } cornice(P, f, 0, f.L, s, 0.5, 0.7, { t: 0.15, brackets: 0.35 }); } y += s + 0.7; P.box('trim', cx - h, cx + h, y - 0.1, y, cz - h, cz + h); }
  const oct = (r, s, sp, d) => { for (let i = 0; i < 8; i++) { const a = (i + 0.5) * PI / 4, b = a + PI / 4, f = face([cx + r * Math.cos(b), cz + r * Math.sin(b)], [cx + r * Math.cos(a), cz + r * Math.sin(a)], y), W = f.L; arcade(P, f, 'trim', [[0.28, W - 0.28]], sp, 'round', s, -0.2, 0.05); P.box('trim', 0, 0.28, 0, s, -0.2, 0.05, f); P.box('trim', W - 0.28, W, 0, s, -0.2, 0.05, f); P.box('trim', 0, W, 0, 0.9, -0.15, 0, f); cornice(P, f, 0, W, s, 0.35, 0.5, { t: 0.05, brackets: 0.3 }); } if (d) drumOf(P, 'dark', 8, d, d, cx, y, y + s, cz); y += s + 0.5; };
  oct(2.45, 5.6, 3.5, 0); P.add('bronze', lathe([[0, 1.5], [0.35, 1.45], [0.5, 1.2], [0.6, 0.6], [0.9, 0.05], [0.95, 0]], 24).translate(cx, y - 4.2, cz)); P.at('drum', 'dark', cx, y - 2.8, cz, 0.12, 2.3, 0.12); drumOf(P, 'roof', 8, 2.6, 1.55, cx, y, y + 1.5, cz); y += 1.5; oct(1.45, 3.6, 2.3, 0.4); drumOf(P, 'roof', 8, 1.65, 0.7, cx, y, y + 1.3, cz); y += 1.3; drumOf(P, 'trim', 8, 0.62, 0.05, cx, y, y + 6.6, cz); y += 6.4; P.at('ball', 'gold', cx, y + 0.2, cz, 0.55, 0.55, 0.55); P.at('drum', 'dark', cx, y, cz, 0.06, 2, 0.06); P.box('gold', cx - 0.9, cx + 0.9, y + 1.2, y + 1.32, cz - 0.02, cz + 0.02);
}

// ---------- the White House ----------
function whitehouse(at, cut, fh) {
  const B = [0, 0, 51.2, 26.05], L = 51.2, T = 0.6, Y1 = fh, Y2 = 2 * fh, H2 = 4.5, Y3 = Y2 + H2, mid = 25.6, us = [-22.6, -18.1, -13.6, -9.1, 9.1, 13.6, 18.1, 22.6].map((d) => mid + d), br = 5.35, bz = 26.05 - 1.6; // br, bz: the bow
  const arc = (r, n, y) => Array.from({ length: n }, (_, i) => { const a0 = PI - 0.28, a1 = 0.28, a = a0 + ((a1 - a0) * i) / n, b = a0 + ((a1 - a0) * (i + 1)) / n; return face([mid + r * Math.cos(a), bz + r * Math.sin(a) * 0.93], [mid + r * Math.cos(b), bz + r * Math.sin(b) * 0.93], y); });
  const storey = (P, y, h, f) => { const F = around(B, y), spec = f === 1 ? { v: 1.3, w: 1.25, h: 2.3, arch: 0.12 } : f === 2 ? { v: 0.75, w: 1.35, h: 3.15 } : { v: 0.9, w: 1.3, h: 2.35 }, o2 = f === 1 ? { bars: [2, 4], frame: 0.16, trim: 'base', key: true } : f === 2 ? { bars: [2, 4], frame: 0.18 } : { bars: [2, 4], frame: 0.16 }, mat = f === 1 ? 'base' : 'wall';
    for (const [k, w] of Object.entries(F)) { if (f === 1 && k === 'n') { wall(P, w, mat, 0, w.L, 0, h, T); continue; } const long = k === 's' || k === 'n', list = long ? [...us] : [3.4, 8.2, 13, 17.8, 22.6]; if (k === 'n') list.push(mid - 3.7, mid + 3.7, ...(f === 3 ? [mid] : [])); if (k === 's') { const e = 5.15; wall(P, w, mat, mid - e, mid + e, 0, 0.1, T); }
      const hs = list.map((u) => ({ u, ...spec })), ds = k === 'n' && f === 2 ? [{ u: mid, v: 0.05, w: 2.3, h: 3.9, arch: 'round' }] : []; if (k === 's') for (const [a, b] of [[0, mid - 5.1], [mid + 5.1, L]]) wall(P, w, mat, a, b, 0, h, T, hs.filter((q) => q.u > a && q.u < b)); else wall(P, w, mat, 0, w.L, 0, h, T, [...hs, ...ds]);
      hs.forEach((q, i) => window_(P, w, q, T, { ...o2, ...(f === 2 ? { hood: i % 2 ? 'peak' : 'round' } : {}) })); ds.forEach((q) => { door(P, w, q, T, { frame: 0.35, key: true }); for (const s of [-1, 1]) { const g = { u: q.u + s * 1.9, v: 0.9, w: 0.7, h: 2.2 }; window_(P, w, g, T + 0.36, { bars: [2, 4], frame: 0.08 }); } });
      if (f > 1) { const n = long ? 12 : 6; for (let i = 0; i <= n; i++) { const u = long ? (i <= 4 ? 0.55 + i * 4.5 - (i ? 0.3 : 0) : i >= 8 ? L - 0.55 - (12 - i) * 4.5 + (12 - i ? 0.3 : 0) : NaN) : [0.55, 5.8, 10.6, 15.4, 20.2, 25.5][i]; if (Number.isFinite(u)) P.box('trim', u - 0.36, u + 0.36, 0, h, 0.28, 0.44, w); } } P.box('trim', -0.12, w.L + 0.12, h - 0.28, h, 0.2, f === 1 ? 0.5 : 0.36, w); }
    arc(br, 9, y).forEach((w, i) => { const M = w.L / 2, open = i === 1 || i === 4 || i === 7, q = { u: M, ...spec, w: Math.min(spec.w, w.L - 0.4), ...(i === 4 && f < 3 ? { v: 0.1, h: f === 1 ? 3.2 : 3.8 } : {}) }; wall(P, w, mat, -0.06, w.L + 0.06, 0, h, 0.4, open ? [q] : []); if (open) window_(P, w, q, 0.4, { ...o2, ...(f === 2 ? { hood: 'flat' } : {}) }); P.box('trim', 0, w.L, h - 0.28, h, 0.1, 0.32, w); }); };
  storey(at(1), 0, fh, 1); storey(at(2), Y1, fh, 2); storey(at(2), Y2, H2, 3); const P = at(2), G = at(1);
  // entablature, balustrade, the set-back top floor and its chimneys
  for (const w of Object.values(around(B, Y3))) { cornice(P, w, 0, w.L, 0, 0.7, 1.35, { t: 0.32, brackets: 0.5 }); railing(P, w, 0.2, w.L - 0.2, 1.35, 1.35, { post: 4.5 }); } const yr = Y3 + 1.3; P.box('roof', 0.2, L - 0.2, yr - 0.2, yr, 0.2, 25.85);
  const top = [5.5, 5.2, L - 5.5, 20.9]; for (const w of Object.values(around(top, yr))) { const n = Math.max(3, Math.round(w.L / 4.5)), hs = Array.from({ length: n }, (_, i) => ({ u: ((i + 0.5) * w.L) / n, v: 0.75, w: 1.1, h: 1.55 })); wall(P, w, 'wall', 0, w.L, 0, 2.9, 0.4, hs); hs.forEach((q) => window_(P, w, q, 0.4, { bars: [2, 2], frame: 0.1 })); P.box('trim', -0.3, w.L + 0.3, 2.9, 3.1, -0.3, 0.55, w); } roof(P, 'roof', [top[0] - 0.4, top[1] - 0.4, top[2] + 0.4, top[3] + 0.4], yr + 3.1, [top[0] + 7, top[1] + 6.4, top[2] - 7, top[3] - 6.4], yr + 5);
  for (const [x, z] of [[9, 8], [9, 18], [20, 7.5], [31.2, 7.5], [42.2, 8], [42.2, 18]]) { P.box('wall', x - 1.1, x + 1.1, yr + 2.5, yr + 5.9, z - 0.6, z + 0.6); P.box('trim', x - 1.25, x + 1.25, yr + 5.9, yr + 6.15, z - 0.75, z + 0.75); } pole(P, mid, yr + 5, 13, 7.5, true);
  { // North Portico: a carriage porch with a pediment
    const N = around(B, 0).n, u0 = mid - 6.8, u1 = mid + 6.8, d = 8.6, ch = Y3 - Y1 - 0.12, xs = [-6.1, -2.1, 2.1, 6.1]; const c = (x, w) => { const q = V(mid + x, 0, w).applyMatrix4(N); column(P, q.x, Y1 + 0.12, q.z, ch, 1.05, 'ionic', 0); cut(2).at('drum', 'trim', q.x, Y1 + 0.15, q.z, 1.05, 1.5, 1.05); }; for (const x of xs) c(x, d - 0.7); for (const w of [d * 0.52]) for (const x of [-6.1, 6.1]) c(x, w); for (const x of xs) P.box('trim', mid + x - 0.5, mid + x + 0.5, Y1, Y3, 0.28, 0.5, N);
    P.box('path', u0 - 0.6, u1 + 0.6, Y1 - 0.5, Y1 + 0.12, 0.2, d, N); steps(P, 'path', N, u0 - 0.6, u1 + 0.6, 2, 0.16, 0.45, Y1 + 0.12, d); P.box('trim', u0, u1, Y3 + 0.0, Y3 + 0.85, 0.2, d, N); const R = N.clone().setPosition(V(0, Y3, 0).applyMatrix4(N)); P.box('trim', u0 - 0.35, u1 + 0.35, 0.85, 1.35, 0.2, d + 0.5, R); pediment(P, R, u0 - 0.3, u1 + 0.3, 1.35, 3.1, -1.5, d + 0.5); P.at('drum', 'dark', mid, Y3 - 3.4, -d * 0.45, 0.06, 3.4, 0.06); P.at('drum', 'dark', mid, Y3 - 4.6, -d * 0.45, 0.9, 1.3, 0.9); P.at('ball', 'lamp', mid, Y3 - 3.9, -d * 0.45, 0.6, 0.9, 0.6);
  }
  { // South Portico: columns round the bow, over arches, with a stair down each side
    const r1 = br + 3.6, k = 0.93, a = (d) => (d * PI) / 180, z = bz, angles = [168, 141, 108, 72, 39, 12];
    ring(P, 'path', mid, z, br - 0.6, r1 + 0.35, 0, PI, Y1 - 0.42, Y1 + 0.08); ring(P, 'trim', mid, z, r1 - 0.75, r1 + 0.1, 0, PI, Y3, Y3 + 0.85); ring(P, 'trim', mid, z, r1 - 0.9, r1 + 0.42, 0, PI, Y3 + 0.85, Y3 + 1.35); ring(P, 'trim', mid, z, br - 0.5, r1 - 0.7, 0, PI, Y3 + 0.5, Y3 + 0.8); ring(P, 'trim', mid, z, br - 0.6, r1 - 0.85, 0, PI, Y2 - 0.2, Y2 + 0.05); // the last is the balcony
    for (const g of angles) { const x = mid + (r1 - 0.35) * Math.cos(a(g)), zz = z + (r1 - 0.35) * Math.sin(a(g)); column(P, x, Y1 + 0.08, zz, Y3 - Y1 - 0.08, 1, 'ionic', PI / 2 - a(g)); G.at('box', 'base', x, 0, zz, 1.5, Y1 - 0.42, 1.5, PI / 2 - a(g)); }
    const seg = (r, y, h, style, from, to, n) => { for (let i = 0; i < n; i++) { const p = a(from + ((to - from) * i) / n), q = a(from + ((to - from) * (i + 1)) / n), f = face([mid + r * Math.cos(p), z + r * Math.sin(p)], [mid + r * Math.cos(q), z + r * Math.sin(q)], y); railing(P, f, 0, f.L, 0, h, { style, post: 9, mat: style === 'iron' ? 'dark' : 'rail' }); } };
    seg(r1 + 0.05, Y3 + 1.35, 1.35, 'stone', 180, 0, 14); seg(r1 - 0.95, Y2 + 0.05, 1, 'iron', 172, 8, 14); seg(r1 + 0.05, Y1 + 0.08, 1, 'iron', 156, 24, 11); void k;
    for (let i = 0; i < angles.length - 1; i++) { const [p, q] = [angles[i], angles[i + 1]].map((g) => [mid + (r1 - 0.1) * Math.cos(a(g)), z + (r1 - 0.1) * Math.sin(a(g))]), f = face(p, q, 0); arcade(G, f, 'base', [[0.55, f.L - 0.55]], 2.9, 0.34, Y1 - 0.4, -0.45, 0); }
    for (const s of [-1, 1]) for (let i = 0; i < 26; i++) { const t = i / 26, R = r1 + 1.75, g = PI / 2 + s * (1.35 - t * 1.0), x = mid + R * Math.cos(g), zz = z + R * Math.sin(g), y = Y1 * (1 - (i + 1) / 27); G.at('box', 'path', x, 0, zz, 2.3, y, 0.62, PI / 2 - g + PI / 2); }
    for (const s of [-1, 1]) for (const e of [-1, 1]) slope(G, 'rail', mid, z, r1 + 1.75 + e * 1.2, 0.18, PI / 2 + s * 1.35, PI / 2 + s * 0.35, Y1 + 0.75, 0.95);
  }
  // what is not modelled is drawn as a solid block in the cut-open ground floor
  cut(1).box('base', 0.3, 12.3, 0, 1.55, 0.3, 25.75); cut(1).box('base', 12.3, 32.25, 0, 1.55, 0.3, 10.4);
}

// ---------- grounds ----------
const GROUNDS = {
  'iolani-palace': (P, L) => { const y = L.at(0, 0) - 0.1, [x0, z0, x1, z1] = L.hole, path = (a, b, c, d) => P.box('path', a, c, y - 0.1, y + 0.05, b, d); for (const f of Object.values(around([x0, z0, x1, z1], -0.1))) { P.box('base', 0, f.L, 0, y + 0.45, -0.18, 0.18, f); } P.box('path', x0, x1, -0.12, -0.02, z0, z1);
    path(-14, 40, 57, 47); path(-14, -16, 57, -9); path(-14, -16, -8, 47); path(51, -16, 57, 47); path(16.5, 36.4, 26, 82); path(16.5, -16, 26, -5.6); for (const z of [31.5, 0]) P.box('path', 16.6, 25.9, -0.1, y + 0.06, z ? z : -5.9, z ? 38 : -1.2);
    for (let i = 0; i < 9; i++) for (const s of [-1, 1]) palm(P, 21.3 + s * 8.6, y, 50 + i * 4, 0.95 + ((i * 7) % 5) * 0.05, i + s); for (const [x, z] of [[-4.5, 36.5], [-4.5, 22], [-4.5, 7], [-4.5, -6], [47, 36.5], [47, 22], [47, 7], [47, -6], [8, -6], [35, -6], [-20, 44], [63, 44], [-20, 20], [63, 20], [-21, -4], [64, -4]]) palm(P, x, y, z, 0.8 + ((x * 3 + z) % 5 + 5) % 5 * 0.06, x + z);
    for (const x of [15.4, 27.1]) for (const z of [47.5, 60, 72]) lantern(P, x, y, z); },
  'white-house': (P) => { P.at('drum', 'base', 25.6, -0.1, 66, 17, 0.55, 17); P.at('drum', 'water', 25.6, 0.42, 66, 16, 0.08, 16); P.at('drum', 'base', 25.6, 0.3, 66, 2.2, 0.8, 2.2); for (let i = 0; i < 26; i++) { const a = (i / 26) * 2 * PI, r = i % 2 ? 0.35 : 2.6; P.at('ball', 'trim', 25.6 + r * Math.cos(a), 0.4, 66 + r * Math.sin(a), 0.14, i % 2 ? 6 : 2.6, 0.14); }
    ring(P, 'path', 25.6, 38.5, 11.5, 15.8, 0, 2 * PI, -0.12, 0.03, 64); const y = 4.86; ring(P, 'path', 25.6, -8.8, 20, 26, PI, 2 * PI, y - 0.1, y + 0.04, 64); P.box('path', -0.4, 51.6, y - 0.1, y + 0.04, -13, -7.2); P.at('drum', 'base', 25.6, y - 0.1, -24, 9, 0.5, 9); P.at('drum', 'water', 25.6, y + 0.36, -24, 8.2, 0.08, 8.2); for (const x of [16, 35.2]) lantern(P, x, y, -14.5, 3.4); },
};
function palm(P, x, y, z, s, turn) { P.at('trunk', 'bark', x, y, z, s, s * 1.1, s, turn); P.at('crown', 'frond', x, y, z, s, s * 1.1, s, turn); }

const LANDMARKS = { 'iolani-palace': iolani, 'independence-hall': independence, 'white-house': whitehouse };
export const isLandmark = (look) => !!LANDMARKS[look?.landmark];
// floors: per storey, { shell, cut } groups from buildFloor. Each storey hides on its own, so everything hangs on the storey it belongs to.
export function buildLandmark(floors, look, name, fh) {
  const mats = finishes(name, look), pens = new Map(), pen = (kind) => (f) => { const n = Math.min(f, floors.length), k = `${kind}${n}`; return pens.get(k) ?? pens.set(k, new Pen(floors[n - 1][kind], mats)).get(k); }; seed = 7;
  LANDMARKS[name](pen('shell'), pen('cut'), fh); for (const p of pens.values()) p.done();
}
