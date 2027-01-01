// What the Physical view is made of: the model kit, floors, cut-away walls, doors, equipment racks and the signal surfaces.
// Drawing only. Rooms, walls and furniture come from building.js and furnish.js; levels come from heatmap.js. Nothing here changes a prediction.
import * as THREE from 'three';
import { edgeTable, triTable } from 'three/examples/jsm/objects/MarchingCubes.js';
import { KIT, KIT_MATERIALS } from './kit-data.js';
import { furnish } from './furnish.js';
import { standBlocks } from './stands.js';
import { infield, lightTowers, roofPanels, roofPosts } from './ballpark.js';
import { cutOpenings, isOutdoorRoom, roomMarks } from './building.js';
import { buildFront, plants, surface, blocks, lean, OUT } from './outside.js';

export const CUT = 1.5; // m: walls are drawn to here, as in a section model, so the rooms and the APs stay visible
const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// ---------- the kit: one material for every model; colour, roughness, metal, glow and baked shading are per vertex ----------
export const kitMaterial = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide });
export const glowScale = { value: 1 }; // screens and status lights, brighter in the dark theme
kitMaterial.onBeforeCompile = (s) => {
  s.uniforms.uGlow = glowScale;
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aCol; attribute vec4 aPbr; varying vec3 vKc; varying vec4 vKp;')
    .replace('#include <color_vertex>', `vKc = pow(aCol.rgb, vec3(2.2)); vKp = aPbr;
#ifdef USE_INSTANCING_COLOR
  vKc = mix(vKc, instanceColor.rgb, aCol.a);
#endif`);
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vKc; varying vec4 vKp; uniform float uGlow;')
    .replace('#include <color_fragment>', 'diffuseColor.rgb = vKc;').replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vKp.x;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vKp.y;')
    .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vKc * vKp.z * 5.0 * uGlow;').replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= vKp.w; reflectedLight.indirectSpecular *= vKp.w;');
};
const PAINT = 21, cache = new Map(); // PAINT: the material a per-instance colour replaces (car bodies)
if (KIT_MATERIALS[PAINT]?.[4] !== 0.4) throw new Error('kit-data.js and scene3d.js disagree about the car paint material');
export function kitGeometry(name) {
  if (cache.has(name)) return cache.get(name);
  const k = KIT[name], g = new THREE.BufferGeometry(), a = bytes(k.a), col = new Uint8Array(k.n * 4), pbr = new Uint8Array(k.n * 4), p = new Int16Array(bytes(k.p).buffer), pos = new Float32Array(p.length); for (let i = 0; i < p.length; i++) pos[i] = (p[i] / 32767) * k.s;
  for (let i = 0; i < k.n; i++) { const m = a[i * 2], [r, gr, b, ro, me, gl] = KIT_MATERIALS[m]; col.set([r * 255, gr * 255, b * 255, m === PAINT ? 255 : 0], i * 4); pbr.set([ro * 255, me * 255, (gl / 5) * 255, a[i * 2 + 1]], i * 4); }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(bytes(k.d).buffer), 3, true)); g.setAttribute('aCol', new THREE.BufferAttribute(col, 4, true)); g.setAttribute('aPbr', new THREE.BufferAttribute(pbr, 4, true));
  const idx = new Uint16Array(bytes(k.i).buffer); g.setIndex(new THREE.BufferAttribute(lean.on && !name.startsWith('net') ? coarse(idx, pos, g.attributes.normal.array, a, k.s / 14) : idx, 1)); cache.set(name, g); return g;
}
// Fewer triangles for drawing without a graphics card: corners in the same small cube that face the same way and share a material become one, and triangles that collapse are dropped. Models that are already light stay whole, and so does the network equipment, which has to stay recognisable.
export function coarse(idx, pos, normal, look, size) {
  if (idx.length < 2400) return idx;
  const first = new Map(), to = (i) => { const c = [0, 1, 2].map((q) => Math.round(pos[i * 3 + q] / size)), n = [0, 1, 2].map((q) => Math.round(normal[i * 3 + q] / 127)), key = [...c, ...n, look[i * 2]].join(); if (!first.has(key)) first.set(key, i); return first.get(key); }, map = new Uint16Array(pos.length / 3), out = [];
  for (let i = 0; i < map.length; i++) map[i] = to(i);
  for (let i = 0; i < idx.length; i += 3) { const [p, q, r] = [map[idx[i]], map[idx[i + 1]], map[idx[i + 2]]]; if (p !== q && q !== r && p !== r) out.push(p, q, r); }
  return new Uint16Array(out);
}
export const kitMesh = (name, scale = 1) => { const m = new THREE.Mesh(kitGeometry(name), kitMaterial); m.scale.setScalar(scale); m.castShadow = m.receiveShadow = true; return m; };
// Copies of one model: [x, y, z, turn]
export function place(g, name, list) { const k = new THREE.InstancedMesh(kitGeometry(name), kitMaterial, list.length), t = new THREE.Object3D(); list.forEach(([x, y, z, a], i) => { t.position.set(x, y, z); t.rotation.y = a; t.updateMatrix(); k.setMatrixAt(i, t.matrix); }); k.castShadow = k.receiveShadow = true; k.raycast = () => {}; g.add(k); return k; }
const CARS = ['#E9EAE8', '#17191B', '#8D9396', '#B9BDBE', '#3A3F43', '#22344A', '#E9EAE8', '#5E6366', '#5A2322', '#A39C8F'].map((c) => new THREE.Color(c));

