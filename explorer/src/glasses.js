// OpenplanRF 3D (formerly View; built as the glasses view): a stand-alone, read-only 3D page for one design, built by build-glasses.mjs and opened by URL (no sign-in, no editing,
// nothing saved). It reuses the planner rather than restating it: channels come from planAllBands, the heat map is heatmap() painted by
// paintFloor, and a measured reading is compared with the prediction in its own grid cell. Predictions are uncalibrated; the caption says so.
// Paths between floors default to 3D here (engine/src/rf.mjs floorSpans: the ray is split at each slab, as the Rust kernel does); #paths=plan
// gives the Design workspace's default midpoint split. #rx=<m> sets the receiver height above each floor (default 1 m).
// Control: window.hudInput({ key }) and window.hudInput({ ctl: {...} }) from a controller, a voice front end or the on-screen buttons (#ui).
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { DEFAULT_RF, rfReport } from '../../engine/src/rf.mjs';
import { heatmap, paintFloor, floorsOf, floorKey, layerOf, LAYERS } from './heatmap.js';
import { createShowcase } from './showcase.js';
import { sliceHeights, volumeLayer, maskedSlice, volumeScale, packVolume } from './volume-core.js';
import { volumeMesh } from './volume.js';
import { furnitureFor, plannerChannels, plannerAtWidth, compareReading, readingStats } from './glasses-core.js';

const model = window.__MODEL__, NAME = window.__DESIGN_NAME__ || 'Design', hash = location.hash;
const el = (tag, attrs = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) k === 'class' ? (n.className = v) : k.startsWith('on') ? (n[k] = v) : n.setAttribute(k, v); kids.flat().forEach((c) => n.append(c)); return n; };
const stage = document.getElementById('stage'), toast = document.getElementById('toast'), cap = document.getElementById('cap');
let toastT = 0; const say = (t) => { if (!t) return; toast.textContent = t; toast.style.opacity = 1; clearTimeout(toastT); toastT = setTimeout(() => (toast.style.opacity = 0), 2600); };

const scene = new THREE.Scene(); scene.background = new THREE.Color(0x000000);
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 2000);
const renderer = new THREE.WebGLRenderer({ antialias: true }); renderer.setPixelRatio(Math.min(2, devicePixelRatio)); stage.append(renderer.domElement);
const labels = new CSS2DRenderer(); labels.domElement.className = 'labels'; stage.append(labels.domElement);
const controls = new OrbitControls(camera, renderer.domElement); controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.49;
controls.autoRotate = true; controls.autoRotateSpeed = Number((hash.match(/spin=([\d.]+)/) || [])[1] ?? 1.2); if (!controls.autoRotateSpeed) controls.autoRotate = false;
scene.add(new THREE.HemisphereLight(0xffffff, 0x223044, 1.15)); const sun = new THREE.DirectionalLight(0xfff2e0, 1.1); sun.position.set(40, 80, 30); scene.add(sun);

// ---------- the building as the planner has it: a slab per floor, a glass box per room ----------
const rooms = model.rooms || [], B = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, z0: Infinity, z1: -Infinity };
const edgeMat = new THREE.LineBasicMaterial({ color: 0x5b6f9c, transparent: true, opacity: 0.55 }), fillMat = new THREE.MeshBasicMaterial({ color: 0x9db4e8, transparent: true, opacity: 0.05, depthWrite: false });
for (const r of rooms) { const [x, y, z, w, h, d] = r.box; B.x0 = Math.min(B.x0, x); B.x1 = Math.max(B.x1, x + w); B.y0 = Math.min(B.y0, y); B.y1 = Math.max(B.y1, y + h); B.z0 = Math.min(B.z0, z); B.z1 = Math.max(B.z1, z + d);
  const g = new THREE.BoxGeometry(w, h, d), m = new THREE.Mesh(g, fillMat); m.position.set(x + w / 2, y + h / 2, z + d / 2); scene.add(m);
  const e = new THREE.LineSegments(new THREE.EdgesGeometry(g), edgeMat); e.position.copy(m.position); scene.add(e); }
