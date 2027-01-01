// Radio behaviour in the 3D view: an access point's antenna pattern as a solid, the predicted signal on the open ground, and what interference sources
// cost. Every number comes from the engine (antenna.mjs, heatmap.js); this file only turns it into shapes and pictures. Uncalibrated predictions.
import { groundLift } from './stands.js';
import * as THREE from 'three';
import { samplePattern, hasPattern, antennaFor } from '../../engine/src/antenna.mjs';
import { heatmap, paintFloor } from './heatmap.js';
import { smoothField } from './looks.js';

export const PATTERN_FLOOR_DB = 25; // a direction this far below the peak, or further, is drawn at the centre
export const GROUND_M = 15, GROUND_CELL = 1; // open ground predicted this far round the buildings, on a coarser grid than the rooms
export const LOSS_STEPS = [[1, '#E8C24A'], [3, '#E08A3C'], [10, '#C4402F']]; // dB of SINR lost: from this much, this colour
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
// Strong is green, weak is red, as on every signal map; between the two the scale is dB below the antenna's own peak.
const LOBE = { light: ['#C4513F', '#DE9070', '#E8C24A', '#86B07C', '#2F7D4A'], dark: ['#A5402F', '#D27845', '#D9B354', '#8CC07A', '#74E36F'] };
const lobeColor = (look, t) => { const R = LOBE[look] ?? LOBE.light, x = Math.min(1, Math.max(0, t)) * (R.length - 1), i = Math.min(R.length - 2, Math.floor(x)); return new THREE.Color(R[i]).lerp(new THREE.Color(R[i + 1]), x - i); };

// Pure: the pattern as a closed surface round the origin, metres. The distance from the centre is linear in dB: full size at the peak, zero at PATTERN_FLOOR_DB below.
export function patternShape(ant, { size = 6, stepDeg = 5 } = {}) {
  const { nAz, nEl, dir, db, gainDbi, azimuthDeg, tiltDeg } = samplePattern(ant, { stepDeg }), n = nAz * nEl, share = new Float32Array(n), pos = new Float32Array(n * 3), index = [];
  for (let i = 0; i < n; i++) { share[i] = Math.max(0.02, 1 + db[i] / PATTERN_FLOOR_DB); for (let k = 0; k < 3; k++) pos[3 * i + k] = dir[3 * i + k] * share[i] * size; }
  for (let e = 0; e + 1 < nEl; e++) for (let a = 0; a < nAz; a++) { const p = e * nAz + a, q = e * nAz + ((a + 1) % nAz); index.push(p, p + nAz, q, q, p + nAz, q + nAz); }
  const lines = [], every = Math.max(1, Math.round(15 / stepDeg));
  for (let e = 0; e < nEl; e++) for (let a = 0; a < nAz; a++) { const p = e * nAz + a; if (e % every === 0) lines.push(p, e * nAz + ((a + 1) % nAz)); if (a % every === 0 && e + 1 < nEl) lines.push(p, p + nAz); }
  return { pos, share, index, lines, gainDbi, azimuthDeg, tiltDeg, even: !hasPattern(ant) };
}
export function patternMesh(antenna, { look = 'light', size = 6, band = '5' } = {}) {
  const ant = antennaFor(antenna, band);
  const s = patternShape(ant, { size }), g = new THREE.BufferGeometry(), col = new Float32Array(s.pos.length), at = new THREE.BufferAttribute(s.pos, 3);
  s.share.forEach((t, i) => lobeColor(look, t).toArray(col, 3 * i)); g.setAttribute('position', at); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(s.index);
  const wire = new THREE.BufferGeometry(); wire.setAttribute('position', at); wire.setIndex(s.lines);
  const o = new THREE.Group(), base = { transparent: true, depthWrite: false, toneMapped: false };
  for (const side of [THREE.BackSide, THREE.FrontSide]) { const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ ...base, vertexColors: true, opacity: 0.38, side })); m.renderOrder = side === THREE.BackSide ? 4 : 5; o.add(m); }
  const l = new THREE.LineSegments(wire, new THREE.LineBasicMaterial({ ...base, color: look === 'dark' ? '#FFFFFF' : '#1C1E26', opacity: 0.28 })); l.renderOrder = 6; o.add(l);
  o.traverse((x) => { x.raycast = () => {}; x.userData.noAO = true; }); return o;
}
export function patternText(antenna, band = '5') {
  const ant = antennaFor(antenna, band);
  if (!hasPattern(ant)) return 'The prediction treats this antenna as even in every direction.';
  const aim = ant.type === 'directional' ? `, aimed ${Math.round((((ant.azimuthDeg ?? 0) % 360) + 360) % 360)}° round and ${Math.abs(Math.round(ant.tiltDeg ?? 0))}° ${(ant.tiltDeg ?? 0) < 0 ? 'up' : 'down'}` : ant.cuts ? ', from a pattern file' : ant.tiltDeg ? `, tilted ${Math.round(ant.tiltDeg)}° down` : ', even all the way round';
  return `Peak gain ${ant.gainDbi ?? '–'} dBi${aim}. The surface is furthest out where the antenna is strongest and reaches the centre ${PATTERN_FLOOR_DB} dB below that. It shows direction, not range.`;
}