// ---------- parametric parts ----------
const UNIT = new THREE.BoxGeometry(1, 1, 1); UNIT.translate(0, 0.5, 0); // stands on the floor, scaled per instance
// Many boxes, one material: [x, z, width, depth, y, height, turn on the plan]
function boxes(g, items, color, o = {}) {
  if (!items.length) return null;
  const m = new THREE.MeshStandardMaterial({ color, roughness: o.rough ?? 0.85, metalness: o.metal ?? 0, transparent: !!o.opacity, opacity: o.opacity ?? 1, depthWrite: !o.opacity, emissive: o.glow ? new THREE.Color(color).multiply(new THREE.Color('#ffe0b8')) : 0x000000, emissiveIntensity: o.glow ?? 0 }), k = new THREE.InstancedMesh(UNIT, m, items.length), t = new THREE.Object3D();
  items.forEach(([x, z, w, d, y, h, turn = 0], i) => { t.position.set(x, y, z); t.scale.set(w, h, d); t.rotation.y = -turn; t.updateMatrix(); k.setMatrixAt(i, t.matrix); });
  k.castShadow = !!o.cast; k.receiveShadow = true; k.raycast = () => {}; g.add(k); return k;
}
const strips = (g, lines, y, w, color) => boxes(g, lines.flatMap((l) => l.slice(1).map((q, i) => { const p = l[i], dx = q[0] - p[0], dz = q[1] - p[1]; return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, Math.hypot(dx, dz) + w * 0.4, w, y, 0.012, Math.atan2(dz, dx)]; })), color);

// Flat areas in their own shape, seen from above, on one material.
function flat(g, polygons, y, mat) {
  const s = polygons.map((p) => new THREE.Shape(p.map(([x, z]) => new THREE.Vector2(x, -z)))), geo = new THREE.ShapeGeometry(s); geo.rotateX(-Math.PI / 2); geo.translate(0, y, 0);
  const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; m.raycast = () => {}; g.add(m); return m;
}
const DIRT = { light: '#A9764F', dark: '#6E4C36' };
// What a building's `look` adds for a ballpark (ballpark.js): the roof goes with the building front, so the cut view shows the seats; posts, the fence and light towers always stand.
export function buildPark(g, shell, look, theme) {
  const dark = theme === 'dark';
  if (look?.roof) {
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(roofPanels(look.roof)), 3)); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: dark ? '#4F6157' : '#6F8A7A', roughness: 0.6, metalness: 0.25, side: THREE.DoubleSide })); m.castShadow = m.receiveShadow = true; m.raycast = () => {}; shell.add(m);
    boxes(g, roofPosts(look.roof), dark ? '#3D4A44' : '#4E6358', { cast: true, rough: 0.6 });
  }
  if (look?.fence) { const { line, h } = look.fence; boxes(g, line.slice(1).map((q, i) => { const p = line[i], dx = q[0] - p[0], dz = q[1] - p[1]; return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, Math.hypot(dx, dz) + 0.12, 0.12, 0, h, Math.atan2(dz, dx)]; }), dark ? '#35463D' : '#4F6F5D', { cast: true, rough: 0.8 }); }
  if (look?.lights?.length) { const t = lightTowers(look.lights); boxes(g, t.frame, dark ? '#59625D' : '#7C8582', { cast: true, rough: 0.5, metal: 0.3 }); boxes(g, t.lamps, '#F6F3E6', { glow: dark ? 1.6 : 0.15, rough: 0.3 }); }
}