const FLOORS = floorsOf(model).map((f) => { const rs = rooms.filter((r) => floorKey(r) === f.key); return { ...f, y: Math.min(...rs.map((r) => r.box[1])),
  x0: Math.min(...rs.map((r) => r.box[0])), x1: Math.max(...rs.map((r) => r.box[0] + r.box[3])), z0: Math.min(...rs.map((r) => r.box[2])), z1: Math.max(...rs.map((r) => r.box[2] + r.box[5])) }; });
for (const f of FLOORS) { const s = new THREE.Mesh(new THREE.BoxGeometry(f.x1 - f.x0 + 0.6, 0.12, f.z1 - f.z0 + 0.6), new THREE.MeshStandardMaterial({ color: 0x141b29, transparent: true, opacity: 0.9 })); s.position.set((f.x0 + f.x1) / 2, f.y - 0.06, (f.z0 + f.z1) / 2); scene.add(s); }
const span = Math.max(B.x1 - B.x0, B.z1 - B.z0, 10), mid = new THREE.Vector3((B.x0 + B.x1) / 2, (B.y0 + B.y1) / 2, (B.z0 + B.z1) / 2);
const grid = new THREE.GridHelper(span * 4, 40, 0x1c2740, 0x101727); grid.position.set(mid.x, B.y0 - 0.2, mid.z); scene.add(grid);
camera.position.set(mid.x - span * 0.5, B.y1 + span * 0.42, mid.z + span * 0.68); controls.target.copy(mid);

// ---------- the planner's channel plan, handed to the scenes ----------
const PC = plannerChannels(model), atWidth = new Map();
const plan = { ch: PC.ch, widths: PC.widths, at: (w) => { if (!atWidth.has(w)) atWidth.set(w, plannerAtWidth(model, w)); return atWidth.get(w); } };

// ---------- predicted coverage: the planner's own grid and painter, draped on each floor ----------
const flag = (k) => (hash.match(new RegExp(`[#&]${k}=([\\w.-]+)`)) || [])[1];
const clampH = (v) => Math.max(0.3, Math.min(3.5, Math.round(v * 10) / 10));
const HM = { on: /[#&]hm(&|$)/.test(hash), band: '5', layer: 'primary', clientH: Number.isFinite(+flag('rx')) && flag('rx') != null ? clampH(+flag('rx')) : 1 }, RFS = { ...DEFAULT_RF, paths: flag('paths') === 'plan' ? 'plan' : '3d' }, RES = new Map(), drapes = new THREE.Group(); scene.add(drapes);
const mkCanvas = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });
function predict() { RES.clear(); for (const f of FLOORS) RES.set(f.key, heatmap(model, RFS, f, { clientH: HM.clientH })); }
function drape() {
  for (const m of drapes.children) { m.material.map.dispose(); m.material.dispose(); m.geometry.dispose(); } drapes.clear(); if (!HM.on) return;
  if (!RES.size) predict();
  for (const f of FLOORS) { const res = RES.get(f.key); if (!res.bands[HM.band]) continue; const ppm = 8, w = res.nx * res.cell, d = res.nz * res.cell, cv = mkCanvas(w * ppm, d * ppm);
    paintFloor(cv.getContext('2d'), res, HM.band, HM.layer, { ppm, pad: 0, canvas: mkCanvas, bg: false, labels: false, markers: false, look: 'dark' });
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide })); m.rotation.x = -Math.PI / 2; m.position.set(res.x0 + w / 2, f.y + 0.08, res.z0 + d / 2); drapes.add(m); }
}