// The ground round the buildings of a ground floor, as its own picture: every room is taken out, so the floors keep their finer map.
export const groundHeatmap = (model, rf, f, o) => heatmap(model, rf, f, { ...o, cell: GROUND_CELL, siteGround: GROUND_M });
export function groundOnly(res) { const at = res.rooms.findIndex((r) => r.ground); return { ...res, walls: [], rooms: res.rooms.filter((r) => r.ground), room: res.room.map((r) => (r === at && at >= 0 ? 0 : -1)) }; }
export function paintGround(res, band, layer, look, canvas) { // the painter colours whole rooms up to their walls; here everything outside the predicted cells must stay clear
  const only = groundOnly(res), ppm = 8, W = res.nx * res.cell * ppm, H = res.nz * res.cell * ppm, cv = canvas(W, H), c = cv.getContext('2d');
  paintFloor(c, only, band, layer, { ppm, pad: 0, canvas, bg: false, labels: false, markers: false, look, dpr: 1 });
  const q = res.cell * ppm; for (let k = 0; k < res.nz; k++) for (let i = 0; i < res.nx; i++) if (only.room[k * res.nx + i] < 0) c.clearRect(i * q, k * q, q, q);
  return cv;
}

// What the sources cost, on one floor: SINR without them minus SINR with them, both on the channels in use now, so a changed channel plan does not hide the loss.
export function sinrLoss(model, rf, f, band, o = {}) {
  const now = heatmap(model, rf, f, { ...o, bands: [band] }), B = now.bands[band], ch = new Map(now.aps.map((a, j) => [a.id, B.ch[j]]));
  const { interferers, ...clean } = model, was = heatmap(clean, rf, f, { ...o, report: undefined, bands: [band], channels: { [band]: ch } }).bands[band];
  const loss = new Float32Array(now.nc).fill(NaN); let worst = 0, hit = 0, cells = 0;
  for (let c = 0; c < now.nc; c++) { if (!Number.isFinite(B.sinr[c]) || !Number.isFinite(was.sinr[c])) continue; const v = Math.max(0, was.sinr[c] - B.sinr[c]); loss[c] = v; if (now.rooms[now.room[c]].ground) continue; cells++; if (v >= LOSS_STEPS[0][0]) hit++; if (v > worst) worst = v; }
  return { res: now, loss, worst, areaM2: hit * now.cell ** 2, share: cells ? (100 * hit) / cells : 0, waiting: now.aps.map((a, j) => ({ id: a.id, share: B.sourceAirtime?.[j] ?? 0 })).filter((a) => a.share >= 0.01) };
}
export function paintLoss({ res, loss }, canvas) {
  const ppm = 12, w = Math.round(res.nx * res.cell * ppm), h = Math.round(res.nz * res.cell * ppm), { F } = smoothField(res, loss, w, h), cv = canvas(w, h), c = cv.getContext('2d'), img = c.createImageData(w, h), C = LOSS_STEPS.map(([, x]) => rgb(x));
  const cell = (i, j) => res.room[Math.min(res.nz - 1, Math.floor(j / (res.cell * ppm))) * res.nx + Math.min(res.nx - 1, Math.floor(i / (res.cell * ppm)))] >= 0;
  for (let j = 0, p = 0; j < h; j++) for (let i = 0; i < w; i++, p++) { const s = LOSS_STEPS.findLastIndex(([at]) => F[p] >= at); if (s < 0 || !cell(i, j)) continue; img.data.set([...C[s], 215], 4 * p); }
  c.putImageData(img, 0, 0); return cv;
}
export function layMap(cv, res, y, opacity) { // a picture of the grid, flat, just above a floor
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; const W = res.nx * res.cell, H = res.nz * res.cell;
  const p = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  p.rotation.x = -Math.PI / 2; p.position.set(res.x0 + W / 2, y, res.z0 + H / 2); p.renderOrder = 1; p.raycast = () => {}; return onStands(p, res);
}
// Lifts a flat picture onto the stands of its floor: its corners rise with the rows, half a step more so that no row cuts through it.
export function onStands(p, res) {
  const lift = groundLift(res.rooms); if (!lift) return p; const { width: W, height: H } = p.geometry.parameters; p.geometry.dispose(); p.geometry = new THREE.PlaneGeometry(W, H, res.nx * 2, res.nz * 2);
  const q = p.geometry.attributes.position; for (let i = 0; i < q.count; i++) { const y = lift(p.position.x + q.getX(i), p.position.z - q.getY(i)); if (y) q.setZ(i, y + 0.3); } return p;
}

// The sources themselves: an oven looks like an oven, anything else is a plain box with an aerial. Amber, the colour of "watch", marks it.
export function sourceMesh(kind) {
  const o = new THREE.Group(), add = (w, h, d, color, x, y, z, more = {}) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.5, ...more })); m.position.set(x, y, z); m.castShadow = true; o.add(m); };
  if (kind === 'microwave') { add(0.62, 0.36, 0.44, '#D9DBDC', 0, 0, 0); add(0.42, 0.26, 0.02, '#15181B', -0.07, 0, 0.225, { emissive: '#C27C0E', emissiveIntensity: 0.5 }); add(0.02, 0.24, 0.03, '#8B9094', 0.17, 0, 0.24); add(0.09, 0.05, 0.01, '#15181B', 0.245, 0.09, 0.223); }
  else { add(0.34, 0.09, 0.24, '#3A4045', 0, 0, 0); add(0.02, 0.32, 0.02, '#3A4045', 0.13, 0.18, -0.08); add(0.03, 0.02, 0.01, '#C27C0E', -0.1, 0, 0.122, { emissive: '#C27C0E', emissiveIntensity: 1.5 }); }
  o.scale.setScalar(1.6); return o;
}