export const FINISH = {
  light: { stands: '#B9BBB8', corridor: '#CFCDC6', ward: '#B9C4C6', office: '#B4B6B3', cafeteria: '#B08D63', gym: '#B8925F', auditorium: '#8A6B4C', library: '#B08D63', classroom: '#BDC3BE', restroom: '#D5D8D6', storage: '#B5B8B6', warehouse: '#A9ABA8', mechanical: '#8F9698', stair: '#B9BAB6', other: '#C2C6C6',
    courtyard: '#AFBB9C', quad: '#AFBB9C', field: '#A6B592', sports: '#A6B592', stadium: '#A6B592', playground: '#C9B7A5', parking: '#9BA2A4', outdoor: '#ABB1B3', plaza: '#D8D5CD', yard: '#ABB1B3', ext: '#F4F3EF', int: '#EDEAE3', cap: '#5A6266', door: '#D8CDBD', glass: '#BFD9DE', line: '#F4F5F2', edge: '#8F9693' },
  dark: { stands: '#6A6E6E', corridor: '#8E8B84', ward: '#7C8789', office: '#7B7D7A', cafeteria: '#7C6142', gym: '#80643F', auditorium: '#5E4833', library: '#7C6142', classroom: '#808681', restroom: '#94989A', storage: '#767A78', warehouse: '#6E716E', mechanical: '#5A6163', stair: '#7E807C', other: '#858A8A',
    courtyard: '#3B433A', quad: '#3B433A', field: '#384136', sports: '#384136', stadium: '#384136', playground: '#4A4440', parking: '#2B3031', outdoor: '#2D3234', plaza: '#4A4842', yard: '#2D3234', ext: '#C9C4BA', int: '#D8D3C8', cap: '#0C100F', door: '#8A7F70', glass: '#7FB3BE', line: '#A9B0AA', edge: '#59625D' },
};