// ---------- signal volume: the same prediction at several heights, drawn as a field between the slabs ----------
// Each slice is a full heat map and takes a tenth of a second or so on a school, so slices run one per task and a floor appears when it is
// done. All bands are kept, so changing band or layer only repacks; power and path model start over.
const VOL = { on: /[#&]vol(&|$)/.test(hash), density: 0.8, run: 0, floors: new Map(), meshes: [], done: 0, total: 0 };
const VOLUME_BANDS = ['2.4', '5', '6'];
function drawVolume(only) {
  if (!only) { for (const v of VOL.meshes) v.dispose(); VOL.meshes = []; } if (!VOL.on || !volumeLayer(HM.layer)) return;
  for (const [key, F] of VOL.floors) { if ((only && key !== only) || F.slices.length < F.heights.length) continue;
    const base = F.slices[0], scale = volumeScale(base, HM.band, HM.layer, 'dark');
    const data = packVolume(F.slices.map((res, i) => maskedSlice(res, HM.band, HM.layer, F.heights[i], F.y)), scale), v = volumeMesh({ grid: base, floorY: F.y, heights: F.heights, data, scale, density: VOL.density });
    VOL.meshes.push(v); scene.add(v.mesh); }
}
function predictVolume() {
  const run = ++VOL.run; VOL.floors.clear(); drawVolume(); if (!VOL.on) { caption(); return; }
  const report = rfReport(model, RFS), jobs = [];
  for (const f of FLOORS) { const F = { y: f.y, heights: sliceHeights(Math.max(...rooms.filter((r) => floorKey(r) === f.key).map((r) => r.box[4]))), slices: [] }; VOL.floors.set(f.key, F); for (const h of F.heights) jobs.push([f, F, h]); }
  VOL.done = 0; VOL.total = jobs.length; caption();
  const step = () => { if (run !== VOL.run) return; const [f, F, h] = jobs[VOL.done++], res = heatmap(model, RFS, f, { clientH: h, report, bands: VOLUME_BANDS });
    for (const b of VOLUME_BANDS) delete res.bands[b].levels; // one value per AP per cell: large, and not drawn
    F.slices.push(res); if (F.slices.length === F.heights.length) drawVolume(f.key); caption(); if (VOL.done < jobs.length) setTimeout(step); };
  if (jobs.length) setTimeout(step);
}
function volumeNote() {
  if (!VOL.on) return '';
  if (!volumeLayer(HM.layer)) return ` · no volume for ${layerOf(HM.layer).name}: it does not blend between heights`;
  return VOL.done < VOL.total ? ` · predicting the volume, ${VOL.done} of ${VOL.total} slices` : ` · volume: ${layerOf(HM.layer).name}, ${HM.band} GHz, blended between predicted heights; APs without a pattern radiate at peak gain in every direction`;
}

// ---------- measured readings against the prediction ----------
// A reading is { x, y, rssi, band?, floor? } with x, y from 0 to 1 across the bounding box of that floor (the survey app's plan image must
// be that floor, edge to edge). Each lands as a dot coloured by what was measured, labelled with what was predicted there and the difference.
const meas = new THREE.Group(); scene.add(meas); const deltas = [], taken = []; // taken: every reading so far, so a new prediction re-compares them
const mcol = (rssi) => new THREE.Color().setHSL(Math.max(0, Math.min(1, (rssi + 85) / 40)) * 0.33, 1, 0.5);
function addReadings(list, again = false) {
  if (!RES.size) predict(); if (!again) taken.push(...list);
  for (const s of list) { const f = FLOORS.find((q) => q.floor === (s.floor || 1)) || FLOORS[0]; if (!f || !Number.isFinite(s.x) || !Number.isFinite(s.y) || !Number.isFinite(s.rssi)) continue;
    const x = f.x0 + s.x * (f.x1 - f.x0), z = f.z0 + s.y * (f.z1 - f.z0), band = ['2.4', '5', '6'].includes(String(s.band)) ? String(s.band) : '5', c = compareReading(RES.get(f.key), band, x, z, s.rssi);
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.4, 14, 10), new THREE.MeshBasicMaterial({ color: mcol(s.rssi) })); dot.position.set(x, f.y + 1.2, z); meas.add(dot);
    const text = c ? `measured ${s.rssi} · predicted ${c.predicted} · ${c.delta > 0 ? '+' : ''}${c.delta} dB` : `measured ${s.rssi} · outside the planned rooms`;
    const l = new CSS2DObject(el('div', { class: 'sl', style: `font-size:12px;color:${c && Math.abs(c.delta) > 10 ? '#ffb38a' : '#eef2ff'}` }, text)); l.position.set(x, f.y + 2.1, z); meas.add(l);
    if (c) deltas.push(c.delta); }
  const st = readingStats(deltas); caption(st.n ? `${st.n} readings · measured is ${Math.abs(st.mean)} dB ${st.mean < 0 ? 'weaker' : 'stronger'} than predicted on average · typical difference ${st.rms} dB` : '');
  return st;
}
window.hudReadings = (list) => addReadings(list);
function recompare() { if (!taken.length) return; for (const o of meas.children) { o.geometry?.dispose(); o.material?.dispose(); if (o.element) o.element.remove(); } meas.clear(); deltas.length = 0; addReadings(taken, true); }
let capExtra = '';
function caption(extra = capExtra) { capExtra = extra; cap.textContent = `${NAME} · predicted coverage, uncalibrated · ${RFS.paths === '3d' ? '3D paths through each slab' : 'plan paths between floors'} · receiver ${HM.clientH} m above the floor · channels from the planner (5 GHz ${PC.widths['5']} MHz, 6 GHz ${PC.widths['6']} MHz)${volumeNote()}${extra ? ` · ${extra}` : ''}`; }
caption('');
(function poll() { const survey = (hash.match(/rf=([\w-]+)/) || [])[1], q = new URLSearchParams(location.search), k = q.get('k'), app = location.pathname.split('/').pop(); if (!survey || !k) return; let since = 0;
  const tick = () => fetch(`/v1/rf/${survey}?app=${encodeURIComponent(app)}&k=${encodeURIComponent(k)}&since=${since}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((d) => { if (d) { const placed = (d.samples || []).filter((s) => s.x !== undefined); if (placed.length) { addReadings(placed); say(`${placed.length} new reading${placed.length === 1 ? '' : 's'}`); } since = d.seq; } }).catch(() => {}).finally(() => setTimeout(tick, 1500)); tick(); })();

// ---------- scenes ----------
const SHOW = createShowcase({ scene, camera, controls, model, el, CSS2DObject, say, plan, furnitureFor });
if (!/[#&]solid(&|$)/.test(hash)) setTimeout(() => SHOW.reveal(true), 3500);

// ---------- control ----------
const HUD_LAYERS = ['primary', 'snr', 'channel', 'cochannel', 'rate'];
window.hudInput = (e) => {
  if (!e || typeof e !== 'object') return;
  const c = e.ctl || {}, k = e.key, said = [];
  const orbit = (deg) => { const o = camera.position.clone().sub(controls.target); o.applyAxisAngle(new THREE.Vector3(0, 1, 0), deg * Math.PI / 180); camera.position.copy(controls.target).add(o); };
  const zoom = (f) => { const o = camera.position.clone().sub(controls.target).multiplyScalar(f); camera.position.copy(controls.target).add(o); };
  if (k === 'left') { orbit(-30); said.push('rotate left'); } if (k === 'right') { orbit(30); said.push('rotate right'); }
  if (k === 'up') { zoom(0.8); said.push('zoom in'); } if (k === 'down') { zoom(1.25); said.push('zoom out'); }
  if (k === 'select') c.layer = HUD_LAYERS[(HUD_LAYERS.indexOf(HM.layer) + 1) % HUD_LAYERS.length];
  if (k === 'start') c.spin = controls.autoRotate ? 0 : 1.6;
  if (typeof c.layer === 'string' && LAYERS.some((l) => l.id === c.layer)) { HM.layer = c.layer; HM.on = true; drape(); drawVolume(); caption(); said.push(`heat map: ${layerOf(c.layer).name}`); }
  if (c.heat === false) { HM.on = false; drape(); said.push('heat map off'); }
  if (c.heat === true) { HM.on = true; drape(); said.push(`heat map: ${layerOf(HM.layer).name}, predicted`); }
  if (['2.4', '5', '6'].includes(String(c.band))) { HM.band = String(c.band); HM.on = true; drape(); drawVolume(); caption(); said.push(`${HM.band} GHz`); }
  if (c.paths === '3d' || c.paths === 'plan') { RFS.paths = c.paths; predict(); if (VOL.on) predictVolume(); recompare(); HM.on = true; drape(); caption(); said.push(c.paths === '3d' ? '3D paths: through each slab' : 'plan paths: midpoint split'); }
  if (typeof c.rxHeight === 'number' && Number.isFinite(c.rxHeight)) { HM.clientH = clampH(c.rxHeight); predict(); recompare(); HM.on = true; drape(); caption(); said.push(`receiver ${HM.clientH} m above the floor`); }
  if (typeof c.power === 'number' && !c.bleed) { RFS.power = Math.max(-12, Math.min(6, (RFS.power || 0) + c.power)); predict(); if (VOL.on) predictVolume(); recompare(); HM.on = true; drape(); said.push(`AP power ${RFS.power >= 0 ? '+' : ''}${RFS.power} dB`); }
  if (typeof c.volume === 'boolean' || c.volume === 'toggle') { const on = c.volume === 'toggle' ? !VOL.on : c.volume; if (on !== VOL.on) { VOL.on = on; predictVolume(); } if (on) SHOW.reveal(true); said.push(on ? 'signal volume, predicted' : 'signal volume off'); }
  if (typeof c.density === 'number' && Number.isFinite(c.density)) { VOL.density = Math.max(0.2, Math.min(4, c.density)); for (const v of VOL.meshes) v.setDensity(VOL.density); said.push(`volume density ${VOL.density}`); }
  if (typeof c.spin === 'number') { controls.autoRotate = c.spin > 0; if (c.spin > 0) controls.autoRotateSpeed = c.spin; said.push(c.spin > 0 ? `spin ${c.spin}` : 'spin stopped'); }
  if (c.faster) { controls.autoRotate = true; controls.autoRotateSpeed = Math.min(12, controls.autoRotateSpeed * 1.6); said.push('faster'); }
  if (c.slower) { controls.autoRotateSpeed = Math.max(0.3, controls.autoRotateSpeed / 1.6); said.push('slower'); }
  if (typeof c.reveal === 'boolean') { SHOW.reveal(c.reveal); said.push(c.reveal ? 'opening it up' : 'rebuilding'); }
  if (c.crowd && typeof c.crowd === 'object') { SHOW.crowd(c.crowd); if (model.rooms.some((r) => r.archetype === 'auditorium')) said.push(c.crowd.on === false ? 'house cleared' : c.crowd.reset ? 'all techniques off' : 'full house'); }
  said.push(...SHOW.ctl(c));
  if (typeof c.fly === 'string') { SHOW.fly(c.fly); said.push(`flying in: ${c.fly}`); }
  if (said.length) say(said.filter(Boolean).join(' · '));
};

function resize() { const w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return; camera.aspect = w / h; camera.updateProjectionMatrix(); renderer.setSize(w, h); labels.setSize(w, h); }
addEventListener('resize', resize); resize(); if (HM.on) drape(); if (VOL.on) predictVolume();
let last = performance.now();
(function frame() { requestAnimationFrame(frame); const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now; SHOW.update(dt); controls.update(); renderer.render(scene, camera); labels.render(scene, camera); })();