// One floor: slabs, walls cut at 1.5 m with windows and doors, and the furniture. taken: [x, z] of the design's own racks, so a drawn cabinet never stands in one.
// The walls come twice: `cut` is the section model, `shell` the finished outside. The page shows one of the two for each floor (app.js, showFloors).
export function buildFloor(g, { rooms, walls, doors, wallH, look, taken = [], front = true }) { // front: false leaves the outside to period.js
  const F = FINISH[look], y = Math.min(...rooms.map((r) => r.box[1])), top = y + 0.15, slabs = new Map(), ext = [], int = [], cap = [], glass = [], frame = [], high = [];
  const soft = { courtyard: 'grass', quad: 'grass', field: 'grass', sports: 'grass', stadium: 'grass', parking: 'asphalt', outdoor: 'asphalt', yard: 'asphalt', plaza: 'pavers' }, yard = new Map(), shaped = new Map();
  const night = look === 'dark' && rooms.some((r) => r.diamond), lit = (m, k) => { if (night) { m.emissive = m.color.clone(); m.emissiveIntensity = k; } return m; }; // a night game: the ground under the towers, without the cost of real lamps
  boxes(g, rooms.filter((r) => r.seating).flatMap(standBlocks), F.stands, { cast: true, rough: 0.95, glow: night ? 0.16 : 0 });
  for (const r of rooms) { if (r.seating) continue; const [x, , z, w, , d] = r.box, out = isOutdoorRoom(r), a = String(r.archetype || 'other').toLowerCase(); if (out && soft[a] && r.polygon) { (shaped.get(soft[a]) ?? shaped.set(soft[a], []).get(soft[a])).push(r); continue; } if (out && soft[a]) { (yard.get(soft[a]) ?? yard.set(soft[a], []).get(soft[a])).push([x + w / 2, z + d / 2, w, d, y - 0.05, 0.12]); continue; } const c = F[a] ?? (out ? F.outdoor : F.other); (slabs.get(c) ?? slabs.set(c, []).get(c)).push([x + w / 2, z + d / 2, w, d, out ? y - 0.05 : y - 0.15, out ? 0.12 : 0.3]); }
  const glow = look === 'dark' ? 0.2 : 0, WOOD = new Set([F.cafeteria, F.library, F.gym, F.auditorium]); for (const [c, list] of slabs) { const m = boxes(g, list, c, { rough: WOOD.has(c) ? 0.38 : 0.32, glow }); surface(m.material, { of: 'concrete', size: 6, vary: 0.12, bump: 0, pattern: WOOD.has(c) ? 2 : 1 }); }
  for (const [k, list] of yard) { const m = boxes(g, list, OUT[look][k], { rough: 0.95 }); surface(m.material, { of: k, size: { grass: 4, asphalt: 3, pavers: 2.4 }[k], vary: 0.75, bump: 0.6 }); }
  for (const [k, list] of shaped) { const m = new THREE.MeshStandardMaterial({ color: OUT[look][k], roughness: 0.95 }); surface(m, { of: k, size: { grass: 4, asphalt: 3, pavers: 2.4 }[k], vary: 0.75, bump: 0.6 }); if (k === 'grass') lit(m, 0.4); flat(g, list.map((r) => r.polygon), y + 0.07, m).userData.area = list.map((r) => r.name); }
  for (const r of rooms) if (r.diamond) { // dirt, then the grass square and the two circles over it, a centimetre or two apart so they do not flicker
    const i = infield(r.diamond), dirt = (h, ...p) => flat(g, p, y + h, lit(new THREE.MeshStandardMaterial({ color: DIRT[look], roughness: 1 }), 0.5)); dirt(0.09, i.dirt).userData.infield = true;
    const turf = new THREE.MeshStandardMaterial({ color: OUT[look].grass, roughness: 0.95 }); surface(turf, { of: 'grass', size: 4, vary: 0.75, bump: 0.6 }); flat(g, [i.grass], y + 0.11, lit(turf, 0.4)); dirt(0.13, i.moundRing, i.homeRing);
    boxes(g, i.bases.map(([bx, bz]) => [bx, bz, 0.45, 0.45, y + 0.13, 0.06]), F.line);
    strips(g, [[r.diamond.left, r.diamond.home, r.diamond.right]], y + 0.145, 0.1, F.line);
  }
  for (const w of cutOpenings(walls, doors)) {
    const dx = w.b[0] - w.a[0], dz = w.b[1] - w.a[1], L = Math.hypot(dx, dz), turn = Math.atan2(dz, dx), c = dx / L, s = dz / L, e = w.ext, T = w.t ?? 0.12, x = e ? T / 2 : 0, H = w.h ?? wallH; if (L < 0.05) continue;
    const seg = (list, u0, u1, at, h, t = T) => list.push([w.a[0] + (c * (u0 + u1)) / 2, w.a[1] + (s * (u0 + u1)) / 2, u1 - u0, t, at, h, turn]);
    seg(cap, -x, L + x, top + CUT, 0.035, T + 0.006); if (e) seg(high, -x, L + x, top + CUT + 0.04, Math.max(0.1, H - CUT - 0.35));
    if (!e || L < 2.4) { seg(e ? ext : int, -x, L + x, top, CUT); continue; }
    const n = Math.max(1, Math.round(L / 3.5)), b = L / n; seg(ext, -x, L + x, top, 0.8);
    for (let i = 0; i < n; i++) { const p = i * b + b * 0.2, q = i * b + b * 0.8; seg(ext, i ? i * b : -x, p, top + 0.8, CUT - 0.8); seg(ext, q, i < n - 1 ? (i + 1) * b : L + x, top + 0.8, CUT - 0.8); seg(glass, p, q, top + 0.8, CUT - 0.8, 0.04); seg(frame, p, q, top + 0.8, 0.05, T + 0.06); }
  }
  const cut = new THREE.Group(), shell = new THREE.Group(); g.add(cut, shell); Object.assign(g.userData, { cut, shell }); if (front) buildFront(shell, { rooms, walls, doors, wallH, look });
  boxes(cut, ext, F.ext, { cast: true }); boxes(cut, int, F.int, { cast: true, glow }); boxes(cut, cap, F.cap); boxes(cut, frame, F.cap); boxes(cut, glass, F.glass, { opacity: 0.35, rough: 0.05 }); boxes(cut, high, F.glass, { opacity: look === 'dark' ? 0.05 : 0.08 });
  const leaves = []; for (const d of doors) {
    if (d.kind === 'open' || !d.into) continue; const dx = d.b[0] - d.a[0], dz = d.b[1] - d.a[1], L = Math.hypot(dx, dz), ca = Math.cos(1.25), sa = Math.sin(1.25);
    for (const [p, s] of d.kind === 'door' ? [[d.a, 1]] : [[d.a, 1], [d.b, -1]]) { const l = d.kind === 'door' ? L : L / 2, u = ((dx / L) * s) * ca + d.into[0] * sa, v = ((dz / L) * s) * ca + d.into[1] * sa; leaves.push([p[0] + (u * l) / 2, p[1] + (v * l) / 2, l, 0.05, top, CUT - 0.04, Math.atan2(v, u)]); }
  }
  boxes(cut, leaves, F.door, { cast: true, rough: 0.5 });
  const inLines = [], outLines = []; for (const r of rooms) if (['court', 'hardcourt', 'pitch', 'bowl', 'stalls-cars', 'trailers', 'crossing', 'gate', 'carousel', 'garden'].includes(r.fixture) && !(r.fixture === 'garden' && isOutdoorRoom(r))) for (const m of roomMarks(r)) if (m.line) (isOutdoorRoom(r) ? outLines : inLines).push(m.line);
  strips(g, inLines, top + 0.005, 0.07, F.line); strips(g, outLines, y + 0.075, 0.12, F.line);
  const items = new Map(), green = []; let car = 0;
  for (const r of rooms) { const base = isOutdoorRoom(r) ? y + 0.07 : top; for (const i of furnish(r.stand ? { ...r, box: r.stand } : r)) { if (i.model === 'tree') { green.push({ kind: i.sx > 0.85 ? 'oak' : 'ash', x: i.x, y: base, z: i.z, s: i.sx * 0.62, turn: i.x * 3 + i.z, tint: 0.95 + ((i.x * 7) % 1) * 0.2 }); continue; } if (i.model === 'shrub') { green.push({ kind: 'hedge', x: i.x, y: base, z: i.z, s: i.sx * 0.8, turn: i.x * 3 }); continue; } const n = i.model === 'netrack' ? 'netcab' : i.model; if (n === 'netcab' && taken.some(([x, z]) => Math.hypot(x - i.x, z - i.z) < 1.3)) continue; if (n === 'car') { const q = (car * 7 + Math.round(i.x)) % 10, v = q < 5 ? 'car' : q < 8 ? 'suv' : 'hatch'; (items.get(v) ?? items.set(v, []).get(v)).push({ ...i, sx: 1, sy: 1, sz: 1, x: i.x + ((car * 13) % 7 - 3) * 0.04, z: i.z + ((car * 5) % 7 - 3) * 0.04, turn: i.turn + (car % 4 === 1 ? Math.PI : 0) + ((car * 3) % 5 - 2) * 0.008, base, paint: CARS[(car * 7 + Math.round(i.z)) % CARS.length] }); car++; continue; }
    (items.get(n) ?? items.set(n, []).get(n)).push({ ...i, base }); } }
  const paths = [], rounds = []; for (const r of rooms) if (r.fixture === 'garden' && isOutdoorRoom(r)) { // a paved walk along the garden, a round place in the middle with two benches
    const [x, , z, w, , d] = r.box, cx = x + w / 2, cz = z + d / 2, wide = w >= d; paths.push(wide ? [cx, cz, w, 1.8, y + 0.02, 0.06] : [cx, cz, 1.8, d, y + 0.02, 0.06]); rounds.push([cx, cz]); (items.get('parkbench') ?? items.set('parkbench', []).get('parkbench')).push(...[-1, 1].map((s) => ({ model: 'parkbench', x: cx + (wide ? 0 : s * 2), z: cz + (wide ? s * 2 : 0), y: 0, sx: 1, sy: 1, sz: 1, turn: wide ? (s > 0 ? Math.PI : 0) : -s * Math.PI / 2, base: y + 0.09 })));
    for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; if (Math.min(Math.abs(Math.sin(a)), Math.abs(Math.cos(a))) > 0.3) green.push({ kind: 'hedge', x: cx + Math.cos(a) * 3.3, y: y + 0.06, z: cz + Math.sin(a) * 3.3, s: 0.55, turn: i }); }
  }
  if (paths.length) { const m = () => surface(new THREE.MeshStandardMaterial({ color: OUT[look].pavers, roughness: 0.9 }), { of: 'pavers', size: 2.4, vary: 0.8, bump: 0.6 }); blocks(g, paths, m()); for (const [x, z] of rounds) { const c = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 2.7, 0.06, 40), m()); c.position.set(x, y + 0.055, z); c.receiveShadow = true; c.raycast = () => {}; g.add(c); } }
  if (green.length) g.add(plants(green));
  // Furniture is its own group, with its triangle count, so detailFor() can leave out the floors furthest from the camera on a very large site.
  const room = new THREE.Group(); let tris = 0; g.add(room); const t = new THREE.Object3D(); for (const [n, list] of items) {
    const k = new THREE.InstancedMesh(kitGeometry(n), kitMaterial, list.length);
    list.forEach((i, j) => { t.position.set(i.x, i.base + i.y, i.z); t.rotation.set(0, i.turn, 0); t.scale.set(i.sx, n === 'step' ? Math.min(i.sy, CUT) : i.sy, i.sz); t.updateMatrix(); k.setMatrixAt(j, t.matrix); if (i.paint) k.setColorAt(j, i.paint); });
    k.castShadow = k.receiveShadow = true; k.raycast = () => {}; room.add(k); tris += (k.geometry.index.count / 3) * list.length;
  }
  g.userData.detail = { group: room, tris, x: (Math.min(...rooms.map((r) => r.box[0])) + Math.max(...rooms.map((r) => r.box[0] + r.box[3]))) / 2, y, z: (Math.min(...rooms.map((r) => r.box[2])) + Math.max(...rooms.map((r) => r.box[2] + r.box[5]))) / 2 };
}
// Shows furniture on the floors nearest the camera until the budget is used; the nearest floor always has it. Returns true when a floor changed.
// True when the browser names a software renderer instead of a graphics card.
export const softwareDrawn = (name) => /swiftshader|llvmpipe|softpipe|basic render/i.test(name);
export const DETAIL_BUDGET = 1.2e6; // triangles
export function detailFor(floors, eye, budget = DETAIL_BUDGET) {
  let used = 0, changed = false; const list = floors.filter((g) => g.userData.detail).map((g) => { const d = g.userData.detail; return { d, m: Math.hypot(eye.x - d.x, eye.y - d.y - g.position.y, eye.z - d.z) }; }).sort((a, b) => a.m - b.m);
  list.forEach(({ d }, i) => { used += d.tris; const show = !i || used <= budget; if (d.group.visible !== show) { d.group.visible = show; changed = true; } }); return changed;
}
// An open two-metre cabinet around equipment that shares a position, so the design's own switches and firewall read as one rack.
export const GEAR_SCALE = 1.25; // a little over life size, so a switch front stays readable
export function rackFrame(g, x, z, y, h) {
  const w = 0.5 * GEAR_SCALE, d = 0.5 * GEAR_SCALE, H = Math.max(2.1, h), c = z - d / 2 + 0.02, b = [[x, c, w + 0.04, d + 0.04, y, 0.05], [x, c, w + 0.04, d + 0.04, y + H - 0.04, 0.04]];
  for (const i of [-1, 1]) { for (const j of [0, 1]) b.push([x + (i * w) / 2, z - j * d + 0.02, 0.035, 0.035, y, H]); for (const k of [0.33, 0.67]) b.push([x + (i * w) / 2, c, 0.02, d, y + H * k, 0.025]); }
  boxes(g, b, '#2E3438', { cast: true, rough: 0.45, metal: 0.4 });
}

// ---------- signal surfaces: where the predicted level equals `level`, through the room's height ----------
// field: Float32Array of heights.length x nz x nx levels in dBm, NaN where nothing is predicted. The surface is interpolated between predicted points.
export function levelSurface({ nx, nz, x0, z0, cell }, heights, field, level) {
  const X = nx + 2, Z = nz + 2, Y = heights.length + 2, low = level - 12, V = new Float32Array(X * Y * Z).fill(low), pos = [], c = new Float32Array(8), px = new Float32Array(36);
  for (let k = 0; k < heights.length; k++) for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const v = field[(k * nz + j) * nx + i]; if (Number.isFinite(v)) V[((k + 1) * Z + j + 1) * X + i + 1] = Math.max(low, v); }
  const xs = (i) => x0 + (i - 0.5) * cell, zs = (j) => z0 + (j - 0.5) * cell, ys = (k) => (k < 1 ? heights[0] - 0.02 : k > heights.length ? heights.at(-1) + 0.02 : heights[k - 1]);
  const off = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]], E = [[0, 1], [1, 3], [2, 3], [0, 2], [4, 5], [5, 7], [6, 7], [4, 6], [0, 4], [1, 5], [3, 7], [2, 6]]; // corner order of the three.js tables: x, then y, then z
  for (let j = 0; j + 1 < Z; j++) for (let k = 0; k + 1 < Y; k++) for (let i = 0; i + 1 < X; i++) {
    let idx = 0; for (let q = 0; q < 8; q++) { const o = off[q]; c[q] = V[((k + o[1]) * Z + j + o[2]) * X + i + o[0]]; } // table bits: 0 1 3 2 / 4 5 7 6
    if (c[0] < level) idx |= 1; if (c[1] < level) idx |= 2; if (c[2] < level) idx |= 8; if (c[3] < level) idx |= 4; if (c[4] < level) idx |= 16; if (c[5] < level) idx |= 32; if (c[6] < level) idx |= 128; if (c[7] < level) idx |= 64;
    const bits = edgeTable[idx]; if (!bits) continue;
    for (let e = 0; e < 12; e++) if (bits & (1 << e)) { const [a, b] = E[e], u = (level - c[a]) / (c[b] - c[a] || 1), A = off[a], B = off[b], at = (f, n, m) => f(n) + (f(m) - f(n)) * u; px[e * 3] = at(xs, i + A[0], i + B[0]); px[e * 3 + 1] = at(ys, k + A[1], k + B[1]); px[e * 3 + 2] = at(zs, j + A[2], j + B[2]); }
    for (let q = idx * 16; triTable[q] !== -1; q++) { const e = triTable[q] * 3; pos.push(px[e], px[e + 1], px[e + 2]); }
  }
  return new Float32Array(pos);
}
const SHELL_V = 'varying vec3 vN; varying vec3 vE; void main(){ vec4 p = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vE = -p.xyz; gl_Position = projectionMatrix * p; }';
const SHELL_F = 'uniform vec3 uC; uniform float uA; varying vec3 vN; varying vec3 vE; void main(){ float f = 1.0 - abs(dot(normalize(vN), normalize(vE))); gl_FragColor = vec4(uC, uA * (0.10 + 0.9 * f * f)); }';
export function surfaceMesh(positions, color, alpha) {
  const map = new Map(), idx = [], pts = [], g = new THREE.BufferGeometry(); // weld, so the shading is smooth
  for (let i = 0; i < positions.length; i += 3) { const p = [positions[i], positions[i + 1], positions[i + 2]], k = p.map((v) => Math.round(v * 200)).join(); let n = map.get(k); if (n == null) { map.set(k, (n = pts.length / 3)); pts.push(...p); } idx.push(n); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: SHELL_V, fragmentShader: SHELL_F, uniforms: { uC: { value: new THREE.Color(color) }, uA: { value: alpha } }, transparent: true, depthWrite: false, side: THREE.DoubleSide })); m.renderOrder = 3; m.raycast = () => {}; return m;
}
