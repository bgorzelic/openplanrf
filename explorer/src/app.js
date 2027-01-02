import { mountWalls } from '../field/editor.js';
import { mountSurvey, refreshSurvey } from '../field/survey/index.js';
import * as THREE from 'three';
import { drawnRooms } from './plan3d.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CSS2DRenderer, CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { runRules, FAULTS, withFault, apsOn, cableLength, poeDraw } from './rules.js';
import { rfReport, idleArea, usesDfs, DEFAULT_RF, DEFAULT_FLEET, FLEET_CLASSES, AP_TX, CLIENT_HEIGHT_M } from '../../engine/src/rf.mjs';
import { planRollout, DEFAULT_ROLLOUT } from './rollout.js';
import { buildReport } from './report.js';
import { designFingerprint } from './fingerprint.js';
import { assessRooms, diagnoseRoom, diagnosisText } from './room-diagnosis.js';
import { theme, onTheme } from './theme.js';
import { LOOKS } from './looks.js';
import { weakestByRoom } from './coverage.js';
import { heatmap, floorsOf, cellAt, weakestFloor, paintFloor, legend, legendHtml, LAYERS, IOT_LAYER, BANDS, DEFAULT_REQ, DEFAULT_IOT, ssidChoices, ASSUMPTIONS, fmtPct, layerOf } from './heatmap.js';
import { initFixes } from './fix-ui.js';
import { interferencePane } from './interference-ui.js';
import { crowdPane } from './crowd-ui.js';
import { groundLift } from './stands.js';
import { addAp, removeAp, fixable, roomFixText, ruleFixText } from './fixes.js';
import { movedModel, pctAll, apById } from './apdrag.js';
import { addWired, removeWired, isWired, WIRED_LABEL } from './wired.js';
import { inTurns } from './turns.js';
import { isUndoKey } from './keys.js';
import { propose, applyProposal, diffDesign, channelPlan, planFloors, planCsv, zigbeeText, dfsText, compareDesign, groupsFromPlan, AUTO_DEFAULTS, CH_DEFAULTS } from './autoplace.js';
import { CCA } from '../../engine/src/rf.mjs';
import { SPECS } from './hardware.js';
import { hasPattern, parsePattern } from '../../engine/src/antenna.mjs';
import { withPattern, withAim, sameModelIds, patternSummary } from './ap-antenna.js';
import { AP_MODELS, apModel, modelFacts, withApModel, indoorApIds } from './ap-models.js';
import { bomPaneHtml, readBomEdits, writeBomEdits } from './bom-ui.js';
import { cableSheetHtml } from './cable-sheet.js';
import { calibrationPaneHtml, readCalibration, writeCalibration, calPatch, CAL_KEYS, CSV_TEMPLATE } from './calibration-ui.js';
import { parseReadings, calibrate, applyCalibration, calibrationLabel, calibrationFingerprint, effectiveCalibration, calibrationViewLabel, rfForModel } from './calibration.js';
import { buildBom, applyBomEdits, bomToCsv, bomToTsv, onboardingCsv } from './bom.js';
import { designContext } from './assistant.js';
import { addApProposal, changesProposal } from './ask.js';
import { validOutdoorSurvey } from './sidecar.js';
import { localStore, sessionStore, onOtherTab, account, confirmMe, sendFetch } from './space.js';
import { tileLoader } from './account.js';
import { saveProjectModel, readStore, isStale, projectGuard, duplicateProject, saveProjectForOpen, getOpenId, STORE_KEY } from './projects.js';
import { SIDECARS } from './backup.js';
import { TARGETS, targetById, targetOf } from './targets.js';
import { captureRfSettings, validRfSettings, readRfSettings, validRfValue } from './rf-settings.js';
import { workflowStages, nextAction, caveat, designSteps } from './workflow.js';
import { primaryCoverage } from './coverage-check.js';
import { initAgent } from './agent-panel.js';
import { initReference } from './reference-ui.js';
import { initRadio } from './radio-ui.js';
import { repairModel } from './feedback.js';
import { createTopology } from './topology.js';
import { createRollflow } from './rollflow.js';
import { parseOutdoorSurveyCsv, analyzeOutdoorSurvey } from './outdoor-survey.js';
import { isOutdoorRoom } from './building.js';
import { buildFloor, buildPark, rackFrame, kitMesh, place, kitMaterial, glowScale, GEAR_SCALE, levelSurface, surfaceMesh, detailFor, softwareDrawn } from './scene3d.js';
import { buildLandmark, buildLand, isLandmark, LAND } from './period.js';
import { siteLayout, buildRoof, buildPad, buildSign, buildSite, skyDome, plantLight, whenReady, AIRLIGHT, OUT, surface, lean } from './outside.js';
import { contactShade } from './shade.js';
import { patternMesh, patternText, groundHeatmap, paintGround, sinrLoss, paintLoss, layMap, onStands, sourceMesh, LOSS_STEPS, GROUND_M } from './radio3d.js';
import { sliceHeights, maskedSlice } from './volume-core.js';
import { outdoorSurveyHtml } from './outdoor-survey-ui.js';
import { sampleFor } from './outdoor-samples.js';
import { createOutdoorMapSource, outdoorMapTileUrl, localMetersToLatLon, fetchOutdoorElevation } from './outdoor-enrichment.js';

const BASE = window.__MODEL__;
let model = structuredClone(BASE);
const OUTDOOR_SURVEY_TEMPLATE = 'x_m,y_m,floor,band,rssi,ap,zone,height_m,latitude,longitude,timestamp,client,survey,los_observed,adapter,bssid,channel,width_mhz,method,weather,temperature_c,wind_mps,notes\n# x_m,y_m: local plan coordinates in metres; ap: design AP id; RSSI in dBm. Add client/method/adapter and weather fields when known.\n';
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (s, r = document) => r.querySelector(s);
const el = (tag, attrs = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) k === 'class' ? (n.className = v) : k.startsWith('on') ? (n[k] = v) : n.setAttribute(k, v); kids.flat().forEach((c) => n.append(c)); return n; };

const TYPE = { 'access-switch': 0xC2410C, 'core-switch': 0x0F6E8C, firewall: 0xd9482b, isp: 0x138f86, cloud: 0x7f96ff, pdu: 0xbc700a, gateway: 0x1E7A46, camera: 0x0F6E8C, nvr: 0x1E7A46, sensor: 0xbc700a };
const LINK = { cable: 0x5B5F6B, fiber: 0x5B5F6B, ha: 0xd9482b, mgmt: 0x9A9DA8, wan: 0x138f86, vpn: 0xD9482B };
const TINT = { classroom: 0xA9B8BD, auditorium: 0xB5A89B, gym: 0xC4B79F, cafeteria: 0xC2BAA8, library: 0xBDB19E, office: 0xAEB9BC, corridor: 0x9EA5A8, storage: 0xA5A8A9, warehouse: 0xB3B0A6 }; // rooms of imported plans: quiet, so colour is left for signal

// ---------- scene ----------
const stage = $('#stage');
const renderer = new THREE.WebGLRenderer({ antialias: true });
// Without a graphics card (virtual machines, remote desktops) the browser draws in software and a full frame takes most of a second, so those get a lower resolution, plain surfaces, fewer trees and furniture on fewer floors. ?3d=full turns that off.
const gpuName = (() => { const g = renderer.getContext(), x = g.getExtension('WEBGL_debug_renderer_info'); return String(g.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : g.RENDERER)); })();
const software = softwareDrawn(gpuName) && !/[?&]3d=full\b/.test(location.search);
lean.on = software; renderer.setPixelRatio(software ? 0.4 : Math.min(devicePixelRatio, 2));
if (software) $('#airlg').insertAdjacentHTML('afterend', '<p class="note" id="lowgl">This browser has no graphics card to draw with, so the Physical view uses a lower resolution and less detail, and furnishes only the nearest floors.</p>');
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
stage.appendChild(renderer.domElement);
const labels = new CSS2DRenderer(); labels.domElement.className = 'labels'; stage.appendChild(labels.domElement);
// Scene colours that follow the page theme; device and state colours do not.
const SCENE = { light: { bg: 0xF3F7F8, ground: ['#f7f9fb', '#ecf0f4', '#e2e8ed'], grid: [0xC3D9E1, 0xDCE8ED], slab: 0xD5DADF, line: 0x565A66, faint: 0x9A9DA8, cable: 0x5B5F6B },
  dark: { bg: 0x101412, ground: ['#1d2420', '#161b18', '#101412'], grid: [0x36403A, 0x262E29], slab: 0x46534B, line: 0xDEE8E1, faint: 0x8A978E, cable: 0xC5D0C9 } };
const SC = () => SCENE[theme()];
const scene = new THREE.Scene(); scene.background = new THREE.Color(SC().bg); scene.fog = new THREE.Fog(SC().bg, 260, 640);
const camera = new THREE.PerspectiveCamera(42, 1, 0.5, 2000);
const controls = new OrbitControls(camera, renderer.domElement); controls.enableDamping = !reduced; controls.dampingFactor = 0.08; controls.maxPolarAngle = Math.PI * 0.49;
// Light: a soft studio environment for reflections and fill, and one sun for the shadows. The dark theme is the same site at dusk.
// A model with generated walls stands outdoors under a sky, which also lights it and is reflected in the glass. Imported plans keep the plain studio.
const pmrem = new THREE.PMREMGenerator(renderer), studioEnv = pmrem.fromScene(new RoomEnvironment(), 0.04).texture, sky = skyDome(), skyEnv = {}; sky.visible = false; scene.add(sky);
const outdoors = () => (model.walls ?? []).some((w) => w.boundary && w.ext);
function skyLight(look) { if (!skyEnv[look]) { const s = new THREE.Scene(), d = skyDome(); d.material.uniforms.uDusk.value = +(look === 'dark'); d.material.uniforms.uPlain.value = 1; s.add(d); skyEnv[look] = pmrem.fromScene(s, 0.01).texture; } return skyEnv[look]; }
const sun = new THREE.DirectionalLight(0xffecd2, 3); sun.castShadow = true; sun.shadow.mapSize.setScalar(software ? 1024 : 4096); sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.04; sun.shadow.radius = 3; scene.add(sun, sun.target);
// Draw only when something can have changed: a few frames after any input, camera move, layout, theme or finished layer. A redraw every two seconds covers anything missed.
const draw = { frames: 8, last: 0, was: new THREE.Matrix4() }, wake = (n = 3) => { draw.frames = Math.max(draw.frames, n); };
for (const e of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'keydown', 'click', 'input', 'change']) document.addEventListener(e, () => wake(), { capture: true, passive: true });
renderer.shadowMap.autoUpdate = false; // the site stands still: shadows are redrawn when something moves (layoutDevices), not every frame
function lightScene() { // the shadow map covers the site and no more, so its detail goes where the building is
  const dark = theme() === 'dark'; scene.environmentIntensity = dark ? 0.32 : 0.62; sun.intensity = dark ? 0.55 : 2.9; sun.color.set(dark ? 0xa9c6e8 : 0xffecd2); glowScale.value = dark ? 1 : 0.35;
  const real = outdoors(), A = AIRLIGHT[theme()]; sky.visible = real; sky.material.uniforms.uDusk.value = +dark; sky.material.uniforms.uFog.value.set(...[16, 8, 0].map((k) => ((A.fog >> k) & 255) / 255)); scene.environment = real ? skyLight(theme()) : studioEnv; ground.material = real ? grass[theme()] : plain; grid.visible = !real; renderer.toneMappingExposure = real ? A.exposure : 1; scene.fog.color.set(real ? A.fog : SC().bg); Object.assign(scene.fog, real ? { near: 160, far: 720 } : { near: 260, far: 640 });
  if (real) { scene.environmentIntensity = A.env; sun.intensity = A.sunI; sun.color.set(A.sun); plantLight(theme()); }
  const b = new THREE.Box3(); for (const r of model.rooms) { const [x, y, z, w, h, d] = r.box; b.expandByPoint(new THREE.Vector3(x, y, z)); b.expandByPoint(new THREE.Vector3(x + w, y + h, z + d)); } if (b.isEmpty()) return;
  const c = b.getCenter(new THREE.Vector3()), R = b.getSize(new THREE.Vector3()).length() / 2 + 12; sun.target.position.copy(c); sun.position.copy(c).add(new THREE.Vector3(-0.55, 0.95, 0.5).normalize().multiplyScalar(R * 2));
  Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 1, far: R * 4 }); sun.shadow.camera.updateProjectionMatrix(); sun.target.updateMatrixWorld();
}
const groundCv = Object.assign(document.createElement('canvas'), { width: 512, height: 512 }), groundTex = new THREE.CanvasTexture(groundCv); groundTex.colorSpace = THREE.SRGBColorSpace;
function groundPaint() { const x = groundCv.getContext('2d'), g = x.createRadialGradient(256, 256, 20, 256, 256, 256), [a, b, c] = SC().ground; g.addColorStop(0, a); g.addColorStop(0.6, b); g.addColorStop(1, c); x.fillStyle = g; x.fillRect(0, 0, 512, 512); groundTex.needsUpdate = true; }
const plain = new THREE.MeshStandardMaterial({ map: groundTex, roughness: 1, metalness: 0 }), grass = Object.fromEntries(['light', 'dark'].map((k) => [k, surface(new THREE.MeshStandardMaterial({ color: OUT[k].grass, roughness: 1 }), { of: 'grass', size: 4, vary: 0.75, bump: 0.5 })])), ground = new THREE.Mesh(new THREE.CircleGeometry(1100, 96), plain); whenReady(() => wake(4));
{ groundPaint(); ground.rotation.x = -Math.PI / 2; ground.position.set(80, -0.12, 20); ground.receiveShadow = true; scene.add(ground); }
var grid = null;
function gridBuild() { if (grid) { scene.remove(grid); grid.geometry.dispose(); grid.material.dispose(); } grid = new THREE.GridHelper(700, 70, ...SC().grid); grid.position.set(80, -0.05, 20); grid.material.transparent = true; grid.material.opacity = 0.28; scene.add(grid); }
gridBuild();

const state = { explode: 0, level: 0, cells: false, cables: false, chan: false, axes: false, mode: 'physical', sel: null, hover: null, ztp: null };
let outdoorView = null;
const decor = new THREE.Group(); scene.add(decor); // buildings
const meshes = new Map(); // id -> mesh
const tags = new Map(); // id -> CSS2DObject (fail tags)
const devById = () => Object.fromEntries(model.devices.map((d) => [d.id, d]));
let D = devById();

const outlineMat = (c, o) => new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: o });
const decorMats = [];
const fadeLabel = (n) => ({ set opacity(v) { n.style.opacity = v; }, get opacity() { return 1; } });
const labelAt = (g, cls, text, x, y, z, fade = true) => { const n = el('div', { class: cls }, text), o = new CSS2DObject(n); o.position.set(x, y, z); g.add(o); if (fade) decorMats.push([fadeLabel(n), 1]); return o; };
const bounds = (rs) => ({ x0: Math.min(...rs.map((r) => r.box[0])), z0: Math.min(...rs.map((r) => r.box[2])), x1: Math.max(...rs.map((r) => r.box[0] + r.box[3])), z1: Math.max(...rs.map((r) => r.box[2] + r.box[5])) });
// One floor of a model that carries generated walls (building.js): scene3d.js draws it; this adds the names.
function dressedFloor(g, fr, walls, doors, taken) {
  const y = Math.min(...fr.map((r) => r.box[1])), u = g.userData; const b = model.campuses[u.campus].buildings[u.building]; buildFloor(g, { rooms: fr, walls, doors, taken, wallH: b.floor_h ?? 4, look: theme(), front: !isLandmark(b.look) });
  for (const r of fr) if (!r.part && !(r.seating && r.box[3] * r.box[5] < 700)) if (isOutdoorRoom(r) || ['auditorium', 'gym', 'cafeteria', 'library', 'warehouse'].includes(r.archetype) || r.box[3] * r.box[5] >= (isLandmark(model.campuses[u.campus].buildings[u.building].look) ? 45 : 400)) if (u.top || isOutdoorRoom(r) || isLandmark(model.campuses[u.campus].buildings[u.building].look)) labelAt(g, 'rl', r.name, r.box[0] + r.box[3] / 2, y + (isOutdoorRoom(r) ? 1.5 : r.box[4] + 0.4), r.box[2] + r.box[5] / 2);
}
// Rooms without generated walls (imported plans, older projects): the room volumes as outlines with a light fill.
function boxedFloor(g, fr) {
  const { x0, z0, x1, z1 } = bounds(fr), y = fr[0].box[1];
  const slab = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.3, z1 - z0), new THREE.MeshStandardMaterial({ color: SC().slab, transparent: true, opacity: 0.9, roughness: 0.85 }));
  slab.receiveShadow = true; slab.position.set((x0 + x1) / 2, y, (z0 + z1) / 2); g.add(slab); decorMats.push([slab.material, 0.72]);
  const edge = new THREE.LineSegments(new THREE.EdgesGeometry(slab.geometry), outlineMat(SC().line, 0.9)); edge.position.copy(slab.position); g.add(edge); decorMats.push([edge.material, 0.9]);
  for (const r of fr) {
    const [rx, ry, rz, rw, rh, rd] = r.box; const bx = new THREE.BoxGeometry(rw - 0.4, rh - 0.4, rd - 0.4);
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(bx), outlineMat(r.archetype === 'storage' ? SC().faint : SC().line, 0.55));
    e.position.set(rx + rw / 2, ry + rh / 2, rz + rd / 2); g.add(e); decorMats.push([e.material, 0.55]);
    const fillM = new THREE.Mesh(bx, new THREE.MeshBasicMaterial({ color: TINT[r.archetype] || 0xA9B0B2, transparent: true, opacity: 0.12, depthWrite: false })); fillM.position.copy(e.position); g.add(fillM); decorMats.push([fillM.material, 0.12]);
    if (['auditorium', 'gym', 'cafeteria', 'library'].includes(r.archetype)) labelAt(g, 'rl', r.name, rx + rw / 2, ry + rh + 0.4, rz + rd / 2);
  }
}
// Group.clear() only tells its direct children they were removed, so labels nested in the floor groups would leave their HTML on the page
function emptyDecor() {
  const nested = []; decor.traverse((o) => { if (o.isCSS2DObject) nested.push(o); else { o.geometry?.dispose(); for (const m of [o.material].flat()) m?.dispose(); if (o.isInstancedMesh) o.dispose(); } });
  for (const o of nested) o.removeFromParent();
  decor.clear(); decorMats.length = 0;
}
// Wired equipment that stands at one point on the plan, bottom to top: drawn in an open frame, as a rack.
const RACKED = new Set(['access-switch', 'core-switch', 'firewall', 'pdu', 'nvr']);
function racksOn(campus, building, floor) {
  const m = new Map(); for (const d of model.devices) if (RACKED.has(d.type) && d.campus === campus && d.building === building && (d.floor ?? 1) === floor) { const k = `${d.pos[0].toFixed(1)}|${d.pos[2].toFixed(1)}`, r = m.get(k); if (r) { r.y0 = Math.min(r.y0, d.pos[1]); r.y1 = Math.max(r.y1, d.pos[1]); r.n++; } else m.set(k, { x: d.pos[0], z: d.pos[2], y0: d.pos[1], y1: d.pos[1], n: 1 }); }
  return [...m.values()];
}
// The ground another campus of the same model uses: its rooms and its road, so no tree of one site stands in the other.
const theirs = (ck) => Object.keys(model.campuses).filter((k) => k !== ck).flatMap((k) => { const rs = model.rooms.filter((r) => r.campus === k); if (!rs.length) return []; const { road, drives } = siteLayout(rs); return [...rs.filter((r) => (r.floor ?? 1) === 1).map((r) => [r.box[0] - 6, r.box[2] - 6, r.box[0] + r.box[3] + 6, r.box[2] + r.box[5] + 6]), [road[0], road[1] - 4, road[2], road[3] + 4], ...drives]; });
// The scenery is built when the 3D view is first opened, so a project that opens on its plan does not wait for it.
let bare = true;
function scenery() { bare = paused(); if (bare) return; lightScene(); buildDecor(); layoutDevices(); }
function buildDecor() {
  emptyDecor(); const on = (list, ck, bk, f) => (list ?? []).filter((w) => w.campus === ck && w.building === bk && w.floor === f && (w.boundary || w.kind));
  for (const [ck, c] of Object.entries(model.campuses)) {
    const all = Object.entries(c.buildings).flatMap(([bk, b]) => Array.from({ length: b.floors }, (_, i) => drawnRooms(model.rooms.filter((r) => r.campus === ck && r.building === bk && r.floor === i + 1), on(model.walls, ck, bk, i + 1))).flat());
    for (const [bk, b] of Object.entries(c.buildings)) {
      const rs = all.filter((r) => r.building === bk);
      for (let f = 1; f <= b.floors; f++) {
        const fr = rs.filter((r) => r.floor === f), walls = on(model.walls, ck, bk, f); if (!fr.length) continue;
        const g = new THREE.Group(); g.userData = { floor: f, campus: ck, building: bk, top: f === b.floors || b.floors < 3 }; // room names on every floor of a tall building would bury it
        const racks = racksOn(ck, bk, f); if (walls.length) dressedFloor(g, fr, walls, on(model.doors, ck, bk, f), racks.map((r) => [r.x, r.z])); else boxedFloor(g, fr); for (const r of racks) { const y = (f - 1) * (b.floor_h ?? 4) + 0.15; rackFrame(g, r.x, r.z, y, r.y1 - y + 0.35); };
        g.position.y = 0; decor.add(g);
      }
      const own = decor.children.filter((g) => g.userData.shell && g.userData.building === bk && g.userData.campus === ck);
      if (isLandmark(b.look)) { if (own.length === b.floors) buildLandmark(own.map((g) => g.userData), theme(), b.look.landmark, b.floor_h ?? 4); }
      else if (decor.children.some((g) => g.userData.shell && g.userData.building === bk && g.userData.campus === ck)) for (let f = 1; f <= b.floors; f++) { // roofs sit on the floor below them, so each shows and hides with its own storey
        const g = decor.children.find((o) => o.userData.shell && o.userData.floor === f && o.userData.building === bk && o.userData.campus === ck); if (!g) continue; const look = theme(), pad = b.look?.helipad;
        const cells = buildRoof(g.userData.shell, { rooms: rs.filter((r) => r.floor === f), above: rs.filter((r) => r.floor === f + 1), look, extra: b.look }), c = pad && f === b.floors && cells.find((q) => pad[0] > q[0] && pad[0] < q[2] && pad[1] > q[1] && pad[1] < q[3]); if (c) { buildPad(g.userData.shell, [...pad, c[4]], look); place(g.userData.shell, 'helicopter', [[pad[0], c[4] + 0.9, pad[1], 0.6]]); }
        if (f === 1) buildPark(g, g.userData.shell, b.look, look);
        for (const s of b.look?.signs ?? []) if (Math.min(b.floors, s.floor ?? 1) === f) buildSign(g.userData.shell, { ...s, at: [s.at[0], (s.floor === undefined ? 0 : Math.min(b.floors, s.floor) * (b.floor_h ?? 4)) + s.at[1], s.at[2]] }, look);
      }
      const at = rs.filter((r) => !isOutdoorRoom(r)), q = bounds(at.length ? at : rs); if (!rs.length) continue;
      labelAt(decor, 'bl', `${bk} · ${b.name}`, (q.x0 + q.x1) / 2, b.floors * (b.floor_h ?? 4) + 5, q.z0).userData = { dec: true, y: b.floors * (b.floor_h ?? 4) + 5, up: b.floors - 1 };
    }
    if (outdoors() && all.length) { const g = new THREE.Group(); g.userData.site = true; const mark = Object.values(c.buildings).map((b) => b.look).find(isLandmark)?.landmark, land = mark ? LAND[mark] : null, { lamps, up } = buildSite(g, all, theme(), theirs(ck), land); if (mark) buildLand(g, theme(), mark); place(g, 'lamppost', lamps.map(([x, z, a]) => [x, up - 0.1, z, a])); decor.add(g); }
    if (all.length && !(outdoors() && Object.keys(model.campuses).length < 2)) { const q = bounds(all); labelAt(decor, 'cl', c.name.toUpperCase(), (q.x0 + q.x1) / 2, 0, q.z1 + 7, false); } // on the ground in front of the campus, clear of every roof
  }
}

// ---------- devices ----------
const mk = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, metalness: 0.1, ...o });
// Equipment is drawn plain, with one small status light. Colour on it only means state: amber to watch, red for a failure, grey for down, or a rollout step.
const PLAIN = 0x8FE3A6; // the status light's own colour, which stands for "nothing to report"
// From far away a life-size AP is a pixel or two, so it hands over to a marker of constant size on screen: the same white disc, thin ring and
// centre dot as on the plan, or its channel number when that layer is on.
const DOT_PX = 15, CH_PX = 24, DOTS = new Map();
function dotMat(color, text, sel) {
  const k = `${color}|${text}|${sel}|${theme()}`; if (DOTS.has(k)) return DOTS.get(k);
  const cv = Object.assign(document.createElement('canvas'), { width: 96, height: 96 }), x = cv.getContext('2d'), plain = color === PLAIN, ink = plain ? '#2b3438' : '#ffffff', disc = (r) => { x.beginPath(); x.arc(48, 48, r, 0, 7); };
  disc(38); x.fillStyle = plain ? '#ffffff' : `#${color.toString(16).padStart(6, '0')}`; x.fill(); x.lineWidth = sel ? 14 : 9; x.strokeStyle = sel ? LOOKS[theme()].select : plain ? '#2b3438' : '#ffffff'; x.stroke();
  if (text) { x.fillStyle = ink; x.font = `700 ${text.length > 2 ? 34 : 42}px -apple-system,"Helvetica Neue",Arial,sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, 48, 51); }
  else { disc(23); x.lineWidth = 3; x.strokeStyle = plain ? '#9aa4a8' : '#ffffff'; x.stroke(); disc(8); x.fillStyle = ink; x.fill(); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; const m = new THREE.SpriteMaterial({ map: t, sizeAttenuation: false, depthWrite: false, toneMapped: false, fog: false }); DOTS.set(k, m); return m;
}
function dotPaint(m) { const u = m.userData; if (u.dot) u.dot.material = dotMat(u.tint ?? PLAIN, state.chan ? String(chanNow().get(u.id) ?? '-') : '', state.sel === u.id); }
let chanC = { r: null, ov: null, m: new Map() };
function chanNow() { // 5 GHz channel per AP: the planner's when the Plan view uses it, else the design's
  const r = rfNow(), ov = chOverride()?.ch['5'] ?? null; if (chanC.r !== r || chanC.ov !== ov) chanC = { r, ov, m: new Map(r.rows.map((w) => [w.id, ov?.get(w.id) ?? w.channel])) }; return chanC.m;
}
const AP_SCALE = 1.6; // 0.35 m across: a little over life size
function drawDots() { // before each frame: marker or model, whichever is larger on screen
  const u = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / Math.max(1, stage.clientHeight), base = state.chan ? CH_PX : DOT_PX;
  for (const m of meshes.values()) { const q = m.userData.dot; if (!q) continue; const px = base * (state.sel === m.userData.id ? 1.4 : 1), far = (0.22 * AP_SCALE) / (camera.position.distanceTo(m.position) * u) < px; q.visible = far || state.chan; m.userData.kit.visible = !far; q.scale.setScalar((px * u) / m.scale.x); }
}
const part = (geo, m, x = 0, y = 0, z = 0) => { const k = new THREE.Mesh(geo, m); k.position.set(x, y, z); k.castShadow = true; return k; };
const bx = (w, h, d, m, x = 0, y = 0, z = 0) => part(new THREE.BoxGeometry(w, h, d), m, x, y, z);
function buildModel(d) {
  const g = new THREE.Group(), accents = [], bodies = [];
  const acc = (c, i = 0.7) => { const m = mk(c, { emissive: c, emissiveIntensity: i, roughness: 0.35 }); accents.push(m); return m; };
  const body = (c, o) => { const m = mk(c, o); bodies.push(m); return m; };
  const base = ['isp', 'cloud'].includes(d.type) ? TYPE[d.type] : PLAIN, flags = []; let kit = null, dot = null;

  // Equipment comes from the kit. A coloured bar or ring appears on a piece only while it has something to report.
  const flag = (o) => { o.visible = base !== PLAIN; flags.push(o); g.add(o); return o; }, strip = (w, y, z) => flag(bx(w, 0.035, 0.02, acc(base, 1), 0, y, z));
  if (d.type === 'ap') {
    const out = isOutdoorRoom(model.rooms.find((r) => r.campus === d.campus && r.building === d.building && r.floor === d.floor && r.name === d.room) ?? {});
    kit = kitMesh(out ? 'netapout' : 'netap', AP_SCALE); g.add(kit);
    if (out) { const mast = part(new THREE.CylinderGeometry(0.035, 0.05, d.pos[1], 12), body(0x9aa3a8, { metalness: 0.6, roughness: 0.4 }), 0, -d.pos[1] / 2, -0.06); mast.raycast = () => {}; g.add(mast); }
    else kit.rotation.x = Math.PI; // face up: from above, in a cut-away building, the back plate would hide it
    const ring = flag(part(new THREE.TorusGeometry(0.24, 0.012, 10, 48), acc(base))); ring.rotation.x = Math.PI / 2; ring.position.y = out ? 0 : 0.03;
    dot = new THREE.Sprite(dotMat(PLAIN, '', false)); dot.position.y = 0.05; dot.renderOrder = 4; g.add(dot);
  } else if (d.type === 'access-switch') { g.add(kitMesh('netswitch', GEAR_SCALE)); strip(0.54, 0.066, 0.01);
  } else if (d.type === 'core-switch') { g.add(kitMesh('netcore', GEAR_SCALE)); strip(0.54, 0.122, 0.01);
  } else if (d.type === 'firewall') { g.add(kitMesh('netfirewall', GEAR_SCALE)); strip(0.54, 0.066, 0.01);
  } else if (d.type === 'pdu') { g.add(kitMesh('netpdu', GEAR_SCALE)); strip(0.54, 0.066, 0.01);
  } else if (d.type === 'nvr') { g.add(kitMesh('netnvr', GEAR_SCALE)); strip(0.54, 0.122, 0.01);
  } else if (d.type === 'gateway') { g.add(kitMesh('netgateway', 3)); strip(0.6, 0.14, 0.23);
  } else if (d.type === 'camera') { g.add(kitMesh('netcamera', 1.6)); const ring = flag(part(new THREE.TorusGeometry(0.16, 0.01, 8, 32), acc(base))); ring.rotation.x = Math.PI / 2; ring.position.y = -0.06;
  } else if (d.type === 'sensor') { g.add(kitMesh('netsensor', 1.6)); flag(bx(0.16, 0.015, 0.16, acc(base, 1), 0, 0.01, 0));
  } else if (d.type === 'isp') {
    for (const [x, y, z, r] of [[-1.6, 0, 0, 1.3], [0, 0.5, 0, 1.8], [1.7, 0, 0, 1.25], [0.2, -0.2, 1, 1.2], [-0.6, -0.1, -1, 1.1]]) g.add(part(new THREE.SphereGeometry(r, 24, 16), acc(base, 0.3), x, y, z));
  } else if (d.type === 'cloud') {
    g.add(part(new THREE.SphereGeometry(3.6, 32, 20), acc(base, 0.45)));
    const w = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(7, 1)), new THREE.LineBasicMaterial({ color: 0xcfe0ff, transparent: true, opacity: 0.8 })); g.add(w);
    const ring = part(new THREE.TorusGeometry(9.5, 0.14, 8, 90), acc(0xC2410C, 0.8)); ring.rotation.x = Math.PI / 2.4; g.add(ring);
  }
  g.traverse((o) => { if (o.isMesh || o.isInstancedMesh) o.castShadow = true; });
  return { group: g, accents, bodies, base, flags, kit, dot };
}
const cellMat = new THREE.MeshBasicMaterial({ color: 0xC2410C, transparent: true, opacity: 0.05, depthWrite: false });
function setAccent(m, c, i) {
  const u = m.userData; u.accents.forEach((a) => { a.color.set(c); a.emissive.set(c); a.emissiveIntensity = i; }); u.flags.forEach((f) => { f.visible = c !== PLAIN; });
  u.tint = c; dotPaint(m);
}
function buildDevices() {
  for (const m of meshes.values()) { m.parent?.remove(m); m.traverse((o) => { if (o.isMesh && o.material !== kitMaterial) o.geometry.dispose(); }); }
  meshes.clear();
  for (const d of model.devices) {
    const { group, accents, bodies, base, flags, kit, dot } = buildModel(d);
    group.userData = { id: d.id, base, s: 1, accents, bodies, flags, kit, dot }; group.scale.setScalar(group.userData.s);
    if (d.type === 'ap') { const cell = new THREE.Mesh(new THREE.SphereGeometry(7, 14, 10), cellMat); cell.visible = false; cell.userData.cell = true; cell.scale.setScalar(1 / group.userData.s); cell.raycast = () => {}; group.add(cell); }
    scene.add(group); meshes.set(d.id, group);
  }
}
const phys = (d) => { const f = d.floor && d.building ? (d.floor - 1) * state.explode : 0; return [d.pos[0], d.pos[1] + f, d.pos[2]]; };
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

// ---------- links ----------
let segs, dashed = [];
function buildLinks() {
  if (segs) { scene.remove(segs); segs.geometry.dispose(); } dashed.forEach((l) => { scene.remove(l); l.geometry.dispose(); }); dashed = [];
  const solid = model.links.filter((l) => !['wan', 'vpn'].includes(l.kind) && !(l.kind === 'mgmt' && l.a === 'DASHBOARD'));
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(solid.length * 24), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(solid.length * 24), 3));
  segs = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.6 })); segs.frustumCulled = false; segs.userData.links = solid; scene.add(segs);
  for (const l of model.links.filter((x) => ['wan', 'vpn'].includes(x.kind) || (x.kind === 'mgmt' && x.a === 'DASHBOARD'))) {
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineDashedMaterial({ color: LINK[l.kind], dashSize: l.kind === 'vpn' ? 4 : 2, gapSize: 2, transparent: true, opacity: 0.9 }));
    line.userData.link = l; line.frustumCulled = false; scene.add(line); dashed.push(line);
  }
  updateLinks();
}
const flash = {};
function updateLinks() {
  const solid = segs.userData.links, pos = segs.geometry.attributes.position, col = segs.geometry.attributes.color; const c = new THREE.Color();
  solid.forEach((l, i) => {
    const a = phys(D[l.a]), b = phys(D[l.b]), top = Math.max(a[1], b[1]) + 0.3;
    // AP cables run square to the building above the ceiling, then drop to the rack. Drawn that way only: lengths come from cableLength().
    const way = l.kind === 'cable' ? [a, [a[0], top, a[2]], [a[0], top, b[2]], [b[0], top, b[2]], b] : [a, b, b, b, b]; for (let k = 0; k < 4; k++) { pos.setXYZ(i * 8 + k * 2, ...way[k]); pos.setXYZ(i * 8 + k * 2 + 1, ...way[k + 1]); }
    const hid = (l.kind === 'cable' && !state.cables && l.a !== state.sel && l.b !== state.sel) || (hasShell && (!deviceShown(D[l.a]) || !deviceShown(D[l.b]))); // the selected device always shows its cables
    c.set(l.kind === 'cable' || l.kind === 'fiber' ? SC().cable : LINK[l.kind]); if (flash[i] && performance.now() - flash[i] < 600) c.set(0xffffff); if (hid) for (let k = 0; k < 8; k++) pos.setXYZ(i * 8 + k, ...a); // no length, so nothing is drawn
    for (let k = 0; k < 8; k++) col.setXYZ(i * 8 + k, c.r, c.g, c.b);
  });
  pos.needsUpdate = col.needsUpdate = true;
  for (const line of dashed) { const l = line.userData.link; const a = phys(D[l.a]), b = phys(D[l.b]); line.geometry.setFromPoints([new THREE.Vector3(...a), new THREE.Vector3(...b)]); line.computeLineDistances(); }
}
function layoutDevices() {
  for (const d of model.devices) { const m = meshes.get(d.id); if (m) m.position.set(...phys(d)); }
  const wan = (id) => ['cloud', 'isp'].includes(D[id]?.type); // ISPs and the cloud are off site: they are in the network diagram, not in the 3D scene
  for (const [id, m] of meshes) if (wan(id)) m.visible = false;
  for (const line of dashed) line.visible = !(wan(line.userData.link.a) || wan(line.userData.link.b));
  decor.children.forEach((c) => { const u = c.userData; if (u.floor) c.position.y = (u.floor - 1) * state.explode; else if (u.dec) c.position.y = u.y + u.up * state.explode; });
  for (const [m, base] of decorMats) m.opacity = base; axes.visible = state.axes;
  ghosts.visible = !!AP.prop; for (const g of ghosts.children) { const d = g.userData.ghost || g.userData.rm, p = phys(d); g.position.set(p[0], p[1] + (g.userData.lift || 0), p[2]); g.scale.setScalar(g.userData.ghost && AP.sel === g.userData.ghost.id && !g.userData.lift ? 1.35 : 1); } // proposal ghosts follow the floor explode
  showFloors(); updateLinks(); renderer.shadowMap.needsUpdate = true; wake();
}
// Which storeys show, like the buttons in an elevator. 0: the finished outside. n: storey n opened up, the ones above it lifted away, the ones below whole.
// With the floors pulled apart (the Explode slider) every storey is open.
const floorState = (f) => (state.explode > 0 ? 'cut' : !state.level ? 'shell' : f > state.level ? 'off' : f === state.level ? 'cut' : 'shell');
const topOf = (d) => model.campuses[d.campus]?.buildings?.[d.building]?.floors ?? 1;
function deviceShown(d) { if (!d.building || !d.floor || !hasShell) return true; const s = floorState(d.floor); return s === 'cut' || (s === 'shell' && outdoorIds.has(d.id)); }
let hasShell = false; const outdoorIds = new Set();
function showFloors() {
  hasShell = decor.children.some((c) => c.userData.shell); outdoorIds.clear(); const open = new Set(model.rooms.filter(isOutdoorRoom).map((r) => `${r.campus}|${r.building}|${r.floor}|${r.name}`)); for (const d of model.devices) if (d.room && open.has(`${d.campus}|${d.building}|${d.floor}|${d.room}`)) outdoorIds.add(d.id);
  for (const g of decor.children) { const u = g.userData; if (!u.floor || !u.shell) continue; const s = floorState(u.floor); g.visible = s !== 'off'; u.cut.visible = s === 'cut'; u.shell.visible = s === 'shell'; g.traverse((o) => { if (o.isCSS2DObject) o.visible = s === 'cut'; }); }
  for (const m of meshes.values()) { const d = D[m.userData.id]; if (d && !['cloud', 'isp'].includes(d.type)) m.visible = deviceShown(d); }
  if (hasShell) { const A = AIRLIGHT[theme()], open = theme() === 'dark' && (state.level > 0 || state.explode > 0); scene.environmentIntensity = A.env * (open ? 1.9 : 1); sun.intensity = A.sunI * (open ? 2.6 : 1); } // an open storey has its lights on
  for (const b of document.querySelectorAll('#floors button')) b.setAttribute('aria-pressed', String(state.explode ? false : +b.dataset.f === state.level));
}
function setLevel(n, say = true) { state.level = n; if (state.explode) { state.explode = 0; $('#explode').value = 0; } layoutDevices(); eyeKids = null; if (say && n && state.sel && D[state.sel]?.floor && D[state.sel].floor !== n) select(null); }
function buildFloors() { // one button per storey, top storey first, as in an elevator
  const box = $('#floors'), n = Math.max(1, ...Object.values(model.campuses).flatMap((c) => Object.values(c.buildings).map((b) => b.floors ?? 1))); box.replaceChildren(); box.hidden = !outdoors(); if (box.hidden) return;
  box.append(el('button', { type: 'button', 'data-f': '0', title: 'The finished building from outside', onclick: () => setLevel(0) }, 'Outside')); for (let f = n; f >= 1; f--) box.append(el('button', { type: 'button', 'data-f': String(f), title: `Open floor ${f}`, 'aria-label': `Floor ${f}`, onclick: () => setLevel(f) }, n > 1 ? String(f) : 'Inside'));
}



// ---------- RF what-if: interference, channels, radar ----------
let rfOn = false; const RFS = { ...DEFAULT_RF }; const VCOL = { ok: PLAIN, warn: 0xC27C0E, fail: 0xB3261E, down: 0x6B7378 };
const RFC = [
  ['rssi', 'Client signal vs model (offset)', 'range', -75, -50, 1, (v) => `${v + 62 >= 0 ? '+' : ''}${v + 62} dB`], ['ext', 'Outside Wi-Fi (neighbouring buildings)', 'range', -95, -60, 1, (v) => (v <= -95 ? 'off' : `${v} dBm`)],
  ['clientTx', 'Client transmit power', 'range', 8, 20, 1, (v) => `${v} dBm`], ['wallDb', 'Loss per wall (about every 8 m)', 'range', 2, 12, 0.5, (v) => `${v} dB`], ['floorDb', 'Loss per floor', 'range', 8, 24, 1, (v) => `${v} dB`],
  ['noiseRise', 'Noise floor rise', 'range', 0, 20, 1, (v) => `+${v} dB`], ['power', 'Power change, all APs', 'range', -9, 9, 1, (v) => `${v > 0 ? '+' : ''}${v} dB`],
  ['width', '5 GHz width', 'select', [20, 40], (v) => `${v} MHz`], ['nss', 'Client streams', 'select', [1, 2], (v) => `${v}`], ['extSet', 'Outside channels in use', 'select', ['few', 'most'], (v) => v],
  ['dfs', 'Allow DFS channels', 'check'], ['radar', 'Radar event on DFS channels', 'check'], ['paths', 'Paths between floors', 'select', ['plan', '3d'], (v) => (v === '3d' ? '3D (through each slab)' : 'Plan (midpoint split)')],
  ['duty', 'Outside Wi-Fi activity (duty)', 'range', 0.05, 1, 0.05, (v) => `${Math.round(v * 100)}%`],
];
// Control groups. Any numeric or boolean DEFAULT_RF key not listed here (the engine may add some) is rendered generically under Model internals.
const RFG = [['env', 'Environment', ['ext', 'extSet', 'noiseRise', 'radar', 'dfs', 'wallDb', 'floorDb', 'paths']], ['cli', 'Clients', ['rssi', 'nss', 'clientTx', 'fleet']], ['ap', 'AP and design', ['width', 'power']], ['int', 'Model internals', ['duty']]];
// Named scenarios: overrides applied on top of DEFAULT_RF. Edit freely; only DEFAULT_RF keys are meaningful.
const PRESETS = [
  { id: 'baseline', name: 'Baseline design', set: {}, desc: 'The design as generated: 20 MHz on 5 GHz, no DFS, typical client.', basis: 'Basis: the design model.' },
  { id: 'hd', name: 'High-density guidance', set: { width: 20, dfs: true }, desc: '20 MHz with DFS channels added to the reuse plan.', basis: 'Basis: Cisco 9800 best practices, Meraki HD guide, CommScope K-12 checklist (20 MHz, use DFS).' },
  { id: 'cap', name: 'Capacity first', set: { width: 40, dfs: true }, desc: '40 MHz with DFS, where load needs the wider channel.', basis: 'Basis: widen only where load needs it; Cisco RF reference.' },
  { id: 'test', name: 'Test-morning worst case', set: { rssi: -67, nss: 1, noiseRise: 3, fleet: DEFAULT_FLEET }, desc: 'Cell-edge clients, one stream, +3 dB noise, full client fleet.', basis: 'Basis: stress case built from the design requirements (-67 dBm cell edge).' },
  { id: 'crowd', name: 'Crowded neighbourhood', set: { ext: -70, extSet: 'most' }, desc: 'Outside Wi-Fi at -70 dBm on most 5 GHz channels.', basis: 'Basis: outside Wi-Fi above carrier sense (-82 dBm).' },
  { id: 'radar', name: 'Radar event', set: { width: 40, dfs: true, radar: true }, desc: 'Radar on the DFS channels at 40 MHz: those APs leave the air.', basis: 'Basis: stress case, not a measured event.' },
  { id: 'block', name: 'Block and concrete', set: { wallDb: 10, floorDb: 16 }, desc: 'Heavier walls (10 dB) and floors (16 dB). Assumption ranges, not measured.', basis: 'Basis: iBwave 2018 drywall/brick 5 GHz figures, ITU-R P.1238 office floor loss (secondary summary).' },
];
let RFP = 'baseline', mver = 0, rfC = { k: '', r: null }; const RFOPEN = { env: true, cli: false, ap: false, int: false };
const presetOf = () => PRESETS.find((p) => p.id === RFP) || PRESETS[0];
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const changed = (k, t) => !same(RFS[k], t[k]);
const isCustom = () => { const t = { ...DEFAULT_RF, ...presetOf().set }; return Object.keys({ ...t, ...RFS }).some((k) => !CAL_KEYS.includes(k) && changed(k, t)); }; // an applied calibration is not a scenario change
const presetLabel = () => (isCustom() ? `Custom (from ${presetOf().name})` : presetOf().name);
const rfNow = () => { const k = mver + JSON.stringify(RFS); if (rfC.k !== k) rfC = { k, r: rfReport(model, RFS) }; return rfC.r; };
function applyPreset(id) { const f = document.activeElement?.id; RFP = id; for (const k of Object.keys(RFS)) delete RFS[k]; Object.assign(RFS, structuredClone(DEFAULT_RF), structuredClone(presetOf().set), structuredClone(calSaved ?? {})); rfBuild(); if (f) document.getElementById(f)?.focus(); }
const pickCell = (id) => { if (D[id]) { select(id); focusOn(id); activateTab('insp'); } };
// Controls are built once per preset (rfBuild) so a slider keeps its drag; results are refreshed in place (rfUpdate).
function rfControl([k, label, type, a, b, c, fmt]) {
  const id = `rf-${k}`, row = el('label', { class: 'rfr', for: id }, el('span', {}, label)), out = el('output', { for: id });
  const set = (v) => { if (!validRfValue(v, k)) { const input = document.getElementById(id); if (input) input.value = RFS[k]; return; } RFS[k] = v; if (fmt) out.textContent = fmt(v); rfUpdate(); };
  if (type === 'range') { out.textContent = fmt(RFS[k]); row.append(el('input', { id, type: 'range', min: a, max: b, step: c, value: RFS[k], oninput: (e) => set(+e.target.value) }), out); }
  else if (type === 'select') { const i = el('select', { id, onchange: (e) => set(typeof a[0] === 'number' ? +e.target.value : e.target.value) }); a.forEach((v) => i.append(el('option', { value: v, ...(v === RFS[k] ? { selected: '' } : {}) }, b(v)))); row.append(i, el('span')); }
  else if (type === 'num') { row.classList.add('gen'); row.append(el('input', { id, type: 'number', step: 'any', value: RFS[k], onchange: (e) => { if (e.target.value !== '' && Number.isFinite(+e.target.value)) set(+e.target.value); } }), el('output', {}, `def ${DEFAULT_RF[k]}`)); }
  else { const i = el('input', { id, type: 'checkbox', onchange: (e) => set(e.target.checked) }); const own = k === 'dfs' && !!model.dfs; i.checked = own || !!RFS[k]; i.disabled = own; row.append(i, el('span', {}, own ? 'always on in this design' : '')); }
  return row;
}
function rfBuild() {
  const pre = $('#rfpre'), p = presetOf(); pre.innerHTML = '';
  const ps = el('select', { id: 'rf-preset', onchange: (e) => e.target.value !== '__custom' && applyPreset(e.target.value) }, el('option', { value: '__custom', hidden: '' }, ''), PRESETS.map((x) => el('option', { value: x.id }, x.name)));
  pre.append(el('label', { for: 'rf-preset', class: 'prel' }, 'Scenario'), ps, el('button', { type: 'button', class: 'lnk', id: 'rf-repre', hidden: '', onclick: () => applyPreset(RFP) }, ''), el('p', { class: 'pred' }, p.desc), el('p', { class: 'src' }, p.basis));
  const box = $('#rfbox'); box.innerHTML = ''; const listed = new Set(RFG.flatMap((g) => g[2]));
  const extra = Object.keys(DEFAULT_RF).filter((k) => !listed.has(k) && ['number', 'boolean'].includes(typeof DEFAULT_RF[k]));
  for (const [gid, gname, keys] of RFG) {
    const ctl = el('div', { class: 'rfc' });
    for (const k of keys) { if (k === 'fleet') ctl.append(el('div', { id: 'rffleet', class: 'fleet' })); else { const c = RFC.find((x) => x[0] === k); if (c) ctl.append(rfControl(c)); } }
    if (gid === 'int') extra.forEach((k) => ctl.append(rfControl([k, k, typeof DEFAULT_RF[k] === 'boolean' ? 'check' : 'num'])));
    box.append(el('details', { class: 'grp rfg', ...(RFOPEN[gid] ? { open: '' } : {}), ontoggle: (e) => (RFOPEN[gid] = e.target.open) }, el('summary', {}, gname, el('span', { 'data-g': gid })), ctl));
  }
  box.append(el('p', { class: 'note', id: 'rffacts' }), el('p', { class: 'note', id: 'rflink' }), el('h4', {}, 'Worst eight cells'), el('div', { id: 'rfworst' }), el('button', { type: 'button', class: 'act', onclick: () => applyPreset('baseline') }, 'Reset to the baseline design'));
  rfFleet(); rfUpdate();
}
function intRender() {
  const f = document.activeElement?.id;
  interferencePane({ box: $('#rfint'), el, model: () => model, rooms: () => { const f = FLOORS[HM.fi] ?? FLOORS[0]; return model.rooms.filter((r) => r.campus === f?.campus && r.building === f?.building && r.floor === f?.floor); }, report: rfNow, dfs: () => usesDfs(RFS, model), commit,
    avoid: { get: () => RFS.avoidSources, set: (v) => { if (v) RFS.avoidSources = true; else delete RFS.avoidSources; rfUpdate(); } } });
  crowdPane({ box: $('#rfcrowd'), el, model: () => model, commit });
  if (f === 'crowd' || f?.startsWith('int-')) document.getElementById(f)?.focus();
}
function rfFleet() {
  const fl = RFS.fleet, box = $('#rffleet'); box.innerHTML = '';
  const t = el('input', { id: 'rf-fleet', type: 'checkbox', onchange: (e) => { RFS.fleet = e.target.checked ? structuredClone(DEFAULT_FLEET) : null; rfFleet(); rfUpdate(); } }); t.checked = !!fl;
  box.append(el('label', { class: 'rfr', for: 'rf-fleet' }, el('span', {}, 'Model the client fleet (per-class streams, width, uplink, 6 GHz)'), t, el('span', {})));
  if (!fl) return;
  const out = el('output', {}, `${Math.round(fl.sixShare * 100)}%`);
  box.append(el('p', { class: 'note' }, 'Shares are an ASSUMED education fleet, not an inventory. Replace them with the district\'s device export. Verified: read on the vendor page. Search only: from a search snippet. See RF-NOTES.'), el('div', { id: 'rffleett' }),
    el('label', { class: 'rfr', for: 'rf-six' }, el('span', {}, '6 GHz-capable clients actually on 6 GHz'), el('input', { id: 'rf-six', type: 'range', min: 0, max: 1, step: 0.05, value: fl.sixShare, oninput: (e) => { fl.sixShare = +e.target.value; out.textContent = `${Math.round(fl.sixShare * 100)}%`; rfUpdate(); } }), out), el('p', { class: 'note', id: 'rffleetn' }));
}
const pc = (x) => (Number.isFinite(x) ? `${Math.round(x * 100)}%` : 'no link');
function rfUpdate() {
  syncCalibration(); fixes?.stale(); persistRfSettings(); scheduleChecks();
  const r = rfNow(), base = rfReport({ ...model, interferers: undefined }, { ...DEFAULT_RF, fleet: RFS.fleet }), S = r.summary, B = base.summary, p = presetOf(), cu = isCustom();
  const ps = $('#rf-preset'), co = ps.options[0]; co.textContent = `Custom (from ${p.name})`; co.hidden = !cu; ps.value = cu ? '__custom' : p.id;
  const rp = $('#rf-repre'); rp.hidden = !cu; rp.textContent = `Reset to ${p.name}`;
  for (const [gid, , keys] of RFG) { const ks = gid === 'int' ? Object.keys(DEFAULT_RF).filter((k) => !RFG.some((g) => g[2].includes(k)) || keys.includes(k)) : keys, n = ks.filter((k) => changed(k, DEFAULT_RF)).length; $(`[data-g=${gid}]`).textContent = n ? `${n} off baseline` : ''; }
  const worst = r.rows.slice().sort((x, y) => (y.down - x.down) || (y.load - x.load)).slice(0, 8), short = (id) => id.replace(/^.*-AP-/, 'AP-');
  const cell = (w) => [String(w.channel), w.down ? 'down' : `${w.sinr.toFixed(0)} dB`, w.down ? '-' : String(w.mcs), w.down ? '-' : pc(w.load)];
  $('#rfstrip').replaceChildren(
    el('div', { class: 'rfs' }, ...[['ok', 'ok', S.ok - B.ok], ['warn', 'watch', S.warn - B.warn], ['fail', 'fail', S.fail - B.fail], ['down', 'down', S.down - B.down]].map(([s, n, dv]) => el('div', { 'data-s': s }, el('b', {}, String(S[s])), el('span', {}, n, el('i', {}, dv ? ` ${dv > 0 ? '+' : ''}${dv}` : ' ±0'))))),
    el('p', { class: 'rfsub' }, `${presetLabel()} · modelled · change vs baseline`),
    el('div', { class: 'rftop', role: 'list', 'aria-label': 'Worst three cells' }, worst.slice(0, 3).map((w) => el('button', { type: 'button', role: 'listitem', class: 'rfrow', onclick: () => pickCell(w.id), title: `Open ${w.id} in the Device tab` }, el('b', {}, short(w.id)), ...cell(w).map((c, i) => el('span', {}, ['ch ', '', 'MCS ', 'load '][i] + c)), el('span', { class: 'v', 'data-s': w.verdict }, w.verdict === 'warn' ? 'watch' : w.verdict)))));
  const d = (x, y, f = 0) => (x == null || y == null ? '' : ` (${x - y >= 0 ? '+' : ''}${(x - y).toFixed(f)})`), bal = r.balanceDb;
  $('#rffacts').textContent = `${r.channels} channels in use · median SINR ${S.medianSinr == null ? 'n/a' : S.medianSinr.toFixed(1) + ' dB'}${d(S.medianSinr, B.medianSinr, 1)} · median MCS ${S.medianMcs ?? 'n/a'} · median available medium share ${S.medianShare == null ? 'n/a' : Math.round(S.medianShare * 100) + '%'} · median ${S.medianContenders ?? 0} co-channel neighbours audible`;
  $('#rflink').textContent = `Link balance: client ${RFS.clientTx} dBm against AP ${AP_TX + RFS.power} dBm, so the uplink is ${Math.abs(bal).toFixed(0)} dB ${bal >= 0 ? 'stronger than' : 'weaker than'} the downlink. ${bal < 0 ? 'Clients will hear the AP but not be heard: the uplink limits the cell.' : 'The uplink is not the limit at this power.'} Client transmit power is a 2015-16 figure (10 to 17 dBm); remeasure on the real fleet.`;
  $('#rfworst').replaceChildren(el('table', { class: 'tbl mx' }, el('thead', {}, el('tr', {}, ...['AP', 'Ch', 'SINR', 'MCS', 'Load', ''].map((h) => el('th', {}, h)))),
    el('tbody', {}, worst.map((w) => el('tr', { class: 'rfrow', onclick: () => pickCell(w.id) }, el('td', {}, el('button', { type: 'button', class: 'lnk', title: `Open ${w.id} in the Device tab` }, short(w.id))), ...cell(w).map((c) => el('td', {}, c)), el('td', { class: 'v', 'data-s': w.verdict }, w.verdict === 'warn' ? 'watch' : w.verdict))))));
  const fl = RFS.fleet, FS = S.fleet;
  if (fl && $('#rffleett')) {
    const fsum = Object.values(fl.shares).reduce((x, y) => x + y, 0) || 1, air = Object.fromEntries((FS?.classes || []).map((c) => [c.id, c.medianAir5]));
    $('#rffleett').replaceChildren(el('table', { class: 'tbl mx fleett' }, el('thead', {}, el('tr', {}, ...['Radio', 'Spec', 'Share %', '5 GHz air'].map((h) => el('th', {}, h)))),
      el('tbody', {}, FLEET_CLASSES.map((k) => el('tr', {}, el('td', {}, k.name, ' ', el('span', { class: `srcb${k.src === 'V' ? ' ok' : ''}`, title: k.url || '' }, k.src === 'V' ? 'Verified' : 'Search only')), el('td', { title: k.roam11kvr === true ? '802.11k/v/r documented' : '802.11k/v/r not documented' }, `${k.streams}x${k.streams}, ${k.maxWidth}${k.sixGhz ? ', 6 GHz' : ''}${k.roam11kvr === true ? ', 11k/v/r' : ''}`),
        el('td', {}, el('input', { type: 'number', min: 0, max: 100, step: 5, value: Math.round(((fl.shares[k.id] || 0) / fsum) * 100), 'aria-label': `${k.name} share percent`, onchange: (e) => { fl.shares[k.id] = Math.min(100, Math.max(0, +e.target.value)) / 100; rfUpdate(); } })),
        el('td', {}, air[k.id] == null ? '-' : pc(air[k.id])))))));
    $('#rffleetn').textContent = FS ? `Of ${Math.round(FS.clients)} students' devices: ${Math.round(FS.onSix * 100)}% end up on 6 GHz, ${Math.round(FS.unassisted * 100)}% have no documented 802.11k/v/r (they roam late and need cell sizes that tolerate it). 6 GHz-capable share of the fleet: ${Math.round(FLEET_CLASSES.filter((k) => k.sixGhz).reduce((x, k) => x + (fl.shares[k.id] || 0) / fsum, 0) * 100)}%.` : '';
  }
  for (const w of r.rows) { const m = meshes.get(w.id); if (m) setAccent(m, VCOL[w.verdict], w.verdict === 'down' ? 0.25 : 1.2); }
  for (const t of tags.values()) { t.parent?.remove(t); } tags.clear();
  rfBadges(r); chipRender(); intRender(); hmSchedule();
}
// Verdict glyphs in the scene, so the RF colours are never the only signal. Shown only while the RF tab is open.
const rfB = new Map(), GLYPH = { fail: ['×', 'fail'], warn: ['', 'watch'], down: ['–', 'down'] }; // watch is a small dashed ring with no glyph: over half the cells can be on watch, and only a fail should shout
function clearRfBadges() { for (const b of rfB.values()) b.parent?.remove(b); rfB.clear(); }
function rfBadges(r) {
  clearRfBadges();
  for (const w of r.rows) { const g = GLYPH[w.verdict], m = meshes.get(w.id); if (!g || !m) continue; const b = new CSS2DObject(el('div', { class: 'rfb', 'data-s': w.verdict, title: `${w.id}: RF ${g[1]}`, 'aria-label': `${w.id} RF ${g[1]}` }, g[0])); b.position.set(0, 1.3, 0); m.add(b); rfB.set(w.id, b); }
}
function chipRender() {
  const n = (s) => results.filter((r) => r.status === s).length, chk = results.filter((r) => r.status !== 'info').length, S = rfNow().summary, pl = presetLabel(), rfTxt = `${S.fail} fail, ${S.warn} watch${S.down ? `, ${S.down} down` : ''}`;
  const chip = $('#chip'); chip.replaceChildren(el('div', { 'data-bad': n('fail') ? '2' : n('warn') ? '1' : '0' }, checksPending ? 'Rules updating…' : `Rules ${n('pass')}/${chk} pass${n('fail') ? ` · ${n('fail')} fail` : ''}${n('warn') ? ` · ${n('warn')} warn` : ''}`), el('div', { 'data-bad': S.fail ? '2' : S.warn + S.down ? '1' : '0' }, `RF: ${rfTxt} (modelled, ${pl})`));
  $('#rfline').textContent = `RF what-if, ${pl}: ${rfTxt} of ${S.total} APs. Modelled, not a rule result; open RF what-if for the scenario.`;
}

// ---------- heatmaps: plan view (mode 4) and the drape on each 3D floor slab. Both follow the RF tab settings (RFS) through rfNow(). ----------
const HM = { room: '', add: '', layer: 'primary', band: '5', fi: 0, drape: false, air: false, lobe: true, harm: false, clientH: CLIENT_HEIGHT_M, heardDbm: -75, coDbm: -82, req: { ...DEFAULT_REQ }, ssid: '', iotTx: DEFAULT_IOT.txDbm, iotReq: DEFAULT_IOT.reqDbm };
let FLOORS = floorsOf(model), hmC = { k: '', m: new Map() }, hmT = 0, planView = null; const drapes = [];
const mkCanvas = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });
const hmOpts = () => ({ clientH: HM.clientH, heardDbm: HM.heardDbm, coDbm: HM.coDbm, req: HM.req });
const activeRules = () => runRules(model, { rf: RFS, primary: HM.req.primary, clientH: HM.clientH, scenario: presetLabel() });
let checkTimer, checksPending = false;
function scheduleChecks() {
  clearTimeout(checkTimer); checksPending = true; $('#summary').textContent = 'Updating design checks…'; chipRender();
  checkTimer = setTimeout(() => { refreshChecks(); overviewRender(); refreshOutdoorAnalysis(); }, 120);
}
// The plan view and drape also follow the SSID selector (and its IoT class, assumed on the band shown); the report keeps hmOpts() and so stays all-SSID.
const hmView = (band) => ({ ...hmOpts(), tagTxDbm: HM.iotTx, ...(HM.ssid ? { ssid: HM.ssid, iot: { band, txDbm: HM.iotTx, reqDbm: HM.iotReq } } : {}) });
const hmKey = (ov) => `${mver}|${JSON.stringify(RFS)}|${JSON.stringify(hmOpts())}|${HM.ssid}|${HM.iotTx}|${HM.iotReq}|${ov?.key ?? 'design'}`;
const hmHas = (f, band) => hmC.k === hmKey(chOverride()) && hmC.m.has(`${f.key}|${band}`);
function hmGet(f, band) { // cached per settings key; the per-cell geometry is cached inside heatmap.js
  const ov = chOverride(), k = hmKey(ov); if (hmC.k !== k) hmC = { k, m: new Map() };
  const kk = `${f.key}|${band}`; if (!hmC.m.has(kk)) hmC.m.set(kk, heatmap(model, RFS, f, { ...hmView(band), report: rfNow(), bands: [band], ...(ov ? { channels: ov.ch } : {}) })); return hmC.m.get(kk);
}
function hmSchedule() { clearTimeout(hmT); hmT = setTimeout(() => { if (state.mode === 'plan') planRender(); if (HM.drape) drapeRender(); if (HM.air) airRender(); harmRender(); }, 120); } // debounced: sliders fire per pixel
const KNOB = { heardDbm: ['Heard at or above', -90, -60, 1, 'dBm'], coDbm: ['Co-channel counted at or above', -95, -70, 1, 'dBm'], primary: ['Requirement: primary', -80, -55, 1, 'dBm'], secondary: ['Requirement: secondary', -85, -60, 1, 'dBm'], snr: ['Requirement: SNR', 10, 40, 1, 'dB'], maxCochannel: ['Requirement: co-channel at most', 0, 5, 1, 'APs'], iotTx: ['IoT client or tag transmit power (assumption)', 0, 20, 1, 'dBm'], iotReq: ['IoT link requirement (assumption)', -85, -55, 1, 'dBm'], clientH: ['Receiver height above the floor', 0.3, 3.5, 0.1, 'm'] };
const KNOBS_FOR = { primary: ['primary'], secondary: ['secondary'], heard: ['heardDbm'], snr: ['snr'], cochannel: ['coDbm', 'maxCochannel'], req: ['primary', 'secondary', 'snr', 'maxCochannel', 'coDbm'], iotLink: ['iotTx', 'iotReq'], locate: ['iotTx'] };
// Ready-made targets (targets.js). Choosing one sets the requirement sliders and the layer; the choice shown always follows the values.
function targetRender() {
  const t = targetOf(HM.req, HM.layer), s = $('#hm-target'); s.replaceChildren(...TARGETS.map((x) => el('option', { value: x.id }, x.name)), ...(t ? [] : [el('option', { value: 'custom' }, 'Custom')])); s.value = t?.id ?? 'custom';
  $('#hm-targetnote').textContent = t?.note ?? 'Your own requirements, set with the sliders.';
}
function targetPick(id) {
  const t = targetById(id); if (!t) return; if (t.req) HM.req = { ...t.req }; HM.layer = t.layer; $('#hm-layer').value = HM.layer;
  fixes?.stale(); persistRfSettings(); planKnobs(); hmSchedule(); scheduleChecks();
}
function planKnobs() {
  const get = (k) => (k in HM.req ? HM.req[k] : HM[k]); targetRender();
  $('#hm-knobs').replaceChildren(...[...(KNOBS_FOR[HM.layer] || []), 'clientH'].map((k) => { const [label, a, b, st, u] = KNOB[k], id = `hm-${k}`, out = el('output', { for: id }, `${get(k)} ${u}`);
    return el('label', { class: 'hmk', for: id }, el('span', {}, label), el('input', { id, type: 'range', min: a, max: b, step: st, value: get(k), oninput: (e) => { if (k in HM.req) HM.req[k] = +e.target.value; else HM[k] = +e.target.value; out.textContent = `${get(k)} ${u}`; targetRender(); persistRfSettings(); fixes?.stale(); hmSchedule(); if (k === 'primary' || k === 'clientH') scheduleChecks(); } }), out); }));
}
// Layer and band lists follow the SSID selector: an SSID is offered on some bands only, and the IoT link layer exists only with an SSID chosen.
function planLists() {
  const ls = $('#hm-layer'), bs = $('#hm-band'), ch = ssidChoices(model), sel = ch?.find((x) => x.name === HM.ssid), bands = sel ? sel.bands : BANDS, layers = HM.ssid ? [...LAYERS, IOT_LAYER] : LAYERS;
  if (!bands.includes(HM.band)) HM.band = bands[0]; if (!layers.some((l) => l.id === HM.layer)) HM.layer = 'primary';
  ls.replaceChildren(...layers.map((l) => el('option', { value: l.id }, l.name))); bs.replaceChildren(...bands.map((b) => el('option', { value: b }, `${b} GHz`))); ls.value = HM.layer; bs.value = HM.band;
  const sl = $('#hm-ssid'), box = $('#hm-ssid-l'); box.hidden = !ch; if (ch) { sl.replaceChildren(el('option', { value: '' }, 'All SSIDs'), ...ch.map((x) => el('option', { value: x.name }, `${x.name} (${x.bands.join(', ')} GHz)`))); sl.value = HM.ssid; }
}
function planBuild() {
  const fs = $('#hm-floor'), ls = $('#hm-layer'), bs = $('#hm-band');
  fs.replaceChildren(...FLOORS.map((f, i) => el('option', { value: i }, f.label))); planLists();
  // Open where there is most to see; the results stay cached for the other floors. Predicting every floor costs APs x floors (a 20-floor tower with
  // 320 APs took about a minute before the page appeared), so larger sites open on the first floor and predict each floor when it is shown.
  if (FLOORS.length > 1 && FLOORS.length * model.devices.filter((d) => d.type === 'ap').length <= 600) HM.fi = weakestFloor(FLOORS.map((f) => hmGet(f, HM.band)), HM.band);
  fs.value = HM.fi;
  fs.onchange = (e) => { HM.fi = +e.target.value; planRender(); }; ls.onchange = (e) => { HM.layer = e.target.value; persistRfSettings(); planKnobs(); planRender(); if (HM.drape) drapeRender(); if (HM.air) airRender(); harmRender(); }; bs.onchange = (e) => { HM.band = e.target.value; persistRfSettings(); planRender(); lobeRender(); if (HM.drape) drapeRender(); if (HM.air) airRender(); harmRender(); };
  $('#hm-target').onchange = (e) => targetPick(e.target.value);
  $('#hm-ssid').onchange = (e) => { HM.ssid = e.target.value; planLists(); persistRfSettings(); planKnobs(); planRender(); if (HM.drape) drapeRender(); if (HM.air) airRender(); harmRender(); };
  $('#hm-add').onchange = (e) => { HM.add = e.target.value; $('#readout').textContent = HM.add ? `Click inside a room on the plan to place the ${addLabel(HM.add)}; Esc cancels.` : ''; };
  $('#hm-room').onchange = (e) => { HM.room = e.target.value; planRender(); };
  $('#hm-chsrc').value = CH.src; $('#hm-chsrc').onchange = (e) => chSrc(e.target.value);
  const cv = $('#plancv'); cv.addEventListener('pointermove', planHover); cv.addEventListener('pointerleave', () => { $('#hmtip').hidden = true; $('#cursor').textContent = 'x – · z –'; $('#readout').textContent = 'Move over the plan for values'; }); cv.addEventListener('click', planClick); cv.style.touchAction = 'none'; cv.addEventListener('pointerdown', mvDown); cv.addEventListener('pointermove', mvMove); cv.addEventListener('pointerup', mvUp); cv.addEventListener('pointercancel', mvCancel);
  new ResizeObserver(() => state.mode === 'plan' && planRender()).observe($('#planwrap')); planKnobs();
}
function planRender() {
  const f = FLOORS[HM.fi]; if (!f) return; const res = MV?.res ?? fixes?.result(f, HM.band) ?? hmGet(f, HM.band), wrap = $('#planwrap'), cv = $('#plancv'), dpr = Math.min(devicePixelRatio || 1, 2), pad = 18;
  $('#hmban').textContent = calBanner(f);
  const ppm = Math.max(3, Math.min(40, (wrap.clientWidth - 2 * pad - 8) / (res.nx * res.cell), (wrap.clientHeight - 2 * pad - 8) / (res.nz * res.cell)));
  const W = res.nx * res.cell * ppm + 2 * pad, H = res.nz * res.cell * ppm + 2 * pad; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.width = `${W}px`; cv.style.height = `${H}px`;
  const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); planView = { res, ...paintFloor(ctx, res, HM.band, HM.layer, { ppm, pad, canvas: mkCanvas, look: theme(), dpr: MV?.res ? 1 : dpr }) }; roomDiagnosis(res); planView.ghosts = planOverlay(ctx, res, ppm, pad); fixes?.overlay(ctx, res, ppm, pad); planView.aps = [...res.aps.filter((a) => a.here), ...(res.wired || []).filter((w) => w.here)].map((a) => ({ id: a.id, x: pad + (a.x - res.x0) * ppm, y: pad + (a.z - res.z0) * ppm })); // APs and wired devices: both draggable
  const ov = chOverride(), lg = legend(res, HM.band, HM.layer, theme()); if (ov?.ch[HM.band] && lg.kind === 'swatch' && layerOf(HM.layer).kind === 'cat') lg.note = lg.note.replace(/Plan: .*$/, 'Plan: the per-AP planner (Access points step).');
  const B = res.bands[HM.band], P = B.stats.pct, R = HM.req, A = ASSUMPTIONS(RFS, res.opts, model); $('#hmlegend').innerHTML = legendHtml(lg); $('#hmtip').hidden = true;
  mapContext(res, ppm); if (!MV?.res) floorAps(res); floorResults(); floorList();
  const lead = { secondary: ['secondary', `has a second AP at ${R.secondary} dBm`], snr: ['snr', `has SNR of ${R.snr} dB`], cochannel: ['cochannel', `hears ${R.maxCochannel} or fewer APs on its own channel`], locate: ['locate', 'can place a tag'], req: ['all', 'meets all four requirements'] }[HM.layer] ?? ['primary', `is predicted to meet ${R.primary} dBm`], big = P[lead[0]];
  $('#hmstats').replaceChildren(el('p', { class: 'hmbig', 'data-short': big < 95 ? '1' : null }, fmtPct(big)), el('p', { class: 'hmsay' }, `of ${f.label} ${lead[1]} on ${HM.band} GHz (${B.stats.areaM2} m²${res.rooms.some(idleArea) ? ', without the areas where no devices are expected' : ''}).`), el('div', { class: 'hms' }, [[`Primary ≥ ${R.primary} dBm`, P.primary], [`Secondary ≥ ${R.secondary} dBm`, P.secondary], [`SNR ≥ ${R.snr} dB`, P.snr], [`Co-channel ≤ ${R.maxCochannel} at ${HM.coDbm} dBm`, P.cochannel], ['All four', P.all], ...(HM.layer === 'locate' ? [['Tag heard from 3 directions', P.locate]] : [])].map(([k, v]) => el('div', {}, el('b', {}, fmtPct(v)), el('span', {}, k)))));
  const sig = HM.layer === 'secondary' ? 'secondary' : 'primary', lows = weakestByRoom(res, HM.band, sig), key = (i) => `${res.floor.key}|${i}`; // the same rooms as the picker below; a click explains one
  $('#hmweak').replaceChildren(el('h3', { class: 'hmh' }, `Weakest ${sig} signal by area, dBm${lows.length > 6 ? ' (lowest six)' : ''}`), el('ul', { class: 'hmweak' }, lows.slice(0, 6).map((r) => el('li', {}, el('button', { type: 'button', 'data-short': r.dbm < R[sig] ? '1' : null, 'aria-pressed': String(HM.room === key(r.index)), onclick: () => { HM.room = HM.room === key(r.index) ? '' : key(r.index); planRender(); } }, el('span', {}, r.name), el('b', {}, String(Math.floor(r.dbm))))))));
  if (B.stats.iot) { const I = B.stats.iot; $('#hmstats').append(el('div', { class: 'hms' }, [[`IoT downlink ≥ ${I.reqDbm} dBm`, I.down], [`IoT uplink ≥ ${I.reqDbm} dBm (client ${I.txDbm} dBm)`, I.up], ['Both directions', I.link]].map(([k, v]) => el('div', {}, el('b', {}, fmtPct(v)), el('span', {}, k)))), el('p', { class: 'note' }, `${B.ssid} serves only from the APs that carry it; other APs still count as interference. The IoT client class (${I.txDbm} dBm, ${I.reqDbm} dBm requirement, ${HM.band} GHz) is an assumption, not a measurement, and uplink is the client heard at the best AP by reciprocal path loss.`)); }
  const chTxt = `Channels: ${ov ? `planner (per AP) from the Access points step, applied to this view only. ${ov.notes.join(' ')}` : 'design (per reuse group), from the RF engine.'}${AP.prop ? ' Dashed rings: proposed APs (auto-place preview); crosses: APs the proposal removes.' : ''}`;
  const was = $('#hmassume details')?.open; // collapsed to one line so the map keeps the height; the 'Modelled, uncalibrated' banner stays visible
  $('#hmassume').replaceChildren(el('details', was ? { open: '' } : {}, el('summary', {}, `Scenario: ${presetLabel()} · path model and assumptions`), el('p', {}, chTxt), ...A.map((t) => el('p', {}, t))));
}
// Around the map: a bar of a round number of metres, the floor's size, every floor's result, and the floor's APs as a list for the keyboard.
function mapContext(res, ppm) {
  const m = [50, 20, 10, 5, 2, 1].find((x) => x * ppm <= 150) ?? 1, box = $('#hmscale'), size = (n) => Math.round(n * 10) / 10;
  box.querySelector('i').style.width = `${m * ppm}px`; box.querySelector('span').textContent = `${m} m`; box.querySelector('small').textContent = `${size(res.nx * res.cell)} × ${size(res.nz * res.cell)} m, receiver at ${res.opts.clientH} m`;
}
function gotoFloor(i) { HM.fi = i; $('#hm-floor').value = i; HM.room = ''; if (state.mode === 'plan') planRender(); else setMode('plan'); }
let flStop = () => {};
function floorResults() { // every floor at the band shown; runs after the map is up, and only while its step is open. The results are cached per setting. One floor per turn, because a
  // 20-floor tower takes most of a minute: the page answers between floors, and a newer map or a closed step stops the rest.
  flStop(); const box = $('#hmfloors'); box.hidden = FLOORS.length < 2; if (box.hidden || $('#pane-cov').hidden || MV) return;
  const R = HM.req.primary, band = HM.band, note = el('p', { class: 'note' }), rows = FLOORS.map((f, i) => el('button', { type: 'button', class: 'flr', 'aria-pressed': String(i === HM.fi), onclick: () => gotoFloor(i) }, el('b', {}, f.label), el('i', {}, '…')));
  const put = (i) => { const p = hmGet(FLOORS[i], band).bands[band].stats.pct.primary; rows[i].lastChild.textContent = fmtPct(p); if (p < 95) rows[i].dataset.short = '1'; };
  const todo = FLOORS.flatMap((f, i) => (hmHas(f, band) ? (put(i), []) : [i])), say = (n) => { note.hidden = n >= todo.length; note.textContent = `Predicting the other floors: ${n} of ${todo.length} done.`; };
  box.replaceChildren(el('h3', { class: 'hmh' }, `Every floor, share that meets ${R} dBm on ${band} GHz`), note, ...rows); say(0);
  const later = (f) => setTimeout(() => (MV ? later(f) : $('#pane-cov').hidden ? flStop() : f()), 60); // waits out a drag
  flStop = inTurns(todo, (i, n) => { put(i); say(n + 1); }, undefined, later);
}
function floorList() {
  if ($('#pane-flr').hidden) return; const cov = new Map(siteCover().map((c) => [c.key, c])), n = (f, t) => model.devices.filter((d) => d.type === t && d.campus === f.campus && d.building === f.building && d.floor === f.floor).length;
  $('#flrlist').replaceChildren(...FLOORS.map((f, i) => { const c = cov.get(f.key), rs = model.rooms.filter((r) => r.campus === f.campus && r.building === f.building && r.floor === f.floor), x = rs.map((r) => r.box), w = Math.max(...x.map((b) => b[0] + b[3])) - Math.min(...x.map((b) => b[0])), h = Math.max(...x.map((b) => b[2] + b[5])) - Math.min(...x.map((b) => b[2]));
    return el('button', { type: 'button', class: 'flr', 'aria-pressed': String(i === HM.fi), onclick: () => gotoFloor(i) }, el('b', {}, f.label), el('span', {}, `${rs.length} ${rs.length === 1 ? 'room' : 'rooms'}, ${w.toFixed(0)} × ${h.toFixed(0)} m${c ? `, ${c.cells.toLocaleString('en-US')} m² of floor` : ''}`), el('i', {}, `${n(f, 'ap')} AP${n(f, 'ap') === 1 ? '' : 's'}`)); }));
}
function floorAps(res) {
  const here = res.aps.filter((a) => a.here).map((a) => D[a.id]).filter(Boolean); $('#apfsum').textContent = String(here.length);
  $('#apfloor').replaceChildren(...here.map((d) => el('button', { type: 'button', 'aria-pressed': String(state.sel === d.id), onclick: () => { select(d.id); planRender(); $('#plancv').focus({ preventScroll: true }); } }, el('span', {}, `${sid(d.id)}${d.room ? `, ${d.room}` : ''}`), el('b', {}, `group ${d.group ?? '?'}`))));
}
const siteCover = () => (model.rooms.length ? primaryCoverage(model, { target: HM.req.primary, clientH: HM.clientH, rf: RFS }) : []);
function stepsRender() { // the status under each step follows the formal 5 GHz check across every floor using the active scenario
  const c = siteCover(), cells = c.reduce((n, f) => n + f.cells, 0), pct = cells ? c.reduce((n, f) => n + f.pct * f.cells, 0) / cells : 0;
  for (const st of designSteps({ model, results, coverage: cells ? { pct, req: HM.req.primary } : null })) { const n = $(`#st-${st.id}`); n.textContent = st.status; n.dataset.state = st.state; }
  $('#st-coverage').title = 'Whole site on 5 GHz with the active scenario and receiver height. Modelled.'; floorList();
}
function saveRender() { const s = saveStatus(), b = $('#hsave'); b.dataset.ok = s.ok ? '1' : '0'; b.textContent = s.ok ? 'Saved in this browser' : 'Not saved'; b.title = s.ok ? (s.at ? `Last change ${new Date(s.at).toLocaleString()}` : '') : s.msg; const u = AP.undo.at(-1); $('#hundo').disabled = !u; $('#hundo').title = u ? `Undo: ${u.what}` : 'Nothing to undo'; }
// The report, readable beside the bill of materials: the same HTML the download gives, built only while the Deliver step is open.
let rvT = 0;
function reportSoon() {
  if ($('#reportview').hidden) return; clearTimeout(rvT); $('#rvstate').textContent = 'Preparing the report…';
  rvT = setTimeout(() => { const fr = $('#rvframe'), y = fr.contentWindow?.scrollY || 0; fr.onload = () => fr.contentWindow.scrollTo(0, y); fr.srcdoc = reportHtml(); $('#rvstate').textContent = `Report on the current design. ${calBanner()}.`; }, 60);
}
function reportShow(on) { const v = $('#reportview'), was = v.hidden; v.hidden = !on; document.querySelectorAll('#modes button').forEach((b) => b.setAttribute('aria-pressed', String(!on && b.dataset.m === state.mode))); if (on && was) reportSoon(); if (!on) clearTimeout(rvT); }
// The room picked below the plan (or clicked on it): what it misses and where the signal goes. HM.diag is drawn by planOverlay.
// During an AP drag the grid is a coarse preview of a model that is not committed, so the text waits for the release.
function roomDiagnosis(res) {
  const sel = $('#hm-room'), out = $('#hmroomout'); if (MV?.res) { HM.diag = null; out.replaceChildren(el('p', { class: 'note' }, 'Updates when the AP is released.')); return; }
  if (fixes?.showing()) { HM.diag = null; out.replaceChildren(el('p', { class: 'note' }, 'Showing the proposed fix. Apply or dismiss it above the plan.')); return; }
  const rs = assessRooms(res, HM.band), key = (i) => `${res.floor.key}|${i}`, at = rs.find((r) => key(r.index) === HM.room); // by floor and index: room names can repeat
  sel.replaceChildren(el('option', { value: '' }, 'Pick a room, or click one on the plan'), ...rs.map((r) => el('option', { value: key(r.index) }, `${r.name} · ${fmtPct(r.pct)} meets all four`))); sel.value = at ? HM.room : '';
  HM.diag = at ? diagnoseRoom(res, HM.band, at.index, model) : null;
  out.replaceChildren(...(HM.diag ? [el('ul', {}, ...diagnosisText(HM.diag, res.opts.req, (id) => id.replace(/^.*-AP-/, 'AP-')).map((t) => el('li', {}, t))), ...(HM.diag.pct < 95 ? [el('button', { type: 'button', class: 'act primary', id: 'hm-fix', style: 'width:auto', onclick: () => fixes.room({ ...FLOORS[HM.fi], name: HM.diag.name }) }, 'Fix this room')] : [])] : []));
}
// Over the painted floor: the selection, and the auto-place preview (dashed rings, crosses for removals)
function planOverlay(ctx, res, ppm, pad) {
  const X = (x) => pad + (x - res.x0) * ppm, Z = (z) => pad + (z - res.z0) * ppm, f = res.floor, B = res.bands[HM.band], rr = Math.min(8, Math.max(4.5, ppm * 0.35)), on = (d) => d.campus === f.campus && d.building === f.building && d.floor === f.floor, out = [];
  const K = LOOKS[theme()]; ctx.save(); ctx.font = '600 11px ui-monospace,Menlo,monospace'; ctx.textBaseline = 'top';
  const tag = (t, x, y, dash, c = K.select) => { const w = ctx.measureText(t).width; ctx.setLineDash(dash); ctx.fillStyle = K.bg; ctx.fillRect(x - w / 2 - 3, y, w + 6, 15); ctx.lineWidth = 1.2; ctx.strokeStyle = c; ctx.strokeRect(x - w / 2 - 3, y, w + 6, 15); ctx.setLineDash([]); ctx.fillStyle = K.ink; ctx.textAlign = 'center'; ctx.fillText(t, x, y + 2); ctx.textAlign = 'left'; };
  if (HM.diag) { // the diagnosed room, its weakest point and the paths explained in the text
    const d = HM.diag, r = res.rooms[d.index], [bx, , bz, w, , h] = r.box, poly = r.polygon ?? [[bx, bz], [bx + w, bz], [bx + w, bz + h], [bx, bz + h]];
    ctx.setLineDash([]); ctx.lineWidth = 3; ctx.strokeStyle = K.ink; ctx.beginPath(); poly.forEach(([x, z], i) => (i ? ctx.lineTo(X(x), Z(z)) : ctx.moveTo(X(x), Z(z)))); ctx.closePath(); ctx.stroke();
    if (d.at) {
      for (const l of d.links) { const a = res.aps.find((q) => q.id === l.id); for (const [c, lw] of [[K.bg, 4], [K.ink, 1.6]]) { ctx.setLineDash(l.kind === 'backup' ? [5, 4] : []); ctx.lineWidth = lw; ctx.strokeStyle = c; ctx.beginPath(); ctx.moveTo(X(d.at.x), Z(d.at.z)); ctx.lineTo(X(a.x), Z(a.z)); ctx.stroke(); } }
      ctx.setLineDash([]); ctx.beginPath(); ctx.arc(X(d.at.x), Z(d.at.z), 5, 0, 7); ctx.fillStyle = K.bg; ctx.fill(); ctx.lineWidth = 2.5; ctx.strokeStyle = K.ink; ctx.stroke();
    }
  }
  const hl = new Set([state.sel, ...(HM.hl || [])]); ctx.setLineDash([]); for (const a of res.aps.filter((x) => x.here && hl.has(x.id))) { ctx.beginPath(); ctx.arc(X(a.x), Z(a.z), rr + 6, 0, 7); ctx.lineWidth = 2.5; ctx.strokeStyle = K.select; ctx.stroke(); }
  if (AP.prop) {
    for (const id of AP.diff.removed) { const d = D[id]; if (!d || !on(d)) continue; const x = X(d.pos[0]), y = Z(d.pos[2]), s = rr + 3; ctx.setLineDash([]); ctx.lineWidth = 2.5; ctx.strokeStyle = K.dim; ctx.beginPath(); ctx.moveTo(x - s, y - s); ctx.lineTo(x + s, y + s); ctx.moveTo(x + s, y - s); ctx.lineTo(x - s, y + s); ctx.stroke(); tag(`${sid(id)} removed`, x, y + s + 3, [2, 2], K.dim); out.push({ d, st: 'removed', x, y }); }
    for (const a of AP.prop.aps) { if (!on(a)) continue; const st = AP.diff.status.get(a.id), x = X(a.pos[0]), y = Z(a.pos[2]); ctx.setLineDash([4, 3]); ctx.lineWidth = AP.sel === a.id ? 3.5 : 2; ctx.strokeStyle = st === 'kept' ? K.dim : K.select; ctx.beginPath(); ctx.arc(x, y, rr + 7, 0, 7); ctx.stroke();
      if (st !== 'kept' || AP.sel === a.id) tag(AP.sel === a.id ? `${STW[st]}: ${sid(a.id)}` : STW[st], x, y + rr + 9, []); out.push({ d: a, st, x, y }); } // proposed ids are renumbered, so the tag names the change, not the id (hover or select shows it)
  }
  ctx.restore(); return out;
}
const ghostAt = (e) => { const v = planView, r = e.currentTarget.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top; return (v?.ghosts || []).filter((g) => Math.hypot(g.x - px, g.y - py) < 13).sort((a, b) => Math.hypot(a.x - px, a.y - py) - Math.hypot(b.x - px, b.y - py))[0]; };
const BY_HAND = 'placed by hand';
const addLabel = (type) => (type === 'ap' ? 'access point' : WIRED_LABEL[type].toLowerCase());
function planClick(e) {
  if (mvDrag) { mvDrag = false; return; }
  if (HM.add) { // placing a device: one click, one undoable commit
    const r = e.currentTarget.getBoundingClientRect(), [x, z] = planView.toPlan(e.clientX - r.left, e.clientY - r.top), f = FLOORS[HM.fi], type = HM.add;
    if (type === 'ap') {
      try { const { model: nm, device: d } = addAp(model, { campus: f.campus, building: f.building, floor: f.floor, x, z, why: BY_HAND }); commit(nm, `added ${sid(d.id)}`);
        $('#readout').textContent = `Added ${sid(d.id)} in ${d.room}, ${d.closet} port ${d.port}. Click for another, Esc to stop; Undo reverts it.`; }
      catch (err) { $('#readout').textContent = `Not placed: ${err.message}.`; }
      return;
    }
    try { const { model: nm, device: d } = addWired(model, { type, campus: f.campus, building: f.building, floor: f.floor, x, z }); commit(nm, `added ${sid(d.id)}`); // the tool stays armed: click again to add another, Esc or 'none' to stop
      const sw = nm.devices.find((x) => x.id === d.closet), away = sw && sw.floor !== d.floor ? ` The closet is on floor ${sw.floor}: no switch on this floor has spare ports to keep.` : '';
      $('#readout').textContent = `Added ${WIRED_LABEL[type].toLowerCase()} ${sid(d.id)} in ${d.room} on ${d.closet} port ${d.port}; budgeted ${d.watts} W PoE (an assumption until a profile is loaded).${away} Click for another, Esc to stop; Undo reverts; Delete removes a selected one.`; }
    catch (err) { $('#readout').textContent = `Not placed: ${err.message}.`; }
    return;
  }
  const g = ghostAt(e); if (g && g.st !== 'removed') { apPick(g.d.id); activateTab('des'); return; }
  const a = apAt(e); if (a) { if (!D[a.id]) return; select(a.id); $('#readout').textContent = `Selected ${sid(a.id)}: drag to move, Delete to remove.`; planRender(); return; }
  if (g) return;
  const r = e.currentTarget.getBoundingClientRect(), c = cellAt(planView.res, ...planView.toPlan(e.clientX - r.left, e.clientY - r.top)), key = c >= 0 ? `${planView.res.floor.key}|${planView.res.room[c]}` : '';
  HM.room = key === HM.room ? '' : key; planRender(); if (HM.room && ($('#drawer').hidden || !$('#pane-flr').hidden)) activateTab('cov'); // the same room again, or outside every room, clears it
}
// ---------- drag an AP on the plan: the heatmap follows while dragging (coarse grid, labelled), release commits one undoable move ----------
// The committed model is never touched until release; Esc or pointercancel just drops the preview.
let MV = null, mvDrag = false; const DRAG_CELL = 3; // mvDrag: the click that ends a drag is not a click on the plan
const apAt = (e) => { const v = planView, r = e.currentTarget.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top; return (v?.aps || []).filter((a) => Math.hypot(a.x - px, a.y - py) < 13).sort((a, b) => Math.hypot(a.x - px, a.y - py) - Math.hypot(b.x - px, b.y - py))[0]; };
function mvFrame() {
  if (!MV) return; MV.raf = 0; const f = FLOORS[HM.fi], { model: dm, place } = movedModel(model, MV.id, MV.x, MV.z);
  MV.res = heatmap(dm, RFS, f, { ...hmView(HM.band), bands: [HM.band], cell: DRAG_CELL }); MV.place = place; planRender();
  const before = pctAll(hmGet(f, HM.band), HM.band), after = pctAll(MV.res, HM.band);
  $('#readout').textContent = `Preview, ${DRAG_CELL} m grid · ${sid(MV.id)} in ${place.room}${place.changedRoom ? ' (new room)' : ''}${place.clamped ? ', held inside outline' : ''} · requirement met ${fmtPct(before)} → ${fmtPct(after)} · release applies, Esc cancels`;
}
function mvDown(e) {
  mvDrag = false;
  if (e.button !== 0 || AP.prop || fixes?.showing()) return; const a = apAt(e); if (!a) return; const d = apById(model, a.id);
  MV = { id: a.id, x: d.pos[0], z: d.pos[2], moved: false, raf: 0, res: null, place: null, pointer: e.pointerId, sx: e.clientX, sy: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId); e.currentTarget.style.cursor = 'grabbing'; e.preventDefault();
}
function mvMove(e) {
  if (!MV || e.pointerId !== MV.pointer || (!MV.moved && Math.hypot(e.clientX - MV.sx, e.clientY - MV.sy) < 4)) return; MV.moved = true;
  const r = e.currentTarget.getBoundingClientRect(), [x, z] = planView.toPlan(e.clientX - r.left, e.clientY - r.top); MV.x = x; MV.z = z; if (!MV.raf) MV.raf = requestAnimationFrame(mvFrame);
}
function mvUp(e) {
  if (!MV || e.pointerId !== MV.pointer) return; const m = MV; cancelAnimationFrame(m.raf); MV = null; e.currentTarget.style.cursor = '';
  if (!m.moved) return; mvDrag = true; // a press without a move is a click: planClick selects
  const { model: nm, place } = movedModel(model, m.id, m.x, m.z); commit(nm, `moved ${sid(m.id)}`);
  $('#readout').textContent = `Moved ${sid(m.id)} to ${place.room} (${place.x.toFixed(2)} m, ${place.z.toFixed(2)} m). Undo reverts it.`;
}
function mvCancel() { if (!MV) return; cancelAnimationFrame(MV.raf); mvDrag = MV.moved; MV = null; $('#readout').textContent = 'Move cancelled; the design is unchanged.'; if (state.mode === 'plan') planRender(); }
function apNudge(key, big) { // arrow keys move the selected AP 0.5 m (Shift: 2 m); each press is one undo step
  const d = state.sel && D[state.sel]; if (!d || d.type !== 'ap' || AP.prop) return false; const st = big ? 2 : 0.5, dx = key === 'ArrowLeft' ? -st : key === 'ArrowRight' ? st : 0, dz = key === 'ArrowUp' ? -st : key === 'ArrowDown' ? st : 0;
  const { model: nm, place } = movedModel(model, d.id, d.pos[0] + dx, d.pos[2] + dz); if (nm.devices.find((x) => x.id === d.id).pos.join() === d.pos.join()) { $('#readout').textContent = `${sid(d.id)} is at the edge of the room outline.`; return true; }
  commit(nm, `moved ${sid(d.id)}`); $('#readout').textContent = `Moved ${sid(d.id)} to ${place.room} (${place.x.toFixed(2)} m, ${place.z.toFixed(2)} m). Undo reverts it.`; return true;
}
const canRemove = (d) => !!d && (d.type === 'ap' || isWired(d)) && !AP.prop;
function removeSel() { // one undoable step, from the Delete key or the inspector
  const d = D[state.sel]; if (!canRemove(d)) return false;
  commit(d.type === 'ap' ? removeAp(model, d.id) : removeWired(model, d.id), `removed ${sid(d.id)}`); select(null); $('#readout').textContent = `Removed ${sid(d.id)}. Undo restores it.`; return true;
}
function planHover(e) {
  const v = planView, tip = $('#hmtip'); if (!v || MV?.moved) return; e.currentTarget.style.cursor = !AP.prop && apAt(e) ? 'grab' : ''; const r = e.currentTarget.getBoundingClientRect(), [x, z] = v.toPlan(e.clientX - r.left, e.clientY - r.top), c = cellAt(v.res, x, z), g = ghostAt(e);
  if (g) { const d = g.d, w = $('#planwrap').getBoundingClientRect(); tip.replaceChildren(...[`${d.id} · ${g.st === 'removed' ? 'removed by the proposal' : `proposed, ${STW[g.st]}`}`, `${d.room ?? 'no room'}${d.closet !== undefined && g.st !== 'removed' ? ` · ${d.closet ? `${d.closet} port ${d.port}` : 'no closet: unassigned'} · group ${d.group}` : ''}`, g.st === 'removed' ? 'The proposal puts fewer APs in this room' : `Why: ${d.why}`, g.st !== 'removed' ? 'Click for details in the Design tab' : ''].filter(Boolean).map((t) => el('div', {}, t)));
    tip.hidden = false; tip.style.left = `${Math.max(4, Math.min(e.clientX - w.left + 14, w.width - tip.offsetWidth - 6))}px`; tip.style.top = `${Math.max(4, Math.min(e.clientY - w.top + 14, w.height - tip.offsetHeight - 6))}px`; return; }
  $('#cursor').textContent = `x ${x.toFixed(1)} m · z ${z.toFixed(1)} m`;
  if (c < 0) { tip.hidden = true; $('#readout').textContent = 'outside the modelled rooms'; return; }
  const B = v.res.bands[HM.band], id = (j) => (j >= 0 ? v.res.aps[j].id.replace(/^.*-AP-/, 'AP-') : 'none'), f1 = (n) => (Number.isFinite(n) ? n.toFixed(1) : '–'), w = $('#planwrap').getBoundingClientRect();
  $('#readout').textContent = `${v.res.rooms[v.res.room[c]].name} · best ${id(B.best[c])} ${f1(B.primary[c])} dBm · 2nd ${f1(B.secondary[c])} dBm · SINR ${f1(B.sinr[c])} dB · ${HM.band} GHz`;
  tip.replaceChildren(...[`x ${x.toFixed(1)} m, z ${z.toFixed(1)} m · ${v.res.rooms[v.res.room[c]].name}`, `Best ${id(B.best[c])} ${f1(B.primary[c])} dBm · 2nd ${id(B.second[c])} ${f1(B.secondary[c])} dBm`, `SNR ${f1(B.snr[c])} dB · SINR ${f1(B.sinr[c])} dB`, `Channel ${B.channel[c] >= 0 ? B.channel[c] : '–'} · co-channel ${B.cochannel[c]} · ${Math.round(B.rate[c])} Mbps`, `Requirement ${B.pass[c] === 15 ? 'PASS' : 'FAIL'}`].map((t) => el('div', {}, t)));
  tip.hidden = false; tip.style.left = `${Math.max(4, Math.min(e.clientX - w.left + 14, w.width - tip.offsetWidth - 6))}px`; tip.style.top = `${Math.max(4, Math.min(e.clientY - w.top + 14, w.height - tip.offsetHeight - 6))}px`;
}
function drapeRender() { // one textured plane per floor slab, child of the floor group so it explodes with the floor and fades in the logical view
  for (const d of drapes) { d.parent?.remove(d); d.material.map.dispose(); d.material.dispose(); d.geometry.dispose(); const i = decorMats.findIndex((x) => x[0] === d.material); if (i >= 0) decorMats.splice(i, 1); } drapes.length = 0;
  const lg = $('#drapelg'); lg.hidden = !HM.drape; if (!HM.drape) { groundRender(); return; } let first = null;
  for (const g of decor.children) {
    const u = g.userData, f = u.building && FLOORS.find((x) => x.campus === u.campus && x.building === u.building && x.floor === u.floor); if (!f) continue;
    const res = hmGet(f, HM.band), ppm = 12, W = res.nx * res.cell, H = res.nz * res.cell, cv = mkCanvas(W * ppm, H * ppm); first ||= res;
    paintFloor(cv.getContext('2d'), res, HM.band, HM.layer, { ppm, pad: 0, canvas: mkCanvas, bg: false, labels: false, markers: false, look: theme() });
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const p = new THREE.Mesh(new THREE.PlaneGeometry(W, H), mat); p.rotation.x = -Math.PI / 2; p.position.set(res.x0 + W / 2, res.y + 0.17, res.z0 + H / 2); p.renderOrder = 1; p.raycast = () => {}; onStands(p, res); g.add(p); drapes.push(p); decorMats.push([mat, 0.95]);
  }
  if (first) lg.innerHTML = `${legendHtml(legend(first, HM.band, HM.layer, theme()))}<p>${calBanner(first.floor)}. Layer and band follow the Plan view (key 4); percent is for ${FLOORS.find((x) => x.key === first.floor.key)?.label}.</p>`;
  layoutDevices(); groundRender();
}
const floorAt = (u) => u?.building && FLOORS.find((x) => x.campus === u.campus && x.building === u.building && x.floor === u.floor);
const shed = (list) => { for (const o of list) { o.removeFromParent(); o.traverse((x) => { if (x.isCSS2DObject) x.element.remove(); x.geometry?.dispose(); x.material?.map?.dispose(); x.material?.dispose(); }); } list.length = 0; };
// The predicted signal on the open ground round the buildings. It follows the floors' map a moment later, because it is a prediction of its own.
const lawns = []; let lawnJob = 0;
function groundRender() {
  const job = ++lawnJob; shed(lawns); if (!HM.drape || !outdoors()) return; const raised = (g) => !!LAND[model.campuses[g.userData.campus].buildings[g.userData.building].look?.landmark]?.at, all = decor.children.filter((g) => g.userData.floor === 1 && floorAt(g.userData)), floors = all.filter((g) => !raised(g)); let i = 0; // the prediction has level ground, so a sloping site shows none
  if (all.length && !floors.length) { $('#drapelg').insertAdjacentHTML('beforeend', '<p>The ground here is drawn on a slope, which the prediction does not know, so no signal is shown on it.</p>'); return; }
  const step = () => { if (job !== lawnJob || !HM.drape) return; const g = floors[i++]; if (!g) { $('#drapelg').insertAdjacentHTML('beforeend', `<p>The open ground is predicted up to ${GROUND_M} m from the buildings and is not in the percentages.</p>`); return; }
    const ov = chOverride(), res = groundHeatmap(model, RFS, floorAt(g.userData), { ...hmView(HM.band), report: rfNow(), bands: [HM.band], ...(ov ? { channels: ov.ch } : {}) }), m = layMap(paintGround(res, HM.band, HM.layer, theme(), mkCanvas), res, res.y + 0.16, 0.88); g.add(m); lawns.push(m); wake(); setTimeout(step, 0); };
  setTimeout(step, 30);
}
// The antenna shape of the selected access point, at its own place: outdoor ones larger, because the scene round them is.
const lobes = [];
function lobeRender() {
  shed(lobes); const d = D[state.sel], lg = $('#lobelg'), on = HM.lobe && d?.type === 'ap'; lg.hidden = !HM.lobe; lg.textContent = on ? `${d.id}: ${patternText(d.antenna, HM.band)}` : 'Select an access point to see it.'; wake(); if (!on) return;
  const g = decor.children.find((c) => c.userData.floor === d.floor && c.userData.building === d.building && c.userData.campus === d.campus); if (!g) return;
  const o = patternMesh(d.antenna, { look: theme(), band: HM.band, size: outdoorIds.has(d.id) || d.outdoor ? 9 : 2.6 }); o.position.set(...d.pos); g.add(o); lobes.push(o);
}
// Interference sources (radar stays in the calculation and is never drawn) in the rooms where they stand, and the signal quality each floor loses to them.
const harms = []; let harmJob = 0;
function harmRender() {
  const job = ++harmJob; shed(harms); const list = (model.interferers ?? []).filter((s) => s.kind !== 'radar'), lg = $('#harmlg'); lg.hidden = !HM.harm; wake();
  for (const s of list) { if (!s.pos) continue; const g = decor.children.find((c) => c.userData.floor === s.floor && c.userData.campus === s.campus && (!s.building || c.userData.building === s.building)); if (!g) continue;
    const o = sourceMesh(s.kind); o.position.set(...s.pos); const n = new CSS2DObject(el('div', { class: `rl src${s.on === false ? ' off' : ''}` }, `${s.name}${s.on === false ? ' (off)' : ''}`)); n.position.set(0, 0.5, 0); o.add(n); (s.outdoor ? g : g.userData.cut ?? g).add(o); harms.push(o); }
  if (list.length) showFloors(); if (!HM.harm) return;
  if (!list.some((s) => s.on !== false)) { lg.textContent = 'No interference source is switched on. Add one in RF what-if, under Interference sources.'; return; }
  const floors = decor.children.filter((g) => floorAt(g.userData)), out = [], waits = new Map(); let i = 0; lg.textContent = 'Predicting what the sources cost…';
  const step = () => { if (job !== harmJob) return; const g = floors[i++];
    if (!g) { const worst = out.sort((a, b) => b.areaM2 - a.areaM2).filter((r) => r.areaM2 > 0);
      lg.replaceChildren(el('ul', { class: 'losskey' }, ...LOSS_STEPS.map(([at, c], k) => el('li', {}, el('i', { style: `background:${c}` }), LOSS_STEPS[k + 1] ? `${at} to ${LOSS_STEPS[k + 1][0]} dB lost` : `${at} dB or more lost`))),
        el('p', {}, worst.length ? `Signal quality (SINR) lost on ${HM.band} GHz: ${worst.slice(0, 3).map((r) => `${r.label}, ${Math.round(r.areaM2)} m², at worst ${r.worst.toFixed(0)} dB`).join('; ')}.` : `No room loses 1 dB or more of signal quality on ${HM.band} GHz.`),
        ...(waits.size ? [el('p', {}, `${waits.size} access ${waits.size === 1 ? 'point waits' : 'points wait'} for a source, up to ${Math.round(100 * Math.max(...waits.values()))}% of the time.`)] : []), el('p', {}, `Both maps use the channels in use now. ${calBanner()}.`)); return; }
    const f = floorAt(g.userData), ov = chOverride(), r = sinrLoss(model, RFS, f, HM.band, { ...hmView(HM.band), report: rfNow(), ...(ov ? { channels: ov.ch } : {}) }); out.push({ label: f.label, areaM2: r.areaM2, worst: r.worst }); for (const a of r.waiting) waits.set(a.id, a.share);
    if (r.areaM2 > 0) { const m = layMap(paintLoss(r, mkCanvas), r.res, r.res.y + 0.19, 0.92); m.renderOrder = 2; g.add(m); harms.push(m); wake(); } setTimeout(step, 0); };
  setTimeout(step, 0);
}
// Signal in the air: the surfaces where the predicted level is 17 and 21 dB above the requirement (-50 and -46 dBm at -67), one floor at a time so
// the page keeps responding. Each height is its own heatmap() run; between heights and cells the surface is interpolated.
const AIR = [[17, 0.3], [21, 0.45]], shells = []; let airJob = 0;
function airClear() { for (const m of shells) { m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); } shells.length = 0; }
function airRender() {
  const job = ++airJob; airClear(); const lg = $('#airlg'); lg.hidden = !HM.air; if (!HM.air) return;
  const band = HM.band, req = HM.req.primary, ov = chOverride(), report = rfNow(), colors = theme() === 'dark' ? ['#74E36F', '#D8FFD2'] : ['#33954A', '#136F36'], floors = decor.children.filter((g) => g.userData.floor); let i = 0; lg.textContent = 'Predicting the signal at each height...';
  const step = () => {
    if (job !== airJob) return; const g = floors[i++], u = g?.userData;
    if (!g) { lg.textContent = `Surfaces where the predicted ${band} GHz level is ${req + AIR[0][0]} dBm (outer) and ${req + AIR[1][0]} dBm (inner), interpolated between heights. ${calBanner()}.`; return; }
    const f = FLOORS.find((x) => x.campus === u.campus && x.building === u.building && x.floor === u.floor), rooms = f ? model.rooms.filter((r) => r.campus === f.campus && r.building === f.building && r.floor === f.floor) : [];
    if (rooms.length) {
      const H = sliceHeights(Math.min(8, Math.max(...rooms.map((r) => r.box[4])))), y = Math.min(...rooms.map((r) => r.box[1])); let nc = 0, V, res;
      H.forEach((h, k) => { res = heatmap(model, RFS, f, { ...hmView(band), clientH: h, bands: [band], report, ...(ov ? { channels: ov.ch } : {}) }); if (!V) V = new Float32Array((nc = res.nc) * H.length); V.set(maskedSlice(res, band, 'primary', h, y), k * nc); });
      AIR.forEach(([over, alpha], k) => { const pos = levelSurface(res, H.map((h) => y + 0.15 + h), V, req + over); if (!pos.length) return; const lift = groundLift(rooms); if (lift) for (let q = 0; q < pos.length; q += 3) pos[q + 1] += lift(pos[q], pos[q + 2]); const m = surfaceMesh(pos, colors[k], alpha); g.add(m); shells.push(m); wake(); });
    }
    setTimeout(step, 0);
  };
  setTimeout(step, 0);
}
// Report images: the same painter on an offscreen canvas, one PNG per floor and layer; always the light look, whatever the page shows, since they are printed
const hmImage = (res, band, layer) => { const ppm = 12, pad = 12, k = 2, c = mkCanvas((res.nx * res.cell * ppm + 2 * pad) * k, (res.nz * res.cell * ppm + 2 * pad) * k), x = c.getContext('2d'); x.scale(k, k); paintFloor(x, res, band, layer, { ppm, pad, canvas: mkCanvas, look: 'light', dpr: k }); return c.toDataURL('image/png'); };
// Everything the fingerprint covers, in one place, so the report and the BOM CSV of one design always carry the same one.
const reportInputs = () => ({ rf: { ...RFS, preset: presetLabel() }, rollout: ROLL, heatmap: hmOpts(), bomEdits });
const reportHtml = () => {
  refreshOutdoorAnalysis(false);
  return buildReport(model, { ...reportInputs(), ...(window.__PROJECT__?.name ? { title: window.__PROJECT__.name } : {}), heatmapImage: hmImage,
    outdoorSurvey: outdoorView?.analysis ? { ...outdoorView.analysis, fileName: outdoorView.fileName, context: { elevation: outdoorView.elevation, sources: outdoorView.sources || [] } } : null });
};

// ---------- rollout plan and backup manifest ----------
const fmtT = (sec) => (sec < 90 ? `${Math.round(sec)} s` : `${(sec / 60).toFixed(1)} min`);
function rollRender() {
  const r = planRollout(model, ROLL), box = $('#rollbox'); box.innerHTML = '';
  const num = (k, label, step, scale = 1) => el('label', { class: 'rfr', for: `ro-${k}` }, el('span', {}, label), el('input', { id: `ro-${k}`, type: 'number', min: 0, step, value: ROLL[k] * scale, onchange: (e) => { const value = +e.target.value / scale; if (!Number.isFinite(value) || value < 0 || value > (k === 'headroom' ? 1 : Number.MAX_SAFE_INTEGER)) { e.target.value = ROLL[k] * scale; return; } ROLL[k] = value; persistRfSettings(); rollRender(); } }), el('span', {}));
  box.append(num('wanMbps', 'Internet circuit, Mbps', 100), num('headroom', 'Max share of any link, %', 5, 100), num('imageMB', 'Image per device, MB', 50),
    el('p', { class: 'note' }, `Finishing all ${r.devices} assumed image downloads within ${r.params.comparisonSeconds} seconds would require about ${Math.round(r.targetMbps)} Mbps (${r.targetCircuitRatio.toFixed(1)}x the circuit). This is a comparison target, not measured demand. Planned waves keep every link under ${Math.round(ROLL.headroom * 100)}%: ${r.waves.length} waves, about ${fmtT(r.totalSeconds)} in total.`),
    el('p', { class: 'note' }, `Org settings (SSIDs, VLANs, firewall rules) are about ${r.mutations} API mutations. At an example limit of 60 mutations per minute per key that is ${r.mutationMinutes} minute; set your platform's documented limit. Image size, circuit and uplink speeds here are assumptions.`));
  rollDraw();
}
async function sha256(text) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)); return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join(''); }
async function backupManifest() {
  try {
    const cfgs = model.devices.filter((d) => d.ztp), out = { generated: new Date().toISOString(), tool: 'campus WLAN design explorer', note: 'Keep this file apart from any key that decrypts the configs. Hashes prove a config is unchanged; they are not the backup itself.', designSha256: await sha256(JSON.stringify(model.devices.map((d) => [d.id, d.ztp]))), devices: {} };
    for (const d of cfgs) out.devices[d.id] = await sha256(JSON.stringify(d.ztp));
    download('config-backup-manifest.json', JSON.stringify(out, null, 2), 'application/json');
  } catch (e) { logLine('Backup manifest needs a secure context (open from disk or localhost): ' + e.message); }
}

// ---------- checks, tags, inspector ----------
let results = [];
// What a check is about, as a place to look: a room or a device on a floor plan, or a network device with no floor (shown on the diagram).
function whereOf(id) {
  const room = /^room:(\S+) (.*)$/.exec(id);
  if (room) { const fi = FLOORS.findIndex((f) => f.key === room[1]); return fi < 0 ? null : { fi, room: room[2] }; }
  const d = D[id]; if (!d) return null; const fi = d.building ? FLOORS.findIndex((f) => f.campus === d.campus && f.building === d.building && f.floor === d.floor) : -1; return { fi, id };
}
function showOffender(id) {
  const w = whereOf(id); if (!w) return;
  if (w.fi < 0) { setMode('logical'); select(w.id); return; }
  HM.fi = w.fi; $('#hm-floor').value = w.fi;
  if (w.room) { const f = FLOORS[w.fi], at = hmGet(f, HM.band).rooms.findIndex((r) => r.name === w.room); HM.room = at < 0 ? '' : `${f.key}|${at}`; } else select(w.id);
  setMode('plan');
}
// Problems first, each with a way to the place on the plan; what passed is folded away but stays readable.
const RULE_WORD = { fail: 'Failing', warn: 'Warning', info: 'For information' };
function rulesRender() {
  const by = (st) => results.filter((r) => r.status === st), names = (r) => r.offenders.slice(0, 3).map((o) => o.replace(/^room:\S+ /, '')).join(', ') + (r.offenders.length > 3 ? ` and ${r.offenders.length - 3} more` : '');
  const open = $('#rules details')?.open, pass = by('pass');
  $('#rules').replaceChildren(...['fail', 'warn', 'info'].flatMap(by).map((r) => { const at = r.offenders.find(whereOf), w = at && whereOf(at);
    return el('article', { class: 'ruled', 'data-s': r.status, 'data-rule': r.id }, el('span', { class: 'st' }, RULE_WORD[r.status]), el('h3', {}, r.title), el('p', {}, r.detail), r.offenders.length && !r.offenders.every((o) => r.detail.includes(o.replace(/^room:\S+ /, ''))) ? el('p', {}, names(r)) : '',
      el('div', { class: 'fixes' }, ...(w ? [el('button', { type: 'button', class: 'act', onclick: () => showOffender(at) }, w.fi < 0 ? 'Show on diagram' : 'Show on plan')] : []), ...(r.status !== 'info' && fixable(r.id) ? [el('button', { type: 'button', class: 'act', 'data-fix': r.id, onclick: () => fixes.rule(r.id) }, 'Show fix')] : []))); }),
  ...(pass.length ? [el('details', { class: 'passed', ...(open ? { open: '' } : {}) }, el('summary', {}, `${pass.length} passing`), el('dl', {}, ...pass.flatMap((r) => [el('dt', {}, r.title), el('dd', {}, r.detail)])))] : []));
}
function refreshChecks() {
  clearTimeout(checkTimer); checksPending = false;
  if (!$('#pane-bom').hidden) bomRender(); // the BOM follows the design, so a change that re-runs the checks refreshes it too
  results = activeRules();
  const n = (s) => results.filter((r) => r.status === s).length;
  $('#summary').textContent = `${n('fail')} failing, ${n('warn')} ${n('warn') === 1 ? 'warning' : 'warnings'}, ${n('pass')} passing · ${n('info')} informational · ${presetLabel()}`; chipRender(); stepsRender(); reportSoon();
  $('#summary').dataset.bad = n('fail') + n('warn') > 0 ? '1' : '0';
  const nf = n('fail'), gate = $('#pushgate'); $('#push').disabled = nf > 0; gate.hidden = $('#pushany').hidden = !nf; gate.textContent = nf ? `${nf} failing check${nf > 1 ? 's' : ''}. Fix ${nf > 1 ? 'them' : 'it'} in Checks first, or rehearse anyway.` : '';
  rulesRender(); rollDraw();
  if (rfOn) return;
  for (const t of tags.values()) { t.parent?.remove(t); } tags.clear();
  const off = new Map(); for (const r of results) if (r.status === 'fail' || r.status === 'warn') for (const id of r.offenders) if (D[id]) (off.get(id) || off.set(id, []).get(id)).push(r);
  const top = (rs) => rs.find((x) => x.status === 'fail') || rs[0];
  let k = 0; for (const [id, rs] of off) { if (k++ > 14) break; const w = top(rs); const t = new CSS2DObject(el('div', { class: 'ftag', 'data-s': w.status, title: rs.map((x) => `${x.status.toUpperCase()} ${x.title}`).join('\n') }, `${w.status === 'fail' ? 'FAIL' : 'WARN'} ${w.title}${rs.length > 1 ? ` +${rs.length - 1}` : ''}`)); t.position.set(0, 2.4, 0); meshes.get(id)?.add(t); tags.set(id, t); }
  for (const m of meshes.values()) { const rs = off.get(m.userData.id); setAccent(m, rs ? (top(rs).status === 'fail' ? 0xB3261E : 0xC27C0E) : m.userData.base, rs ? 1.3 : 0.7); }
}
// Findings first: the rules this device breaks, then its budget (switch) or modelled RF (AP)
function findings(d) {
  const fx = results.filter((r) => (r.status === 'fail' || r.status === 'warn') && r.offenders.includes(d.id)), box = el('div', { class: 'find' }, el('h3', {}, 'Findings'));
  box.append(...(fx.length ? fx.map((r) => el('div', { class: 'fi', 'data-s': r.status }, el('span', { class: 'badge' }, r.status.toUpperCase()), el('span', {}, r.title, el('small', {}, r.detail)))) : [el('p', { class: 'muted' }, 'No failing or warning rules for this device.')]));
  const kv = (rows) => { const dl = el('dl', { class: 'kv' }); rows.forEach(([k, v, s]) => dl.append(el('dt', {}, k), el('dd', s ? { 'data-s': s } : {}, v))); return dl; };
  if (d.type === 'access-switch') {
    const used = apsOn(model, d.id) + (d.extra_poe_ports || 0), w = Math.round(poeDraw(model, d)), cap = d.watts_budget || 0, f = cap ? w / cap : 1, spare = (d.ports || 0) - used;
    box.append(kv([['PoE used', `${w} of ${cap} W worst case (${Math.round(f * 100)}%)`, f > 0.9 ? 'fail' : f > 0.75 ? 'warn' : ''], ['Ports', `${used} used of ${d.ports}, ${spare} spare`, spare < 6 ? 'fail' : '']]));
  }
  if (d.type === 'ap') {
    const w = rfNow().rows.find((x) => x.id === d.id);
    if (w) box.append(el('p', { class: 'src' }, `RF, modelled at ${presetLabel()}`), kv([['Channel', `${w.channel}${w.down ? ' (vacated: radar)' : ''}`], ...(w.safe !== undefined ? [['If radar', w.safe == null ? 'no safe channel' : `moves to ${w.safe}`]] : []), ['Width', `${RFS.width} MHz`], ['Tx', `${AP_TX + RFS.power} dBm conducted`],
      ['SINR', w.down ? '-' : `${w.sinr.toFixed(1)} dB`], ['MCS', w.down ? '-' : String(w.mcs)], ['Load', w.down ? '-' : pc(w.load)], ['Verdict', w.verdict === 'warn' ? 'watch' : w.verdict, w.verdict === 'ok' ? '' : w.verdict === 'down' ? 'warn' : w.verdict]]));
  }
  return box;
}
function select(id) {
  state.sel = id; const d = D[id]; const body = $('#insp'); body.innerHTML = '';
  for (const m of meshes.values()) m.scale.setScalar(m.userData.s * (m.userData.id === id ? (RACKED.has(D[m.userData.id]?.type) ? 1.06 : 1.5) : 1));
  for (const m of meshes.values()) dotPaint(m);
  if (segs) { updateLinks(); wake(); } lobeRender();
  if (isNet(state.mode)) topo.trace(model, id);
  $('#inspector').hidden = !d; // the inspector exists only while something is selected
  if (!d) { body.append(el('p', { class: 'muted' }, 'Click a device in the scene, or pick one from the list.')); $('#cfg').textContent = 'Select a device to see the configuration generated for it.'; return; }
  body.append(findings(d));
  const rows = [['Device', d.id], ['Type', d.type + (d.model ? ` · ${d.model}` : '')], ['Where', d.building ? `${model.campuses[d.campus].name}, building ${d.building}, floor ${d.floor}${d.room ? ', ' + d.room : ''}` : model.campuses[d.campus]?.name || 'cloud'],
    ['Management IP', d.mgmt_ip || 'n/a'], ['Serial', d.serial || 'n/a'], ['State', stateOf(d)]];
  if (d.type === 'ap') { const cl = model.links.find((l) => l.kind === 'cable' && l.a === d.id); rows.push(['Reuse group', d.group], ['Uplink', d.closet ? `${d.closet} port ${d.port ?? 'unassigned'}` : 'unassigned: no closet with room'], ['Cable', cl ? `${Math.round(cableLength(model, cl))} m with slack` : 'none']); if (d.why) rows.push(['Placed', d.why === BY_HAND ? 'by hand' : `auto-place: ${d.why}`]); }
  if (d.type === 'access-switch') rows.push(['APs', String(apsOn(model, d.id))], ['PoE budget', `${d.watts_budget || 0} W`]);
  const dl = el('dl'); rows.forEach(([k, v]) => dl.append(el('dt', {}, k), el('dd', {}, v))); body.append(dl);
  if (d.type === 'ap') body.append(modelBox(d), antennaBox(d));
  else if (SPECS[d.model]) body.append(el('p', { class: 'spec' }, SPECS[d.model]), el('p', { class: 'src' }, 'Reference profile: typical values, not a product datasheet.'));
  if (canRemove(d)) body.append(el('button', { type: 'button', class: 'act', onclick: removeSel }, d.type === 'ap' ? 'Remove this access point' : 'Remove this device'));
  const cfg = d.ztp ? JSON.stringify(d.ztp, null, 2) : 'No device configuration: this node is outside the managed network.';
  $('#cfg').textContent = cfg; $('#copy').disabled = !d.ztp; $('#devsel').value = id;
}
// The model of an access point: a list of sourced records, what the chosen one says, and where each figure was read.
function modelBox(d) {
  const box = el('div', { class: 'apm' }), m = apModel(d.model), put = (ids, name) => { commit(withApModel(model, ids, name), 'the change of model'); AP.msg = `${ids.length === 1 ? ids[0] : `${ids.length} indoor access points`} set to ${name ?? 'the reference access point'}. ${ruleLine()}`; if (desOn()) desRender(); };
  if (d.outdoor) { box.append(el('p', { class: 'spec' }, SPECS[d.model] ?? d.model), el('p', { class: 'src' }, 'Every model in the list is an indoor one, so an outdoor access point keeps the reference profile.')); return box; }
  const s = el('select', { id: 'ap-model', onchange: (e) => { put([d.id], e.target.value || null); $('#ap-model')?.focus(); } }, el('option', { value: '' }, m || SPECS[d.model] ? 'Reference access point (typical values)' : d.model));
  for (const v of new Set(AP_MODELS.map((x) => x.profile.vendor))) s.append(el('optgroup', { label: v }, AP_MODELS.filter((x) => x.profile.vendor === v).map((x) => el('option', { value: x.name }, `${x.profile.model} (${x.profile.generation})`))));
  s.value = m?.name ?? ''; box.append(el('label', { for: 'ap-model' }, 'Model'), s);
  if (!m) box.append(el('p', { class: 'spec' }, SPECS[d.model] ?? ''), el('p', { class: 'src' }, 'Reference profile: typical values, not a product datasheet.'));
  else {
    const dl = el('dl', { class: 'kv' }); modelFacts(m).forEach(([k, v]) => dl.append(el('dt', {}, k), el('dd', {}, v))); box.append(dl);
    box.append(el('p', { class: 'src' }, d.antenna?.byBand ? 'On a band with a pattern file, the prediction uses the file. The other bands use the peak gain above, the same in every direction. The power draw counts in the PoE check.' : hasPattern(d.antenna) ? 'This access point has its own antenna pattern, so the prediction uses that gain and not the peak gain above. The power draw counts in the PoE check.'
      : 'The prediction uses the peak gain, the same in every direction, which flatters a real antenna. The power draw counts in the PoE check. Figures marked “not used” are shown only, and limits differ by country.'));
    m.profile.notes.forEach((n) => box.append(el('p', { class: 'src' }, n)));
    box.append(el('p', { class: 'src' }, 'Sources: ', m.profile.sources.flatMap((x, i) => [i ? ', ' : '', el('a', { href: x.url, target: '_blank', rel: 'noopener noreferrer' }, x.title)]), `. Read ${m.profile.sources[0].accessed}.`));
  }
  const all = indoorApIds(model), rest = all.filter((id) => (D[id].gains ? D[id].model : null) !== (m?.name ?? null));
  if (rest.length) box.append(el('button', { type: 'button', id: 'ap-model-all', onclick: () => put(all, m?.name ?? null) }, `Use this model for all ${all.length} indoor access points`));
  return box;
}
// Opening a maker's pattern file for one band of this access point. The file is read here and kept in this design only.
const PAT = { band: '5', flip: false, open: false, msg: '', bad: false };
function antennaBox(d) {
  const box = el('details', { class: 'apm', id: 'ap-ant' }, el('summary', {}, 'Antenna pattern file')); box.open = PAT.open; box.ontoggle = () => { PAT.open = box.open; };
  if (PAT.id !== d.id) Object.assign(PAT, { id: d.id, msg: '', flip: false }); // what was said about one access point is not about the next
  if (d.antenna && !d.antenna.byBand) { box.append(el('p', { class: 'src' }, 'This access point has a generic antenna with its own aim, so a file cannot be added to it.')); return box; }
  const own = apModel(d.model)?.gains, say = (msg, bad = false) => { PAT.msg = msg; PAT.bad = bad; }, go = (f, msg, what = 'the change of antenna') => { try { const m = f(); say(msg); commit(m, what); } catch (e) { say(e.message, true); select(d.id); } };
  const field = (id, label, node) => el('div', { class: 'apf' }, el('label', { for: id }, label), node);
  const gain = el('input', { id: 'ap-ant-gain', type: 'number', step: '0.1', min: '-10', max: '40', value: own?.[PAT.band] ?? '' });
  const band = el('select', { id: 'ap-ant-band', onchange: (e) => { PAT.band = e.target.value; gain.value = own?.[PAT.band] ?? ''; } }, ['2.4', '5', '6'].map((b) => el('option', { value: b }, `${b} GHz`))); band.value = PAT.band;
  const flip = el('input', { id: 'ap-ant-flip', type: 'checkbox', onchange: (e) => { PAT.flip = e.target.checked; } }); flip.checked = PAT.flip;
  const file = el('input', { id: 'ap-ant-file', type: 'file', accept: '.ant,.msi,.pln,.txt,text/plain', onchange: async (e) => {
    const f = e.target.files[0]; if (!f) return; const b = PAT.band, gainDbi = gain.value === '' ? undefined : +gain.value;
    if (f.size > 200000) { say('That file is too large to be a pattern file.', true); select(d.id); return; }
    const text = await f.text(); if (state.sel !== d.id) return; // another device was chosen while the file was read
    go(() => withPattern(model, [d.id], b, { ...parsePattern(text, { gainDbi, flipVertical: PAT.flip }), name: f.name.slice(0, 80) }), `${f.name} is in use on ${b} GHz.`);
  } });
  box.append(el('p', { class: 'src' }, 'Open a file from the maker, .ant or MSI. Each file counts on one band. It stays in this design and is not sent anywhere.'),
    field('ap-ant-band', 'Band', band), field('ap-ant-gain', 'Peak gain, dBi (an .ant file holds none)', gain), el('label', { class: 'apc' }, flip, ' Turn the pattern upside down'), field('ap-ant-file', 'Pattern file', file));
  if (PAT.msg) box.append(el('p', { class: 'src', role: PAT.bad ? 'alert' : 'status' }, PAT.msg));
  const sum = patternSummary(d); if (!sum) return box;
  const same = sameModelIds(model, d.id), az = el('input', { id: 'ap-ant-az', type: 'number', step: '5', value: d.antenna.azimuthDeg }), tilt = el('input', { id: 'ap-ant-tilt', type: 'number', step: '5', min: '-90', max: '90', value: d.antenna.tiltDeg }), aim = () => go(() => withAim(model, [d.id], { azimuthDeg: az.valueAsNumber, tiltDeg: tilt.valueAsNumber }), 'Aim changed.', 'the change of aim');
  az.onchange = tilt.onchange = aim;
  box.append(el('ul', { class: 'chl' }, sum.map((t, i) => el('li', {}, t, ' ', el('button', { type: 'button', class: 'lnk', onclick: () => { const b = ['2.4', '5', '6'].filter((k) => d.antenna.byBand[k])[i]; go(() => withPattern(model, [d.id], b, null), `The ${b} GHz file is no longer in use.`); } }, 'Remove')))),
    el('p', { class: 'src' }, 'A ceiling access point should be strongest below the horizon. If it says above, tick the box and open the file again.'),
    field('ap-ant-az', 'Front points to, degrees clockwise from the right of the plan', az), field('ap-ant-tilt', 'Tilt down, degrees', tilt));
  if (same.length > 1) box.append(el('button', { type: 'button', id: 'ap-ant-all', class: 'act', onclick: () => go(() => ({ ...model, devices: model.devices.map((x) => (same.includes(x.id) ? { ...x, antenna: d.antenna } : x)) }), `Files and aim copied to ${same.length} access points.`) }, `Use these files and this aim for all ${same.length} access points of this model`));
  return box;
}
const stateOf = (d) => (state.ztp?.[d.id] || d.state || 'draft');
function focusOn(id) { if (paused()) return; const m = meshes.get(id), at = D[id]; if (at && hasShell && !deviceShown(at) && at.floor) setLevel(at.floor, false); if (m) focusAt(m.position, ['ap', 'isp', 'cloud'].includes(D[id].type) ? 0.45 : 0.14); }
function focusAt(p, near = 1) { tween.to = { target: p.clone(), pos: p.clone().add(new THREE.Vector3(26, 20, 30).multiplyScalar(near)), t: 0, dur: reduced ? 0.01 : 0.9, from: { target: controls.target.clone(), pos: camera.position.clone() } }; }

// ---------- camera tween and modes ----------
const tween = { to: null };
const PRESET = BASE.view || { physical: { pos: [104, 132, 205], target: [90, 2, 28] }, logical: { pos: [-22, 100, 395], target: [-22, 28, 0] } };

// ---------- axis views, gizmo, axes layer (scene units are metres) ----------
// Direction from target to camera. Side views keep a small +Y so they stay inside maxPolarAngle; top keeps a small +Z so the azimuth is defined.
const VIEWS = { top: [0, 1, 0.02], front: [0, 0.06, 1], back: [0, 0.06, -1], left: [-1, 0.06, 0], right: [1, 0.06, 0], iso: [1, 0.8, 1] };
const AXC = { x: 'var(--mute)', y: 'var(--mute)', z: 'var(--mute)' }; // neutral: colour in this view means signal or state
function siteBox(campus) { const b = new THREE.Box3(); for (const m of meshes.values()) if (!['cloud', 'isp'].includes(D[m.userData.id]?.type) && (!campus || D[m.userData.id]?.campus === campus)) b.expandByPoint(m.position); return b.expandByScalar(3); } // positions only: the hidden cell spheres would inflate a setFromObject box; the off-site cloud and ISP nodes are left out so the site fills the stage
// The first look is at the campus with the most equipment: two sites far apart would both be specks. Fit still shows everything.
function biggestCampus() { const n = {}; for (const d of model.devices) if (d.campus) n[d.campus] = (n[d.campus] ?? 0) + 1; return Object.keys(n).sort((a, b) => n[b] - n[a])[0]; }
function view(dir, campus) { // fit the box's projected extents to the camera frustum along dir
  const b = siteBox(campus); for (const r of model.rooms) if (!campus || r.campus === campus) { const [x, y, z, w, h, d] = r.box, up = ((r.floor ?? 1) - 1) * state.explode; b.expandByPoint(new THREE.Vector3(x, y, z)).expandByPoint(new THREE.Vector3(x + w, y + h + up, z + d)); }
  if (!state.level && !state.explode) for (const [k, q] of Object.entries(model.campuses)) if (!campus || k === campus) for (const w of Object.values(q.buildings)) if (isLandmark(w.look)) b.max.y = Math.max(b.max.y, LAND[w.look.landmark].top);
  const c = b.getCenter(new THREE.Vector3()), f = new THREE.Vector3(...dir).normalize(), r = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), f).normalize(), u = new THREE.Vector3().crossVectors(f, r), p = new THREE.Vector3(), ty = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2), tx = ty * camera.aspect; let d = 0;
  for (let i = 0; i < 8; i++) { p.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).sub(c); d = Math.max(d, p.dot(f) + 1.06 * Math.max(Math.abs(p.dot(r)) / tx, Math.abs(p.dot(u)) / ty)); } // the nearest distance at which every corner is on screen
  tween.to = { target: c, pos: c.clone().addScaledVector(f, d), t: 0, dur: reduced ? 0.01 : 0.9, from: { target: controls.target.clone(), pos: camera.position.clone() } };
}
const PHYS_DIR = new THREE.Vector3(...PRESET.physical.pos).sub(new THREE.Vector3(...PRESET.physical.target)).toArray(); // the preset's viewing angle, distance from the fit
const physDir = () => (outdoors() ? [0.75, 0.5, 1] : PHYS_DIR); // a real building is met from the street, at three quarters
const fit = () => { const t = tween.to; view((t ? t.pos.clone().sub(t.target) : camera.position.clone().sub(controls.target)).toArray()); };
function orbit(key) { // 15 degrees about controls.target: left/right about Y, up/down in elevation
  const t = tween.to, tg = (t ? t.target : controls.target).clone(), s = new THREE.Spherical().setFromVector3((t ? t.pos : camera.position).clone().sub(tg)), a = Math.PI / 12;
  s.theta += { ArrowLeft: -a, ArrowRight: a }[key] || 0; s.phi = THREE.MathUtils.clamp(s.phi + ({ ArrowUp: -a, ArrowDown: a }[key] || 0), 0.02, controls.maxPolarAngle - 0.005);
  tween.to = { target: tg, pos: new THREE.Vector3().setFromSpherical(s).add(tg), t: 0, dur: reduced ? 0.01 : 0.25, from: { target: controls.target.clone(), pos: camera.position.clone() } };
}
const GZ = [];
function buildGizmo() {
  const g = $('#gizmo'), svg = g.querySelector('svg'), NS = 'http://www.w3.org/2000/svg';
  for (const [a, s, v, name] of [['x', -1, 'left', 'Left'], ['y', -1, null, ''], ['z', -1, 'back', 'Back'], ['x', 1, 'right', 'Right'], ['y', 1, 'top', 'Top'], ['z', 1, 'front', 'Front']]) {
    const line = document.createElementNS(NS, 'line'), A = a.toUpperCase(), txt = `${s < 0 ? '−' : ''}${A}`; Object.entries({ x1: 0, y1: 0, stroke: 'var(--mute)', 'stroke-width': s > 0 ? 2 : 1.4, opacity: s > 0 ? 1 : 0.45, ...(s < 0 ? { 'stroke-dasharray': '2 2' } : {}) }).forEach(([k, x]) => line.setAttribute(k, x)); svg.append(line);
    const b = v ? el('button', { type: 'button', class: 'gz', 'data-neg': s < 0 ? '1' : '0', 'aria-label': `${name} view, looking from ${s < 0 ? 'minus' : 'plus'} ${A}`, title: `${name} view (${txt}) · key ${name[0]}`, onclick: () => view(VIEWS[v]) }, txt)
      : el('span', { class: 'gz', 'data-neg': '1', title: 'No view from below the ground' }, txt);
    b.style.setProperty('--c', AXC[a]); g.append(b); GZ.push({ v: new THREE.Vector3(a === 'x' ? s : 0, a === 'y' ? s : 0, a === 'z' ? s : 0), line, b });
  }
}
const qi = new THREE.Quaternion(), gv = new THREE.Vector3();
function gizmo() { qi.copy(camera.quaternion).invert(); for (const o of GZ) { gv.copy(o.v).applyQuaternion(qi); const x = (gv.x * 27).toFixed(1), y = (-gv.y * 27).toFixed(1); o.line.setAttribute('x2', x); o.line.setAttribute('y2', y); o.b.style.transform = `translate(${x}px,${y}px)`; o.b.style.zIndex = String(Math.round(10 + gv.z * 9)); } }
const axes = new THREE.Group(); axes.visible = false; scene.add(axes);
function buildAxes() { // X and Z along the ground at the site's min corner, Y up; ticks 10 m (Y 5 m); labels are scene coordinates in metres
  axes.clear(); const pts = [...model.rooms.flatMap((r) => [[r.box[0], r.box[1] + r.box[4], r.box[2]], [r.box[0] + r.box[3], 0, r.box[2] + r.box[5]]]), ...model.devices.filter((d) => d.building).map((d) => d.pos)];
  const lo = (i, s) => Math.floor(Math.min(...pts.map((p) => p[i])) / s) * s, hi = (i, s) => Math.ceil(Math.max(...pts.map((p) => p[i])) / s) * s;
  const X = [lo(0, 10), hi(0, 10)], Z = [lo(2, 10), hi(2, 10)], Y = Math.max(5, hi(1, 5)), g0 = 0.08, seg = [], col = [];
  const add = (a, b, c) => { seg.push(...a, ...b); const k = new THREE.Color(c); col.push(k.r, k.g, k.b, k.r, k.g, k.b); };
  const lab = (t, p, c, cls = 'axl') => { const o = new CSS2DObject(el('div', { class: cls, style: `color:${c}` }, t)); o.position.set(...p); axes.add(o); };
  add([X[0], g0, Z[0]], [X[1], g0, Z[0]], AXC.x); for (let x = X[0]; x <= X[1]; x += 10) { add([x, g0, Z[0]], [x, g0, Z[0] - 1.5], AXC.x); lab(String(x), [x, g0, Z[0] - 3.2], AXC.x); }
  add([X[0], g0, Z[0]], [X[0], g0, Z[1]], AXC.z); for (let z = Z[0]; z <= Z[1]; z += 10) { add([X[0], g0, z], [X[0] - 1.5, g0, z], AXC.z); if (z !== Z[0]) lab(String(z), [X[0] - 3.5, g0, z], AXC.z); }
  add([X[0], 0, Z[0]], [X[0], Y, Z[0]], AXC.y); for (let y = 5; y <= Y; y += 5) { add([X[0], y, Z[0]], [X[0] - 1.2, y, Z[0] - 1.2], AXC.y); lab(String(y), [X[0] - 2.6, y, Z[0] - 2.6], AXC.y); }
  lab('X (m)', [X[1] + 7, g0, Z[0]], AXC.x, 'axl axn'); lab('Z (m)', [X[0], g0, Z[1] + 6], AXC.z, 'axl axn'); lab('Y (m)', [X[0], Y + 3, Z[0]], AXC.y, 'axl axn');
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); axes.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true })));
}
// ---------- network diagram: the Logical view (src/topology.js) ----------
const isNet = (m) => m === 'logical', paused = () => state.mode !== 'physical'; // the 3D scene draws only in the Physical view
const topo = createTopology({ host: $('#topo'), el, onSelect: (id) => select(state.sel === id ? null : id) });
function topoRender() {
  if (!isNet(state.mode)) return;
  const flagged = new Map(); for (const r of results) if (r.status === 'fail' || r.status === 'warn') for (const id of r.offenders) if (flagged.get(id)?.status !== 'fail') flagged.set(id, r);
  topo.render(model, { selected: state.sel, states: state.ztp, flagged });
}
function setMode(m) {
  if (!$('#reportview').hidden) reportShow(false); if (!$('#rollview').hidden) rollShow(false);
  state.mode = m; document.querySelectorAll('#modes button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.m === m)); document.body.dataset.mode = m; $('#plan').hidden = m !== 'plan'; $('#outdoor-survey').hidden = m !== 'survey'; $('#topo').hidden = !isNet(m);
  if (m === 'survey') { activateTab(null); $('#inspector').hidden = true; refreshOutdoorAnalysis(false); outdoorSurveyRender(); return; }
  if (m === 'plan') { planRender(); return; } // the 3D scene pauses under the plan view and keeps its camera
  if (isNet(m)) { if (!$('#pane-cov').hidden) activateTab(null); topoRender(); return; } // the coverage figures belong to the plan; the diagram needs the width
  if (bare) { scenery(); paintStates(); if (HM.drape) drapeRender(); if (HM.air) airRender(); lobeRender(); harmRender(); } // layers switched on in the plan are drawn now
  view(physDir(), biggestCampus()); // fits the buildings
}

// ---------- policy tab and downloads ----------
function buildPolicy() {
  const P = model.policy, box = $('#pol'); box.innerHTML = ''; box.className = 'pol';
  if (!model.ssids?.length || !P?.roles?.length) { box.append(el('p', { class: 'muted' }, 'This design carries no SSIDs or access policy (for example an imported design that holds only the RF side).')); return; }
  const table = (head, rows, cls = []) => { const t = el('table', { class: 'tbl' }, el('thead', {}, el('tr', {}, head.map((h) => el('th', {}, h)))), el('tbody', {}, rows.map((r) => el('tr', {}, r.map((c, i) => el('td', cls[i] && c === 'allow' ? { class: 'y' } : cls[i] && c === 'deny' ? { class: 'n' } : {}, c)))))); return t; };
  box.append(el('h3', {}, 'SSIDs'), table(['SSID', 'Auth', 'Bands', 'VLAN', 'Isolation'], model.ssids.map((s) => [s.name, s.auth, s.bands.join(', ') + ' GHz', s.vlan_by_group ? Object.entries(s.vlan_by_group).map(([g, v]) => `${g} ${v}`).join(', ') : String(s.vlan), s.isolation])));
  const dst = [...P.roles, 'internet']; const allow = (a, b) => (P.allow.some((r) => r[0] === a && r[1] === b) || a === b) ? 'allow' : 'deny';
  box.append(el('h3', {}, 'Who can reach what'), table(['from \\ to', ...dst.map((d) => (d === 'internet' ? 'net' : d))], P.roles.map((a) => [a, ...dst.map((b) => (b === 'internet' && a !== 'guest' && a !== 'iot-displays' && a !== 'iot-printers') || P.allow.some((r) => r[0] === a && r[1] === b) || (a === b && b !== 'internet') ? 'allow' : (b === 'internet' && a === 'guest') ? 'allow' : 'deny')]), [0, ...dst.map(() => 1)]));
  box.append(el('p', {}, 'Staff reach displays only through the per-room discovery gateway, and printers through a print server. Students reach printers only. IoT classes reach only their own controller. Guest reaches the internet only.'));
  box.append(el('h3', {}, 'Services'), el('p', {}, `RADIUS: ${P.radius.servers.length} server(s) (${P.radius.servers.join(', ')}). About 600 devices re-authenticate at the bell.`), el('p', {}, `Casting: ${P.casting?.gateway === 'per-room' ? 'per-room discovery gateway, serves ' + P.casting.serves.join(', ') + ' only' : 'no gateway, casting will fail across VLANs'}.`));
  box.querySelectorAll('.tbl')[1].classList.add('mx');
  box.append(el('h3', {}, 'Radio plan (starting points, tuned in the pilot room)'), table(['Profile', '2.4 GHz', '5 GHz', '6 GHz'], Object.entries(model.radio || {}).map(([k, p]) => [k, ...['2.4', '5', '6'].map((b) => (p[b] ? `${p[b].width} MHz, ${p[b].tx} dBm` : '-'))])));
}
function download(name, text, type) { const a = el('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name }); document.body.append(a); a.click(); a.remove(); }

// ---------- ZTP simulation ----------
const ROLL = { ...DEFAULT_ROLLOUT };
let ztpTimer = null;
let wave = -1;
const markWave = (n) => { wave = n; };
// The rollout as a flowchart (src/rollflow.js), shown over the stage while Deliver is on its rollout page.
const flow = createRollflow({ host: $('#rollview'), el });
function rollDraw() { if ($('#rollview').hidden) return; flow.render(model, planRollout(model, ROLL), { failing: results.filter((r) => r.status === 'fail').length, fmt: fmtT }); flow.paint(state.ztp, wave); }
function rollShow(on) { $('#rollview').hidden = !on; if (on) rollDraw(); if (on || !$('#reportview').hidden) document.querySelectorAll('#modes button').forEach((b) => b.setAttribute('aria-pressed', 'false')); }
function logLine(s, cls = '') { const l = $('#log'); l.append(el('div', { class: cls }, s)); l.scrollTop = l.scrollHeight; }
function ztpReset() { clearTimeout(ztpTimer); state.ztp = null; $('#log').innerHTML = ''; $('#prog').value = 0; $('#ztpcount').textContent = 'No devices set up yet'; markWave(-1); paintStates(); }
function paintStates() { wake(); if (!$('#rollview').hidden) flow.paint(state.ztp, wave); if (isNet(state.mode)) topo.paint(state.ztp); for (const d of model.devices) { const m = meshes.get(d.id); if (!m || tags.has(d.id) || (state.ztp && !d.serial)) continue; const s = stateOf(d); const c = { draft: 0x5B5F6B, adopting: 0x8A5A00, configured: 0x1E7A46, validated: m.userData.base }[s] ?? m.userData.base; if (state.ztp) setAccent(m, c, s === 'draft' ? 0.12 : 1); else setAccent(m, m.userData.base, 0.7); } if (state.sel) select(state.sel); }
function ztpRun() {
  ztpReset(); state.ztp = {}; model.devices.filter((d) => d.serial).forEach((d) => (state.ztp[d.id] = 'draft')); paintStates();
  const waves = planRollout(model, ROLL).waves, W = waves.length, list = waves.flatMap((w, wi) => w.devices.filter((id) => D[id]).map((id) => ({ d: D[id], wi }))); let i = 0, cur = -1; const total = list.length; if ($('#rollview').hidden) activateTab('ztp');
  logLine('Design model read: ' + total + ' devices with serials and per-device config.');
  logLine('Virtual devices created and config bound to each (pre-provisioning, as most cloud-managed platforms support).');
  const step = () => {
    if (i >= total) { markWave(W); logLine(`Acceptance tests (planned): speed test, roam test, DHCP check on ${list.filter((x) => x.d.type === 'ap').length} APs. Simulated.`, 'ok'); $('#ztpcount').textContent = `${total} of ${total} devices in service after ${W} waves`; return; }
    const { d, wi } = list[i++]; state.ztp[d.id] = 'adopting'; paintStates();
    if (wi !== cur) { cur = wi; markWave(wi); logLine(`Wave ${wi + 1} of ${W}: ${waves[wi].label} (${waves[wi].devices.length} devices, limited by ${waves[wi].limit}).`); }
    const idx = segs.userData.links.findIndex((l) => l.a === d.id || l.b === d.id); if (idx >= 0) flash[idx] = performance.now();
    setTimeout(() => { state.ztp[d.id] = 'configured'; paintStates(); }, reduced ? 0 : 140);
    setTimeout(() => { state.ztp[d.id] = 'validated'; paintStates(); }, reduced ? 0 : 320);
    if (d.type !== 'ap' || i % 9 === 0) logLine(`${d.id} (${d.serial}) adopted; ${d.ztp?.kind || d.type} config applied.`);
    $('#prog').value = (i / total) * 100; $('#ztpcount').textContent = `Wave ${wi + 1} of ${W} · ${i} of ${total} devices set up`;
    ztpTimer = setTimeout(step, reduced ? 0 : 55);
  }; step();
}

// ---------- Design tab: auto-place (engine placement) and the per-AP channel plan (engine channelplan), through src/autoplace.js ----------
const AP = { ...AUTO_DEFAULTS, prop: null, diff: null, sel: null, undo: [], msg: '' }, CH = { ...CH_DEFAULTS, src: 'design', c: { k: '' }, msg: '' };
const STW = { added: 'new', moved: 'moved', kept: 'same', removed: 'removed' }, sid = (id) => id.replace(/^.*-AP-/, 'AP-');
const apOpts = () => ({ clientsPerAp: AP.clientsPerAp, corridorSpacingM: AP.corridorSpacingM, stagger: AP.stagger, refine: AP.refine, rounds: AP.rounds });
const chOpts = () => ({ width5: CH.width5, dfs: CH.dfs, width6: CH.width6, share24: CH.share24 });
const chNow = () => { const k = `${mver}|${JSON.stringify(chOpts())}`; if (CH.c.k !== k) { const p = channelPlan(model, chOpts()); CH.c = { k, p, cmp: compareDesign(model, p, chOpts()) }; } return CH.c; };
// Planner channels for the heatmap (heatmap.js takes per-band overrides). Only where the planner's width is the width the heatmap models.
function chOverride() {
  if (CH.src !== 'planner') return null; const { p, k } = chNow(), mk = (key) => new Map(p.aps.map((a) => [a.id, a[key] ?? null])), ch = { '2.4': mk('ch24') }, notes = [];
  if (CH.width5 === RFS.width) ch['5'] = mk('ch5'); else notes.push(`5 GHz keeps the design's channels: the planner runs ${CH.width5} MHz, RF what-if ${RFS.width} MHz.`);
  if (CH.width6 === 40) ch['6'] = mk('ch6'); else notes.push(`6 GHz keeps the heatmap's own plan: the planner runs ${CH.width6} MHz, the heatmap models 40 MHz.`);
  return { ch, notes, key: `${k}|${RFS.width}` };
}
const tbl = (head, rows, cls = 'tbl') => el('table', { class: cls }, el('thead', {}, el('tr', {}, head.map((h) => el('th', {}, h)))), el('tbody', {}, rows.map((r) => el('tr', {}, r.map((c) => el('td', {}, c))))));
const desOn = () => !$('#pane-des').hidden;
// 3D ghosts: a dashed ring and a wire puck per proposed AP, a dashed label for new and moved ones, a dotted label on each AP the proposal removes
const ghosts = new THREE.Group(); ghosts.visible = false; scene.add(ghosts);
const RING = new THREE.BufferGeometry().setFromPoints(Array.from({ length: 49 }, (_, i) => new THREE.Vector3(Math.cos((i / 48) * Math.PI * 2) * 2.1, 0, Math.sin((i / 48) * Math.PI * 2) * 2.1))), PUCK = new THREE.CylinderGeometry(1.2, 1.2, 0.4, 16, 1, true);
function ghostsBuild() {
  for (const g of ghosts.children.slice()) { g.traverse((o) => o.material?.dispose?.()); ghosts.remove(g); }
  if (!AP.prop) return;
  for (const a of AP.prop.aps) {
    const st = AP.diff.status.get(a.id), c = st === 'kept' ? 0x5B5F6B : 0x0F6E8C, g = new THREE.Group(), ring = new THREE.Line(RING, new THREE.LineDashedMaterial({ color: c, dashSize: 0.5, gapSize: 0.35 }));
    ring.computeLineDistances(); g.add(ring, new THREE.Mesh(PUCK, new THREE.MeshBasicMaterial({ color: c, wireframe: true, transparent: true, opacity: 0.55 }))); g.userData.ghost = a; ghosts.add(g);
    if (st === 'added') { const l = new CSS2DObject(el('div', { class: 'ghl', 'data-st': st }, 'new')); l.userData = { ghost: a, lift: 1.6 }; ghosts.add(l); } // moved ones show as rings only: 20+ labels would bury the scene
  }
  for (const id of AP.diff.removed) { const d = D[id]; if (!d) continue; const l = new CSS2DObject(el('div', { class: 'ghl', 'data-st': 'removed' }, '× removed')); l.userData = { rm: d, lift: -1.4 }; ghosts.add(l); }
}
function apPick(id) {
  const a = AP.prop?.aps.find((x) => x.id === id); if (!a) return; AP.sel = id;
  if (state.mode === 'plan') { const i = FLOORS.findIndex((f) => f.campus === a.campus && f.building === a.building && f.floor === a.floor); if (i >= 0) { HM.fi = i; $('#hm-floor').value = i; } planRender(); }
  else { layoutDevices(); const g = ghosts.children.find((x) => x.userData.ghost === a && !x.userData.lift); if (g) focusAt(g.position); }
  if (desOn()) apRender();
}
function apPreview() {
  fixes?.clear();
  AP.msg = AP.refine ? 'Placing, then refining against the coverage grid…' : 'Placing…'; apRender(); $('#ap-prev').disabled = true;
  setTimeout(() => {
    try { const t = performance.now(); AP.prop = propose(model, apOpts(), RFS, HM.req.primary); AP.diff = diffDesign(model, AP.prop); AP.sel = null; AP.msg = `Preview ready (${Math.round(performance.now() - t)} ms). Dashed rings mark proposed APs in the Plan view (key 4) and the 3D scene; crosses mark APs the proposal removes. Nothing has changed yet.`; }
    catch (e) { AP.prop = AP.diff = null; AP.msg = `Placement failed: ${e.message}`; }
    $('#ap-prev').disabled = false; ghostsBuild(); layoutDevices(); apRender(); if (state.mode === 'plan') planRender();
  }, 20);
}
function apClear() { AP.prop = AP.diff = null; AP.sel = null; AP.msg = 'Preview cleared.'; ghostsBuild(); layoutDevices(); apRender(); if (state.mode === 'plan') planRender(); }
// Apply and undo swap the whole model object (undo stack, last 20 applies); afterModelChange recomputes rules, RF, heatmaps, rollout and the views
function commit(m, what) { AP.undo.push({ m: model, what }); if (AP.undo.length > 20) AP.undo.shift(); model = m; afterModelChange(); ztpReset(); }
const ruleLine = () => { const n = (s) => results.filter((r) => r.status === s).length; return `Rules: ${n('pass')} of ${results.filter((r) => r.status !== 'info').length} pass${n('fail') ? `, ${n('fail')} fail (${results.filter((r) => r.status === 'fail').map((r) => r.id).join(', ')})` : ''}${n('warn') ? `, ${n('warn')} warn` : ''}.`; };
function apApply() { if (!AP.prop) return; const d = AP.diff; commit(applyProposal(model, AP.prop), 'auto-place'); AP.msg = `Applied: ${d.prop} APs (${d.added.length} new, ${d.removed.length} removed, ${d.moved.length} moved). ${ruleLine()} RF, heatmaps and the rollout plan are recomputed.`; desRender(); }
function apUndo() { const u = AP.undo.pop(); if (!u) return; model = u.m; afterModelChange(); ztpReset(); AP.msg = `Undid ${u.what}.${AP.undo.length ? ` ${AP.undo.length} more to undo.` : ''} ${ruleLine()}`; CH.msg = ''; desRender(); }
function chApply() { const { p } = chNow(); commit(groupsFromPlan(model, p), 'reuse groups from the planner'); CH.msg = `Reuse groups now follow the planner's 5 GHz plan, one group per channel. ${ruleLine()} Undo apply reverts it.`; desRender(); }
function chSrc(v) { CH.src = v; $('#hm-chsrc').value = v; const s = $('#ch-src'); if (s) s.value = v; hmSchedule(); }
function chPick(a, b) {
  HM.hl = b ? [a, b] : [a]; select(a);
  if (state.mode === 'plan') { const d = D[a], i = FLOORS.findIndex((f) => f.campus === d.campus && f.building === d.building && f.floor === d.floor); if (i >= 0) { HM.fi = i; $('#hm-floor').value = i; } planRender(); } else focusOn(a);
}
function desBuild() {
  const row = (id, label, ctl) => el('label', { class: 'rfr', for: id }, el('span', {}, label), ctl, el('span'));
  const num = (o, k, id, label, min, max, step, cb) => row(id, label, el('input', { id, type: 'number', min, max, step, value: o[k], onchange: (e) => { const v = +e.target.value; if (e.target.value !== '' && v >= min && v <= max) { o[k] = v; cb?.(); } else e.target.value = o[k]; } }));
  const chk = (o, k, id, label, cb) => { const i = el('input', { id, type: 'checkbox', onchange: (e) => { o[k] = e.target.checked; cb?.(); } }); i.checked = !!o[k]; return row(id, label, i); };
  const sel = (o, k, id, label, opts, cb) => row(id, label, el('select', { id, onchange: (e) => { o[k] = typeof opts[0][0] === 'number' ? +e.target.value : e.target.value; cb?.(); } }, opts.map(([v, t]) => el('option', { value: v, ...(String(v) === String(o[k]) ? { selected: '' } : {}) }, t))));
  $('#apctl').replaceChildren(num(AP, 'clientsPerAp', 'ap-cpa', 'Clients per AP', 10, 200, 5), el('p', { class: 'note' }, `Default ${AUTO_DEFAULTS.clientsPerAp} clients per AP, the figure a published high-density guide recommends. Used for large rooms and outdoor areas. More access points help only while there are channels for them.`),
    num(AP, 'corridorSpacingM', 'ap-cor', 'Corridor AP spacing, m', 5, 60, 1), chk(AP, 'stagger', 'ap-stg', 'Stagger APs stacked between floors'), chk(AP, 'refine', 'ap-ref', 'Refine with coverage'), num(AP, 'rounds', 'ap-rnd', 'Refine rounds, at most', 1, 20, 1), el('p', { class: 'note', id: 'ap-refn' }));
  const b = (id, t, f, cls = 'act') => el('button', { type: 'button', class: cls, id, style: 'width:auto', onclick: f }, t);
  $('#apbtn').replaceChildren(b('ap-prev', 'Preview', apPreview, 'act primary'), b('ap-apply', 'Apply', apApply), b('ap-clear', 'Clear preview', apClear), b('ap-undo', 'Undo apply', apUndo), b('ap-reset', 'Reset to generated design', () => $('#reset').click()));
  const re = () => { chRender(); if (CH.src === 'planner') hmSchedule(); };
  $('#chctl').replaceChildren(sel(CH, 'width5', 'ch-w5', '5 GHz width', [[20, '20 MHz'], [40, '40 MHz']], re), model.dfs ? el('p', { class: 'note' }, 'This design is planned with DFS channels.') : chk(CH, 'dfs', 'ch-dfs', 'Allow DFS channels (5 GHz)', re), sel(CH, 'width6', 'ch-w6', '6 GHz width', [[20, '20 MHz'], [40, '40 MHz'], [80, '80 MHz']], re),
    sel(CH, 'share24', 'ch-24', 'APs with 2.4 GHz on', [[0.25, 'one in four'], [1 / 3, 'one in three'], [0.5, 'one in two'], [1, 'every AP']], re), sel(CH, 'src', 'ch-src', 'Plan view channels', [['design', 'Design (per group)'], ['planner', 'Planner (per AP)']], () => chSrc(CH.src)));
}
function apRender() {
  $('#ap-apply').disabled = $('#ap-clear').disabled = !AP.prop; const u = $('#ap-undo'); const last = AP.undo.at(-1); u.disabled = !last; u.textContent = last ? `Undo apply (${last.what})${AP.undo.length > 1 ? ` · ${AP.undo.length}` : ''}` : 'Undo apply';
  $('#ap-refn').textContent = `Refinement adds an AP at the largest hole where the 5 GHz primary signal is below ${HM.req.primary} dBm (the Plan view requirement), using the RF what-if's wall and floor loss; it stops when the holes total under 20 m². Uncalibrated.`; $('#apmsg').textContent = AP.msg;
  const box = $('#apres'); if (!AP.prop) { $('#apsum').textContent = ''; box.replaceChildren(el('p', { class: 'muted' }, 'Preview places APs on every floor of every building and draws them as dashed rings in the Plan view and the 3D scene, next to the current design. Nothing changes until Apply.')); return; }
  const P = AP.prop, d = AP.diff, S = P.summary, dv = (a, c) => (c - a ? `${c - a > 0 ? '+' : ''}${c - a}` : '±0'), sel = P.aps.find((a) => a.id === AP.sel), bn = (c, b) => model.campuses[c].buildings[b].name;
  $('#apsum').textContent = `${d.prop} proposed · ${d.cur} now`;
  box.replaceChildren(
    el('p', {}, `Proposed ${d.prop} APs against ${d.cur} now: ${d.added.length} new, ${d.removed.length} removed, ${d.moved.length} moved more than 2 m, ${d.kept} unchanged. ${S.groups} reuse groups (DSATUR on the RF engine's contention graph, as the reuse rule tests it).${S.refined ? ` Refinement added ${S.refined}.` : AP.refine ? ' Refinement found no hole of 20 m² or more.' : ''}${S.unassigned ? ` ${S.unassigned} AP(s) have no closet with room: marked unassigned, so the zero-touch rule will fail.` : ''}${S.overNames ? ' Over 99 APs: names leave the two-digit convention and the names rule will fail.' : ''}`),
    el('h4', {}, 'Per floor'), tbl(['Floor', 'Now', 'Proposed', 'Change'], d.floors.map((f) => [`${f.building}${f.floor} · ${bn(f.campus, f.building)}`, String(f.cur), String(f.prop), dv(f.cur, f.prop)])),
    el('h4', {}, 'Per room type'), tbl(['Room type', 'Now', 'Proposed', 'Change'], d.arch.map((a) => [a.arch, String(a.cur), String(a.prop), dv(a.cur, a.prop)])),
    el('h4', {}, 'Closets (nearest with free ports and PoE, run 90 m or less)'), tbl(['Access switch', 'APs', 'Limit'], S.closets.map((c) => [c.id, String(c.aps), `${c.max} (24 ports less 6 spare)`])),
    sel ? el('div', { class: 'find' }, el('h3', {}, `Selected: ${sel.id} (${STW[d.status.get(sel.id)]})`), el('dl', { class: 'kv' }, ...[['Where', `${bn(sel.campus, sel.building)}, floor ${sel.floor}, ${sel.room ?? 'no room'}`], ['Why', sel.why], ['Closet', sel.closet ? `${sel.closet} port ${sel.port}` : 'unassigned'], ['Group', sel.group], ['Position', `x ${sel.pos[0].toFixed(1)}, z ${sel.pos[2].toFixed(1)}, ${sel.pos[1].toFixed(1)} m up`]].flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]))) : '',
    el('details', { class: 'chc', ...(sel ? { open: '' } : {}) }, el('summary', {}, `Proposed APs and why (${P.aps.length})`), el('div', { class: 'apl' }, P.aps.map((a) => el('button', { type: 'button', 'aria-pressed': String(AP.sel === a.id), title: a.why, onclick: () => apPick(a.id) }, el('b', {}, sid(a.id)), el('span', {}, STW[d.status.get(a.id)]), el('span', {}, `${a.room ?? '-'}: ${a.why}`))))),
    d.removed.length ? el('p', { class: 'note' }, `Removed: ${d.removed.map(sid).join(', ')}.`) : '',
    P.skipped.length ? el('p', { class: 'note' }, `No AP by rule: ${P.skipped.map((s) => `${s.room} (${s.why.replace(/: no AP by rule$/, '')})`).join(', ')}.`) : '');
}
function chRender() {
  const { p, cmp } = chNow(), n = p.aps.length, BS = ['5', '6', '2.4'], on24 = p.aps.filter((a) => a.ch24 != null).length; $('#chmsg').textContent = CH.msg;
  const line = (b) => { const x = p.bands[b], k = x.conflicts.length; return `${b} GHz at ${x.width} MHz: ${x.used ?? 0} of ${x.poolSize ?? x.pool.length} channels used, ${k} same-channel pair${k === 1 ? '' : 's'} heard above ${CCA} dBm (${x.verticalConflicts ?? 0} between floors)${b === '2.4' ? `; on ${on24} of ${n} APs` : ''}${x.note ? `; ${x.note}` : ''}`; };
  $('#chsum').textContent = `${BS.reduce((x, b) => x + p.bands[b].conflicts.length, 0)} conflicts`;
  const ap = el('button', { type: 'button', class: 'act', id: 'ch-apply', onclick: chApply }, 'Use the planner\'s 5 GHz plan as reuse groups'); ap.disabled = cmp.samePartition;
  const zb = zigbeeText(p), df = dfsText(p);
  $('#chres').replaceChildren(el('ul', { class: 'chl' }, BS.map((b) => el('li', {}, line(b)))), df ? el('p', { class: 'note', id: 'ch-radar' }, `${df}${p.dfs.count ? ' The table shows the safe channel after "or".' : ''}`) : '', zb ? el('p', { class: 'note', id: 'ch-zigbee' }, zb) : '',
    el('div', { class: 'find' }, el('h3', {}, 'Planner (per AP) and design (per reuse group)'),
      el('p', { class: 'note' }, `RF what-if, the rules and the heatmaps use the design: ${cmp.groups} reuse groups, each given one 5 GHz channel by the RF engine (assignChannels), here ${cmp.designUsed} channels at ${CH.width5} MHz${usesDfs(CH, model) ? ' with DFS' : ''} and ${cmp.designConflicts} same-channel pairs. The planner gives every AP its own channel: ${cmp.plannerUsed} channels, ${cmp.plannerConflicts} pairs. ${cmp.samePartition ? 'Both group the APs the same way.' : `${cmp.differ} of ${n} APs get a different channel number, and the groupings differ.`}`),
      ap, el('p', { class: 'note' }, `One group per planner channel. Keeping the design's groups needs no action.${p.bands['5'].conflicts.length ? ` The planner left ${p.bands['5'].conflicts.length} same-channel pair(s) on 5 GHz; as groups the reuse rule will fail on them.` : ''} Undo apply reverts it.`)),
    ...BS.map((b) => { const cs = p.bands[b].conflicts; return el('details', { class: 'chc' }, el('summary', {}, `${b} GHz same-channel pairs: ${cs.length}`), cs.length ? el('div', { class: 'chx' }, cs.slice(0, 40).map((c) => el('button', { type: 'button', title: `Select ${c.a} and ${c.b}`, onclick: () => chPick(c.a, c.b) }, el('b', {}, `${sid(c.a)} and ${sid(c.b)}`), el('span', {}, `${c.dbm} dBm`), el('span', {}, c.sameFloor ? 'same floor' : 'across floors')))) : el('p', { class: 'muted' }, 'None above carrier sense.'), cs.length > 40 ? el('p', { class: 'note' }, `+${cs.length - 40} more`) : ''); }),
    ...planFloors(model, p).map((f) => el('div', {}, el('h4', {}, f.label), tbl(['AP', 'Room', '5', 'Design 5', '6', '2.4'], f.rows.map((r) => { const dc = cmp.design.get(r.id); return [el('button', { type: 'button', class: 'lnk', onclick: () => chPick(r.id) }, sid(r.id)), r.room ?? '-', r.dfs ? el('span', {}, String(r.ch5), el('br'), el('small', {}, r.dfs.safe == null ? 'no other' : `or ${r.dfs.safe}`)) : String(r.ch5 ?? '-'), dc === r.ch5 ? 'same' : String(dc ?? '-'), String(r.ch6 ?? '-'), r.ch24 == null ? 'off' : String(r.ch24)]; }), 'tbl mx cht'))),
    el('div', { class: 'dl' }, el('button', { type: 'button', class: 'act', id: 'ch-csv', style: 'width:auto', onclick: () => download('channel-plan.csv', planCsv(model, chNow().p), 'text/csv') }, 'Channel plan CSV'), ' ', el('button', { type: 'button', class: 'act', id: 'design-json', style: 'width:auto', title: 'The design as one file, for build-glasses.mjs (the read-only 3D glasses view)', onclick: () => download(`${(window.__PROJECT__?.name || 'design').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'design'}-design.json`, JSON.stringify({ name: window.__PROJECT__?.name || 'Design', model }), 'application/json') }, 'Design file (JSON)'), el('p', { class: 'note' }, 'The printed report keeps its 5 GHz channel summary (section 02); the per-AP plan is a CSV export only. Planner settings here do not change the RF tab.')));
}
function desRender() { apRender(); chRender(); }

// ---------- bill of materials: the pane, the reviewer's edits (per project, never the design), copy and CSV ----------
const BROWSER_LS = localStore();
const BOM_ID = window.__PROJECT__?.id ?? 'demo';
let staleTab = false; // another tab saved this project, its design or the edits beside it: nothing of it may be written from here any more
let modelRev = window.__PROJECT__ ? window.__PROJECT__.rev ?? null : undefined; // the design version this tab holds
const failedWrites = new Set();
let sideFail = null; // why the last write of BOM edits, calibration or survey did not reach browser storage
const guard = projectGuard(BROWSER_LS, BOM_ID, Object.values(SIDECARS)), mine = (k) => Object.values(SIDECARS).some((p) => k === p + BOM_ID);
let lost = false, leaving = false; // lost: an edit made here did not reach browser storage. leaving: the user has already said that is fine.
const unsaved = () => !leaving && (lost || !!sideFail);
// Asked before this page goes to the project list (projects-ui.js). Leaving any other way asks through the browser, below.
export function mayLeave() { if (unsaved() && !window.confirm('Your last changes are not saved, and leaving this design will lose them. Leave anyway?')) return false; leaving = true; return true; }
addEventListener('beforeunload', (e) => { if (unsaved()) { e.preventDefault(); e.returnValue = true; } });
const mayWrite = () => { if (!staleTab && !guard.ok(modelRev)) tabNotice(); if (staleTab) lost = true; return !staleTab; };
const LS = { getItem: (k) => BROWSER_LS.getItem(k), setItem: (k, v) => { if (!mine(k)) return BROWSER_LS.setItem(k, v); if (!mayWrite()) return;
  try { if (!BROWSER_LS.available) throw new Error('no storage'); BROWSER_LS.setItem(k, v); guard.wrote(); failedWrites.delete(k); if (!failedWrites.size) sideFail = null; } catch (e) { failedWrites.add(k); sideFail = 'browser storage is full or blocked, so the last edit is kept only until this page closes.'; throw e; } finally { overviewRender(); } },
  removeItem: (k) => { if (!mine(k)) BROWSER_LS.removeItem(k); else if (mayWrite()) { BROWSER_LS.removeItem(k); guard.wrote(); } }, get length() { return BROWSER_LS.length; }, key: (i) => BROWSER_LS.key(i) };
let bomEdits = readBomEdits(LS, BOM_ID);
const RF_SETTINGS_KEY = SIDECARS.rfSettings + BOM_ID;
try {
  const saved = readRfSettings(JSON.parse(LS.getItem(RF_SETTINGS_KEY)));
  if (saved) { RFP = saved.preset; Object.assign(RFS, saved.rf); Object.assign(HM, saved.plan); Object.assign(ROLL, saved.rollout); }
} catch { /* damaged settings remain available in a recovery backup */ }
const rfSnapshot = () => captureRfSettings(RFP, RFS, HM, ROLL);
let lastRfSnapshot = JSON.stringify(rfSnapshot());
function persistRfSettings() {
  const next = rfSnapshot(), text = JSON.stringify(next);
  if (text === lastRfSnapshot || !window.__PROJECT__) return;
  if (!validRfSettings(next)) { failedWrites.add(RF_SETTINGS_KEY); sideFail = 'RF settings contain an unsupported value and were not saved.'; saveRender(); overviewRender(); return; }
  try { LS.setItem(RF_SETTINGS_KEY, text); if (LS.getItem(RF_SETTINGS_KEY) === text) lastRfSnapshot = text; } catch { /* the guarded storage reports failure */ }
  saveRender();
}
let calSaved = readCalibration(LS, BOM_ID); if (calSaved) Object.assign(RFS, structuredClone(effectiveCalibration(calSaved, model, RFS))); // restore only a matching calibration
const OUTDOOR_KEY = `openplan.outdoorSurvey.${BOM_ID}`;
const OSM_MAP = createOutdoorMapSource({ id: 'osm-standard', name: 'OpenStreetMap standard tiles', urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: '© OpenStreetMap contributors', maxZoom: 19 });
const OSM_ATTRIBUTION = '© OpenStreetMap contributors';
let outdoorMapState = { requested: false, center: null, zoom: 17, source: null };
let mapFrame = 0;
const mapTiles = tileLoader({ confirm: confirmMe, make: () => el('img', { class: 'outdoor-api-tile', alt: '', draggable: 'false', 'aria-hidden': 'true' }) });
window.addEventListener('openplan-account-lock', () => {
  outdoorMapState.requested = false;
  const box = $('#outdoor-survey-map'); mapTiles.clear();
  if (box) { for (const img of box.querySelectorAll('img')) img.removeAttribute('src'); box.replaceChildren(); }
});
function readOutdoorView() {
  try { const v = JSON.parse(LS.getItem(OUTDOOR_KEY) || 'null'); if (!validOutdoorSurvey(v)) return null;
    return { ...v, loading: false, analysis: v.parsed?.readings ? analyzeOutdoorSurvey(model, v.parsed, RFS, { thresholdDbm: Number(v.thresholdDbm ?? -67) }) : null };
  } catch { return null; }
}
outdoorView = readOutdoorView();
function refreshOutdoorAnalysis(render = state.mode === 'survey') {
  if (!outdoorView?.parsed?.readings) return;
  outdoorView.analysis = analyzeOutdoorSurvey(model, outdoorView.parsed, RFS, { thresholdDbm: Number(outdoorView.thresholdDbm ?? -67) });
  if (render) outdoorSurveyRender();
}
const outdoorData = () => JSON.stringify({ parsed: outdoorView?.parsed, fileName: outdoorView?.fileName || '', georef: outdoorView?.georef || null, thresholdDbm: outdoorView?.thresholdDbm ?? -67, elevation: outdoorView?.elevation || null, sources: outdoorView?.sources || [] });
function outdoorPersist() {
  try { LS.setItem(OUTDOOR_KEY, outdoorData()); }
  catch { if (outdoorView) outdoorView.error = 'Survey is available for this session, but local browser storage is full or unavailable. Export the point data before closing.'; }
}
function outdoorSurveyRender() {
  const root = $('#outdoorSurveyWorkspace'); if (!root) return;
  root.innerHTML = outdoorSurveyHtml({ ...(outdoorView || {}), sampleName: sampleFor(model)?.name || '', mapUrl: outdoorMapState.requested ? 'loaded' : '', mapAttribution: outdoorMapState.requested ? OSM_ATTRIBUTION : '', dataSources: outdoorView?.sources || [], loading: outdoorView?.loading || false });
  if (outdoorMapState.requested) outdoorRenderMap();
}
const validGeo = (g) => g?.lat !== '' && g?.lat != null && g?.lon !== '' && g?.lon != null && Number.isFinite(Number(g.lat)) && Number(g.lat) >= -90 && Number(g.lat) <= 90 && Number.isFinite(Number(g.lon)) && Number(g.lon) >= -180 && Number(g.lon) <= 180;
const tileXY = (lat, lon, z) => { const n = 2 ** z, rad = lat * Math.PI / 180; return { x: (lon + 180) / 360 * n, y: (1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2 * n }; };
function outdoorRenderMap() {
  mapFrame ||= requestAnimationFrame(() => { mapFrame = 0; drawOutdoorMap(); }); // at most once a frame, so the map keeps up with the mouse
}
function drawOutdoorMap() {
  const box = $('#outdoor-survey-map'); if (!box || !outdoorMapState.requested) return;
  const readings = (outdoorView?.analysis?.samples || []).filter((s) => (outdoorView?.band == null || outdoorView.band === 'all' || s.band === outdoorView.band) && (outdoorView?.zone == null || outdoorView.zone === 'all' || s.zone === outdoorView.zone)), geo = outdoorView?.georef || {}, center = outdoorMapState.center || (validGeo(geo) ? { lat: Number(geo.lat), lon: Number(geo.lon) } : readings.find((s) => Number.isFinite(s.latitude) && Number.isFinite(s.longitude)));
  if (!center) return;
  const z = outdoorMapState.zoom, size = 256, rect = box.getBoundingClientRect(); if (!rect.width || !rect.height) return;
  const pixCenterTile = tileXY(center.lat, center.lon, z), cx = pixCenterTile.x * size, cy = pixCenterTile.y * size, w = rect.width, h = rect.height;
  const ox = cx - w / 2, oy = cy - h / 2, tx0 = Math.floor(ox / size), ty0 = Math.floor(oy / size), tx1 = Math.floor((ox + w) / size), ty1 = Math.floor((oy + h) / size), n = 2 ** z;
  box.replaceChildren();
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
    if (ty < 0 || ty >= n) continue; const wrappedX = ((tx % n) + n) % n, url = outdoorMapTileUrl(OSM_MAP, z, wrappedX, ty);
    const img = mapTiles.get(url); if (img) { img.style.cssText = `left:${tx * size - ox}px;top:${ty * size - oy}px`; box.append(img); }
  }
  mapTiles.load(); // images get their address only after the account is confirmed
  const world = (p) => { const q = tileXY(p.lat, p.lon, z); return { x: q.x * size - ox, y: q.y * size - oy }; };
  const coordForLocal = (x, y) => localMetersToLatLon({ lat: Number(geo.lat), lon: Number(geo.lon) }, x, y, Number(geo.bearingDeg || 0));
  const shown = readings.slice(0, 3000);
  for (const s of shown) {
    try { const p = Number.isFinite(s.latitude) && Number.isFinite(s.longitude) ? { lat: s.latitude, lon: s.longitude } : validGeo(geo) ? coordForLocal(s.x, s.y) : null; if (!p) continue;
      const q = world(p), c = s.rssi >= -67 ? '#1E7A46' : s.rssi >= -75 ? '#8A5A00' : '#B3261E';
      const b = el('button', { type: 'button', class: 'outdoor-map-marker', 'aria-label': `Survey row ${s.row}, ${s.band} gigahertz, measured ${s.rssi.toFixed(1)} dBm`, title: `Row ${s.row} · ${s.zone} · ${s.band} GHz · measured ${s.rssi.toFixed(1)} dBm · model ${s.predictedDbm.toFixed(1)} dBm`, style: `left:${q.x}px;top:${q.y}px;--marker:${c}` }, ''); box.append(b);
    } catch { /* a malformed optional coordinate does not block other points */ }
  }
  if (validGeo(geo)) for (const ap of model.devices.filter((d) => d.type === 'ap' && d.pos?.length >= 3)) {
    try { const p = coordForLocal(ap.pos[0], ap.pos[2]), q = world(p); box.append(el('span', { class: 'outdoor-map-ap', title: `Planned AP ${ap.id}`, 'aria-label': `Planned AP ${ap.id}`, style: `left:${q.x}px;top:${q.y}px` }, 'AP')); } catch { /* skip unmappable device */ }
  }
  const zoom = el('div', { class: 'outdoor-map-zoom', role: 'group', 'aria-label': 'Map zoom controls' },
    el('button', { type: 'button', 'aria-label': 'Zoom in', onclick: () => { outdoorMapState.zoom = Math.min(19, outdoorMapState.zoom + 1); outdoorRenderMap(); } }, '+'),
    el('button', { type: 'button', 'aria-label': 'Zoom out', onclick: () => { outdoorMapState.zoom = Math.max(13, outdoorMapState.zoom - 1); outdoorRenderMap(); } }, '−'));
  box.append(zoom);
  if (shown.length < readings.length) box.append(el('p', { class: 'outdoor-map-cap' }, `Map displays ${shown.length} of ${readings.length} points; the complete table and export remain available.`));
  if (!box.dataset.panning) {
    box.dataset.panning = '1'; let drag = null;
    box.addEventListener('pointerdown', (e) => { if (e.target.closest('button,.outdoor-map-zoom')) return; drag = { x: e.clientX, y: e.clientY, center: { ...(outdoorMapState.center || center) } }; box.setPointerCapture(e.pointerId); });
    box.addEventListener('pointermove', (e) => { if (!drag) return; const worldN = 2 ** outdoorMapState.zoom * size, px = tileXY(drag.center.lat, drag.center.lon, outdoorMapState.zoom).x * size - (e.clientX - drag.x), py = tileXY(drag.center.lat, drag.center.lon, outdoorMapState.zoom).y * size - (e.clientY - drag.y);
      const lon = px / worldN * 360 - 180, merc = Math.PI * (1 - 2 * py / worldN), lat = 180 / Math.PI * Math.atan(Math.sinh(merc)); outdoorMapState.center = { lat, lon }; outdoorRenderMap(); });
    box.addEventListener('pointerup', () => { drag = null; });
    box.addEventListener('wheel', (e) => { e.preventDefault(); outdoorMapState.zoom = Math.max(13, Math.min(19, outdoorMapState.zoom + (e.deltaY < 0 ? 1 : -1))); outdoorRenderMap(); }, { passive: false });
  }
}
function outdoorSurveyWire() {
  const root = $('#outdoorSurveyWorkspace'); if (!root) return;
  root.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (e.target.matches('[data-outdoor-file]') && file) {
      if (file.size > 8_000_000) { outdoorView = { error: 'CSV exceeds the 8 MB local import limit.' }; outdoorSurveyRender(); return; }
      file.text().then((text) => { try { const parsed = parseOutdoorSurveyCsv(text, model); outdoorView = { ...(outdoorView || {}), parsed, fileName: file.name, thresholdDbm: outdoorView?.thresholdDbm ?? -67, loading: false, error: null };
        outdoorView.analysis = analyzeOutdoorSurvey(model, parsed, RFS, { thresholdDbm: Number(outdoorView.thresholdDbm) }); outdoorPersist(); }
        catch (err) { outdoorView = { ...(outdoorView || {}), error: err.message, loading: false }; }
        outdoorSurveyRender(); });
      return;
    }
    const field = e.target.dataset.outdoorField; if (!field) return;
    outdoorView ||= { parsed: null, georef: {}, thresholdDbm: -67, sources: [] };
    if (['lat', 'lon', 'bearingDeg'].includes(field)) outdoorView.georef = { ...(outdoorView.georef || {}), [field]: e.target.value };
    else if (field === 'thresholdDbm') { const n = Number(e.target.value); if (Number.isFinite(n) && n >= -110 && n <= 0) { outdoorView.thresholdDbm = n; if (outdoorView.parsed) outdoorView.analysis = analyzeOutdoorSurvey(model, outdoorView.parsed, RFS, { thresholdDbm: n }); } }
    else if (field === 'band') outdoorView.band = e.target.value;
    else if (field === 'zone') outdoorView.zone = e.target.value;
    outdoorPersist(); outdoorSurveyRender();
  });
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-outdoor-act]'); if (!b) return;
    const act = b.dataset.outdoorAct;
    if (act === 'choose') { root.querySelector('[data-outdoor-file]')?.click(); return; }
    if (act === 'sample') {
      const sample = sampleFor(model); if (!sample) return;
      try { const parsed = parseOutdoorSurveyCsv(sample.csv, model); outdoorView = { ...(outdoorView || {}), parsed, fileName: `${sample.id}.csv (synthetic sample)`, thresholdDbm: outdoorView?.thresholdDbm ?? -67, loading: false, error: null };
        outdoorView.analysis = analyzeOutdoorSurvey(model, parsed, RFS, { thresholdDbm: Number(outdoorView.thresholdDbm) }); outdoorPersist(); }
      catch (err) { outdoorView = { ...(outdoorView || {}), error: err.message, loading: false }; }
      outdoorSurveyRender(); return;
    }
    if (act === 'template') { download('outdoor-survey-template.csv', OUTDOOR_SURVEY_TEMPLATE, 'text/csv'); return; }
    if (act === 'csv' && outdoorView?.parsed) {
      refreshOutdoorAnalysis(false);
      const sampleByRow = new Map((outdoorView.analysis?.samples || []).map((s) => [s.row, s]));
      const q = (x) => `"${String(x ?? '').replaceAll('"', '""')}"`, t = (x) => (/^[=+\-@\t\r]/.test(String(x ?? '')) ? `'${x}` : x), head = ['row','x_m','y_m','floor','band','rssi_dbm','ap','zone','predicted_dbm','error_db','status','reason'];
      const rows = outdoorView.parsed.readings.map((r) => { const s = sampleByRow.get(r.row); return [r.row,r.x,r.y,r.floor,r.band,r.rssi,t(r.ap),t(r.zone),s?.predictedDbm,s?.errorDb,s ? 'compared' : 'not_compared',t(outdoorView.analysis?.skipped?.find((x) => x.row === r.row)?.why || '')]; });
      for (const x of outdoorView.parsed.rejected || []) rows.push([x.row,'','','','','','','','','','rejected',t(x.why)]);
      download('outdoor-survey-points.csv', [head.map(q).join(','), ...rows.map((r) => r.map(q).join(','))].join('\r\n'), 'text/csv'); return;
    }
    if (act === 'report' && outdoorView?.analysis) { download('outdoor-survey-report.html', reportHtml(), 'text/html'); return; }
    if (act === 'map') {
      const g = outdoorView?.georef || {}, direct = outdoorView?.analysis?.samples?.find((s) => Number.isFinite(s.latitude) && Number.isFinite(s.longitude));
      if (!validGeo(g) && !direct) { outdoorView = { ...(outdoorView || {}), error: 'Enter a valid site latitude and longitude, or import readings that include latitude and longitude.' }; outdoorSurveyRender(); return; }
      outdoorView ||= { parsed: null, sources: [] }; outdoorView.error = null; outdoorView.loading = true; outdoorSurveyRender();
      outdoorMapState = { requested: true, center: validGeo(g) ? { lat: Number(g.lat), lon: Number(g.lon) } : { lat: direct.latitude, lon: direct.longitude }, zoom: 17, source: OSM_MAP };
      outdoorView.sources = [...(outdoorView.sources || []).filter((s) => s.id !== OSM_MAP.id), { id: OSM_MAP.id, name: OSM_MAP.name, attribution: OSM_MAP.attribution, retrievedAt: new Date().toISOString() }];
      outdoorPersist(); outdoorView.loading = false; outdoorSurveyRender(); return;
    }
    if (act === 'elevation') {
      const g = outdoorView?.georef || {}; if (!validGeo(g)) { outdoorView = { ...(outdoorView || {}), error: 'Enter a valid site latitude and longitude before requesting elevation.' }; outdoorSurveyRender(); return; }
      outdoorView ||= { georef: g, sources: [] }; outdoorView.loading = true; outdoorView.error = null; outdoorSurveyRender();
      try { outdoorView.elevation = await fetchOutdoorElevation(Number(g.lat), Number(g.lon), { fetchImpl: sendFetch }); outdoorView.sources = [...(outdoorView.sources || []).filter((s) => s.id !== 'usgs-3dep-epqs'), { id: 'usgs-3dep-epqs', name: 'USGS 3DEP Elevation Point Query Service', attribution: 'U.S. Geological Survey 3D Elevation Program', retrievedAt: outdoorView.elevation.retrievedAt }]; }
      catch (err) { outdoorView.error = err.message; }
      outdoorView.loading = false; outdoorPersist(); outdoorSurveyRender();
    }
  });
}
function bomRender() { // keeps keyboard focus on the same control after the pane is rebuilt
  const root = $('#bomview'), list = () => [...root.querySelectorAll('input, button:not([disabled])')], at = list().indexOf(document.activeElement);
  root.innerHTML = bomPaneHtml(model, bomEdits); if (at >= 0) list()[at]?.focus(); overviewRender();
}
function bomEdit(key, patch) {
  const prev = bomEdits.find((e) => e.key === key) ?? { key }, next = { ...prev, ...patch };
  if (!Number.isFinite(next.qty)) delete next.qty; if (!next.note) delete next.note; if (!next.hidden) delete next.hidden;
  bomEdits = bomEdits.filter((e) => e.key !== key).concat(Object.keys(next).length > 1 ? [next] : []);
  writeBomEdits(LS, BOM_ID, bomEdits); setTimeout(bomRender, 0); // after focus has moved, so Tab keeps its place
}
const bomApplied = () => applyBomEdits(buildBom(model), bomEdits);
function bomWire() {
  const root = $('#bomview');
  root.addEventListener('change', (e) => {
    const q = e.target.dataset.bomKey, nt = e.target.dataset.bomNote;
    if (q) { const v = e.target.value.trim(); bomEdit(q, { qty: v === '' ? undefined : Math.max(0, Math.round(Number(v))) }); }
    else if (nt) bomEdit(nt, { note: e.target.value.trim() });
  });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.bomHide) bomEdit(b.dataset.bomHide, { hidden: true });
    else if (b.dataset.bomShow) bomEdit(b.dataset.bomShow, { hidden: false });
    else if (b.dataset.bomDrop) { bomEdits = bomEdits.filter((x) => x.key !== b.dataset.bomDrop); writeBomEdits(LS, BOM_ID, bomEdits); setTimeout(bomRender, 0); }
    else if (b.dataset.bomAct === 'reset') { bomEdits = []; writeBomEdits(LS, BOM_ID, bomEdits); setTimeout(bomRender, 0); }
    else if (b.dataset.bomAct === 'csv') download(`bill-of-materials-${new Date().toISOString().slice(0, 10)}.csv`, bomToCsv(bomApplied(), { fingerprint: designFingerprint(model, reportInputs()), date: new Date().toISOString().slice(0, 10) }), 'text/csv');
    else if (b.dataset.bomAct === 'sheet') { // a new tab to print from; where the browser blocks it, the same page as a file
      const date = new Date().toISOString().slice(0, 10), html = cableSheetHtml(model, { projectName: window.__PROJECT__?.name || 'Design', date, fingerprint: designFingerprint(model, reportInputs()) });
      if (!window.open(URL.createObjectURL(new Blob([html], { type: 'text/html' })), '_blank')) download(`cabling-sheet-${date}.html`, html, 'text/html');
    }
    else if (b.dataset.bomAct === 'copy') {
      const done = (t) => { const old = b.textContent; b.textContent = t; setTimeout(() => { b.textContent = old; }, 1500); };
      (navigator.clipboard?.writeText(bomToTsv(bomApplied())) ?? Promise.reject()).then(() => done('Copied'), () => done('Copy failed'));
    }
  });
}
// ---------- calibration: readings in, fit, apply (kept per project; the design itself is untouched) ----------
const calBanner = (floor = FLOORS[HM.fi]) => calibrationViewLabel(RFS, floor, HM.band, HM.clientH);
let calView = {}, calRequest = 0;
function syncCalibration() {
  refreshSurvey();
  for (const key of CAL_KEYS) delete RFS[key];
  Object.assign(RFS, structuredClone(effectiveCalibration(calSaved, model, RFS)));
  if (calView.fitFingerprint && calView.fitFingerprint !== calibrationFingerprint(model, RFS)) {
    calView = { error: 'The design or RF settings changed after this fit. Choose the survey readings again.' };
    calRender();
  }
  $('#hmban').textContent = calBanner();
}
const SS = sessionStore();
function aiContext() { // what is sent: a digest of the open design, never the floor plan image. Coverage ignores the SSID view so it describes the whole design.
  const cov = FLOORS.map((f) => { const B = heatmap(model, RFS, f, { ...hmOpts(), report: rfNow(), bands: ['5'] }).bands['5'].stats.pct; return { label: f.label, primary: B.primary, all: B.all }; });
  return designContext({ model, rules: activeRules(), rf: rfNow().summary, rfRows: rfNow().rows, coverage: cov, bom: buildBom(model).totals, calibration: RFS.calInfo ? calibrationLabel(RFS) : '', scenario: presetLabel() });
}
function calRender() {
  const pane = $('#calview');
  pane.innerHTML = calibrationPaneHtml(RFS, calView);
  if (sideFail || lost) {
    const message = document.createElement('p');
    message.className = 'bw'; message.setAttribute('role','alert');
    message.textContent = 'Not saved. ' + (sideFail || 'Check the design in the other tab.');
    pane.prepend(message);
  }
}
function calRefresh() { syncCalibration(); calRender(); saveRender(); refreshChecks(); if (!$('#plan').hidden) planRender(); if (rfOn) rfUpdate(); else hmSchedule(); refreshOutdoorAnalysis(); overviewRender(); }
function calWire() {
  const root = $('#calview'), ban = $('#hmban'); if (ban) ban.textContent = calBanner();
  root.addEventListener('change', (e) => {
    const f = e.target.files?.[0]; if (!e.target.matches('[data-cal-file]') || !f) return;
    const request = ++calRequest, original = calibrationFingerprint(model,RFS);
    calView = {}; calRender();
    f.text().then((text) => {
      if (request !== calRequest) return;
      if (original !== calibrationFingerprint(model,RFS)) {
        calView = {error:'Design changed. Choose your readings again.'}; calRender(); return;
      }
      try { const { readings, rejected } = parseReadings(text, model), res = calibrate(model, readings, RFS); calView = { res, rejected, fileName: f.name, fitFingerprint: res.fitFingerprint ?? calibrationFingerprint(model, RFS) }; }
      catch (err) { calView = { error: err.message }; }
      calRender();
    }, () => {
      if (request === calRequest) { calView = {error:'Cannot read CSV. Choose the file again.'}; calRender(); }
    });
  });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cal-act]'); if (!b) return;
    if (b.dataset.calAct === 'choose') root.querySelector('[data-cal-file]').click();
    else if (b.dataset.calAct === 'template') download('survey-readings-template.csv', CSV_TEMPLATE, 'text/csv');
    else if (b.dataset.calAct === 'apply' && calView.res) {
      if (calView.fieldWalk && !calView.res.calibrated) return;
      if (calView.fitFingerprint !== calibrationFingerprint(model, RFS)) { syncCalibration(); return; }
      const applied = calPatch(applyCalibration({}, calView.res));
      if (!applied.calInfo) return;
      calSaved = { ...applied, calInfo: { ...applied.calInfo, fitFingerprint: calView.fitFingerprint } };
      writeCalibration(LS, BOM_ID, calSaved); calView = {}; calRefresh();
    }
    else if (b.dataset.calAct === 'reset') { for (const k of CAL_KEYS) delete RFS[k]; calSaved = null; writeCalibration(LS, BOM_ID, {}); calRefresh(); }
  });
}
// ---------- project save and the Overview pane ----------
// Each committed change autosaves the design into this project's own record. A drag in progress is a preview that never reaches the model, so it is never saved.
const STORAGE_OK = BROWSER_LS.available;
const RESET = window.__RESET_MODEL__ ?? BASE; // Reset returns to the generated baseline (or the bundled demo), not to the design as last opened
let saveState = null; // outcome of the last autosave this session: { ok, at } or { ok: false, msg }
function persistModel() {
  if (!mayWrite()) return;
  try {
    if (!STORAGE_OK) throw new Error('Browser storage is not available here, so this change is not saved. Allow site data for this page and reload.');
    const p = saveProjectModel(LS, BOM_ID, model, Date.now(), modelRev); if (modelRev !== undefined) modelRev = p.modelRev;
    saveState = { ok: true, at: p.updatedAt }; lost = false;
  } catch (e) { lost = true; saveState = { ok: false, msg: e.message }; if (e.code === 'stale') tabNotice(); }
}
// The same project is open in two tabs and the other one saved. Neither version is dropped: load the saved one, or keep this one as a copy.
function tabNotice() {
  if (staleTab) return;
  staleTab = true; saveState = { ok: false, msg: 'this project was changed in another tab.' }; overviewRender();
  const box = $('#tabnotice'), copy = () => {
    try {
      const all = readStore(LS), was = all.projects.find((p) => p.id === BOM_ID), now = Date.now(), name = `${was?.name ?? window.__PROJECT__.name} (from another tab)`;
      const p = { ...duplicateProject({ ...(was ?? { scenario: 'blank', floors: 1, baseline: window.__RESET_MODEL__ }), name, model }, now), name, demo: false, example: false };
      const outdoor = outdoorView?.parsed ? outdoorData() : null;
      const beside = [[SIDECARS.bomEdits, bomEdits.length ? JSON.stringify(bomEdits) : null], [SIDECARS.calibration, calSaved ? JSON.stringify(calSaved) : null], [SIDECARS.outdoorSurvey, outdoor], [SIDECARS.rfSettings, JSON.stringify(rfSnapshot())]].filter(([, v]) => v);
      try { for (const [k, v] of beside) BROWSER_LS.setItem(k + p.id, v); saveProjectForOpen(BROWSER_LS, all, p, { allowUnopened: true, tab: SS }); } // the project last: it is listed only once everything beside it is stored
      catch (error) {
        if (error.code === 'save-uncertain') throw error; // keep sidecars if the project record may have landed
        for (const [k] of beside) BROWSER_LS.removeItem(k + p.id);
        throw new Error('There is not enough browser storage for the copy, so it was not saved. This page still holds your version.');
      }
      lost = false; failedWrites.clear(); sideFail = null;
      if (getOpenId(BROWSER_LS, SS) === p.id) location.reload();
      else {
        box.querySelector('p').textContent = 'The copy and its edits are saved, but the browser could not open it automatically. Open it from All projects.';
        box.querySelectorAll('button')[1].disabled = true;
      }
    } catch (e) { box.querySelector('p').textContent = e.message; }
  };
  box.replaceChildren(el('p', {}, el('b', {}, 'This project was changed in another tab. '), 'Changes you make here are no longer saved.'),
    el('button', { type: 'button', class: 'pbtn', onclick: () => { leaving = true; location.reload(); } }, 'Load the other version'), el('button', { type: 'button', class: 'pbtn', onclick: copy }, 'Save this one as a copy'));
  box.hidden = false;
}
onOtherTab((key) => {
  if (modelRev === undefined || staleTab) return;
  if (((key === STORE_KEY || key === null) && isStale(LS, BOM_ID, modelRev)) || Object.values(SIDECARS).some((k) => key === k + BOM_ID)) tabNotice();
});
function saveStatus() {
  if (saveState && !saveState.ok) return saveState;
  if (sideFail) return { ok: false, msg: sideFail };
  if (saveState) return saveState;
  if (!STORAGE_OK) return { ok: false, msg: 'browser storage is not available here.' };
  const p = readStore(LS).projects.find((x) => x.id === BOM_ID);
  return p ? { ok: true, at: p.updatedAt } : { ok: false, msg: 'no project record for this design in browser storage.' };
}
const GO = { plan: () => { setMode('plan'); activateTab(null); }, report: () => $('#dlreport').focus() };
function overviewRender() {
  if ($('#pane-overview').hidden) return;
  const s = saveStatus(), cal = !!RFS.calInfo?.calibrated, next = nextAction({ model, results });
  const save = $('#ovsave'); save.dataset.ok = s.ok ? '1' : '0';
  save.textContent = s.ok ? `Saved in this browser${s.at ? ` · last change ${new Date(s.at).toLocaleString()}` : ''}` : `Not saved: ${s.msg}`;
  $('#ovnext').textContent = next.text;
  $('#ovstages').replaceChildren(...workflowStages({ model, results, calibrated: cal, bomEdits }).map((g) => el('li', { 'data-stage': g.id },
    el('b', {}, g.label), el('span', { class: 'st' }, g.status), el('span', { class: 'sm' }, g.summary),
    el('button', { type: 'button', class: 'act', 'data-go': g.action.go, style: 'width:auto' }, g.action.label))));
  $('#ovcal').textContent = RFS.calInfo?.stale ? calibrationLabel(RFS) : caveat(cal);
}

// ---------- fixes: a weak room or a failing check, answered with a change that was measured first (src/fixes.js, src/fix-ui.js) ----------
let fixes = null;
const fixesWire = () => { fixes = initFixes({
  bar: $('#fixbar'), getModel: () => model, getResults: () => results, commit, undo: apUndo, readout: (t) => { $('#readout').textContent = t; },
  settings: () => ({ rf: RFS, req: HM.req, band: HM.band, hm: hmOpts(), calibrated: !!RFS.calInfo?.calibrated }), look: () => LOOKS[theme()],
  show: ({ floorKey: k, layer } = {}) => { if (AP.prop) apClear(); if (k) { const i = FLOORS.findIndex((f) => f.key === k); if (i >= 0) { HM.fi = i; $('#hm-floor').value = i; } } if (layer && HM.layer !== layer) { HM.layer = layer; $('#hm-layer').value = layer; planKnobs(); } if (state.mode !== 'plan') setMode('plan'); else planRender(); },
}); };

// ---------- UI wiring ----------
// ---------- Ask: answers name actions; each one runs here, and a design change always goes through the fix bar and its Apply ----------
let agent = null;
const agentApi = {
  async apply(a) {
    if (!a || typeof a.type !== 'string') return { ok: false, message: 'Unknown action.' };
    switch (a.type) {
      case 'navigate': {
        const t = a.params?.tab;
        if (!t) return { ok: false, message: 'No pane named.' };
        activateTab(t);
        return { ok: true, message: `Opened ${DRAWERS[t] ?? t}.` };
      }
      case 'fix-room': { const f = await fixes.room(a.params); return !f ? { ok: true, message: 'Stopped.' } : f.options.length ? { ok: true, by: 'agent', message: `${f.options[Math.max(0, f.best)].changes.join('. ')}. ${roomFixText(f, f.options[Math.max(0, f.best)], !!rfForModel(f.options[Math.max(0, f.best)].model, RFS).calInfo?.calibrated)[0]} It is on the plan now; Apply keeps it.` } : { ok: false, message: f.why }; }
      case 'fix-check': { const f = await fixes.rule(a.params.id); return !f ? { ok: true, message: 'Stopped.' } : f.option ? { ok: true, by: 'agent', message: `${f.option.changes.length} ${f.option.changes.length === 1 ? 'change' : 'changes'} worked out. ${ruleFixText(f)[0]} The list is above the plan; Apply keeps it.` } : { ok: false, message: f.why }; }
      case 'why-room': agent.ask(`Why is ${a.params.name} weak, floor ${a.params.floor}, building ${a.params.building}?`); return { ok: true, silent: true };
      case 'add-ap': case 'show-changes': {
        const o = { results, rf: RFS, req: HM.req, band: HM.band, hm: hmOpts(), calibrated: !!RFS.calInfo?.calibrated };
        try { const p = a.type === 'add-ap' ? addApProposal(model, a.params, o) : changesProposal(model, a.params.actions, o); fixes.propose(p); return { ok: true, by: 'agent', message: `${p.lines.join(' ')} It is on the plan now; Apply keeps it.`.trim() }; }
        catch (e) { return { ok: false, message: `That cannot be done: ${e.message}.` }; }
      }
      case 'set-requirement': HM.req[a.params.key] = a.params.value; fixes?.stale(); persistRfSettings(); planKnobs(); hmSchedule(); scheduleChecks(); return { ok: true, message: 'The requirement is changed on the plan. It is a view setting, not a design change.' };
      case 'preview-placement': apPreview(); activateTab('des'); return { ok: true, message: 'Preview running. Nothing has changed until you apply it.' };
      case 'apply-placement': {
        if (!AP.prop) return { ok: false, message: 'Preview an auto-placement first, then apply it.' };
        apApply(); return { ok: true, message: AP.msg };
      }
      case 'undo': {
        if (!AP.undo.length) return { ok: false, message: 'Nothing to undo in this session.' };
        apUndo(); return { ok: true, message: AP.msg };
      }
      case 'export-report': $('#dlreport')?.click(); return { ok: true, message: 'Report export started.' };
      case 'repair-model': {
        const fix = a.params?.fix;
        try { commit(repairModel(model, fix), `self-heal: ${fix}`); return { ok: true, message: `Repaired: ${fix}. ${ruleLine()}` }; }
        catch (e) { return { ok: false, message: `Repair failed: ${e.message}` }; }
      }
      case 'withdraw-calibration': {
        if (!RFS.calInfo) return { ok: false, message: 'There is no calibration to withdraw.' };
        calSaved = { ...calSaved, calInfo: { ...RFS.calInfo, calibrated: false, withdrawn: true } };
        writeCalibration(LS, BOM_ID, calSaved);
        calRefresh(); hmSchedule();
        return { ok: true, message: 'The word “calibrated” is withdrawn until an instrument is recorded. The fit parameters are kept.' };
      }
      default: return { ok: false, message: `The action “${a.type}” is not available in this workspace.` };
    }
  },
};

const DRAWERS = { agent: 'Ask', overview: 'Overview', flr: 'Floor plan', cov: 'Coverage', des: 'Access points', rf: 'RF what-if', chk: 'Checks', cfg: 'Config and policy', ztp: 'Zero-touch rollout', layers: 'Layers and devices', bom: 'Report and materials', cal: 'Calibrate', demo: 'Fault demo', ref: 'Settings reference', help: 'Keyboard' };
function activateTab(n) { // one drawer at a time from the rail; 'insp' asks for the inspector instead; null closes the drawer
  if (n === 'insp') { $('#inspector').hidden = !state.sel; return; }
  const full = n ?? (!$('#reportview').hidden ? 'bom' : !$('#rollview').hidden ? 'ztp' : null); // closing the drawer leaves the report or flowchart it covered
  const was = rfOn; rfOn = n === 'rf'; if (rfOn) rfBuild(); else if (was) { clearRfBadges(); refreshChecks(); } if (n === 'des') desRender(); if (n === 'bom') bomRender(); if (n === 'cal') calRender(); if (n === 'demo') faultsRender();
  document.querySelectorAll('#rail button[data-t],header button[data-t]').forEach((t) => { t.setAttribute('aria-pressed', t.dataset.t === (full === 'ztp' ? 'bom' : full)); if (t.dataset.t === n && t.closest('#more')) $('#more').open = true; }); document.querySelectorAll('#drawer .pane').forEach((p) => (p.hidden = p.dataset.t !== n));
  $('#drawer').hidden = !n; $('#drawer').dataset.tab = n || ''; $('#dtitle').textContent = DRAWERS[n] || ''; if (n === 'overview') overviewRender(); if (n === 'cov') floorResults(); if (n === 'flr') floorList(); reportShow(full === 'bom'); rollShow(full === 'ztp'); $('#dtabs').hidden = n !== 'bom' && n !== 'ztp'; $('#dtabs').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.d === n)); // after the pane is shown
  if (n === 'agent') requestAnimationFrame(() => agent?.focus());
}
const VKEY = { t: 'top', f: 'front', b: 'back', l: 'left', r: 'right', i: 'iso' };
function onKey(e) {
  if (isUndoKey(e) && !MV && $('#projects').hidden) { e.preventDefault(); if (!$('#hundo').disabled) { $('#hundo').click(); $('#readout').textContent = AP.msg; } return; }
  if (e.target.matches('input,select,textarea') || e.metaKey || e.ctrlKey || e.altKey) return; const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (k === 'Escape' && MV) { mvCancel(); return; }
  if (k === 'Escape' && HM.add) { HM.add = ''; $('#hm-add').value = ''; $('#readout').textContent = 'Placement cancelled.'; return; }
  if (state.mode === 'plan' && (k === 'Delete' || k === 'Backspace') && removeSel()) { e.preventDefault(); return; }
  if (state.mode === 'plan' && k.startsWith('Arrow') && apNudge(k, e.shiftKey)) { e.preventDefault(); return; }
  if (k === '1') setMode('physical'); if (k === '2') setMode('logical'); if (k === '3') activateTab('ztp'); if (k === '4') setMode('plan'); if (k === 'Escape') { if (!state.sel && !$('#drawer').hidden) activateTab(null); HM.hl = null; select(null); if (state.mode === 'plan') planRender(); }
  if (paused()) return; // camera keys only move the 3D view
  if (VKEY[k]) view(VIEWS[VKEY[k]]); if (k === '0') fit();
  if (k.startsWith('Arrow') && (e.target === document.body || stage.contains(e.target))) { e.preventDefault(); orbit(k); } // panels keep their own arrow keys (tabs, page scroll)
}
function init() {
  if (BASE.meta) { document.title = BASE.meta.title; $('h1').textContent = BASE.meta.title; }
  { const tall = Math.max(...Object.values(model.campuses).flatMap((c) => Object.values(c.buildings).map((b) => b.floors ?? 1)), 1) > 1; state.explode = tall && !outdoors() ? 6 : 0; state.level = tall ? 0 : 1; $('#explode').value = state.explode; } // a tall building opens whole, a single storey opened up; without generated walls the floors stand apart
  fixesWire(); buildFloors(); buildDevices(); buildLinks(); buildAxes(); buildGizmo(); layoutDevices(); lobeRender(); harmRender(); refreshChecks(); buildPolicy(); facts(); desBuild();
  document.querySelectorAll('#modes button').forEach((b) => (b.onclick = () => setMode(b.dataset.m)));
  document.querySelectorAll('#rail button[data-t],header button[data-t]').forEach((b) => (b.onclick = () => { // a step stays open when clicked again; a tool closes
    const t = b.dataset.t, on = b.getAttribute('aria-pressed') === 'true'; activateTab(on && !b.dataset.step ? null : t);
  }));
  $('#hundo').onclick = apUndo; $('#rvprint').onclick = () => $('#rvframe').contentWindow.print(); $('#rvsave').onclick = () => $('#dlreport').click(); $('#flrimport').onclick = () => { if (!mayLeave()) return; $('#pback').click(); $('#pimport').click(); };
  $('#rail').addEventListener('keydown', (e) => { const bs = [...document.querySelectorAll('#rail button')].filter((b) => b.offsetParent), i = bs.indexOf(e.target), j = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: bs.length - 1 }[e.key]; if (i < 0 || j == null) return; e.preventDefault(); bs[(j + bs.length) % bs.length].focus(); });
  $('#dclose').onclick = () => activateTab(null); $('#iclose').onclick = () => { HM.hl = null; select(null); if (state.mode === 'plan') planRender(); };
  $('#chip').onclick = () => activateTab('chk'); $('#chip').onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activateTab('chk'); } };
  document.querySelectorAll('#views button').forEach((b) => (b.onclick = () => (b.dataset.v === 'fit' ? fit() : view(VIEWS[b.dataset.v]))));
  $('#axes').onchange = (e) => { state.axes = e.target.checked; layoutDevices(); };
  $('#explode').oninput = (e) => { state.explode = +e.target.value; layoutDevices(); };
  $('#cells').onchange = (e) => { state.cells = e.target.checked; meshes.forEach((m) => m.children.forEach((c) => c.userData.cell && (c.visible = state.cells))); };
  $('#cables').onchange = (e) => { state.cables = e.target.checked; updateLinks(); };
  $('#chan').onchange = (e) => { state.chan = e.target.checked; for (const m of meshes.values()) dotPaint(m); };
  $('#drape').onchange = (e) => { HM.drape = e.target.checked; if (HM.drape && hasShell && !state.level && !state.explode) setLevel(1); drapeRender(); }; $('#air').onchange = (e) => { HM.air = e.target.checked; if (HM.air && hasShell && !state.level && !state.explode) setLevel(1); airRender(); }; $('#lobe').onchange = (e) => { HM.lobe = e.target.checked; lobeRender(); }; $('#harm').onchange = (e) => { HM.harm = e.target.checked; if (HM.harm && hasShell && !state.level && !state.explode) setLevel(1); harmRender(); }; planBuild();
  const sel = $('#devsel'); buildDevSel(); sel.onchange = () => { select(sel.value); if (sel.value) focusOn(sel.value); };
  $('#copy').onclick = () => navigator.clipboard?.writeText($('#cfg').textContent).then(() => ($('#copy').textContent = 'Copied'), () => {}).finally(() => setTimeout(() => ($('#copy').textContent = 'Copy JSON'), 1200));
  $('#dlcfg').onclick = () => download('campus-device-configs.json', JSON.stringify(model.devices.filter((d) => d.ztp).map((d) => d.ztp), null, 2), 'application/json');
  $('#dlcsv').onclick = () => download('onboarding.csv', onboardingCsv(model), 'text/csv');
  for (const [k, f] of Object.entries(FAULTS)) $('#faults').append(el('button', { type: 'button', class: 'fault', 'data-fault': k, onclick: () => { const m = withFault(model, k); if (m) commit(m, `the fault “${f.label}”`); } }, f.label));
  $('#reset').onclick = () => { commit(structuredClone(RESET), 'the reset'); AP.msg = `${window.__RESET_MODEL__ ? 'Reset to the generated design.' : 'Reset to the design as first opened.'} Undo brings your changes back.`; CH.msg = ''; if (desOn()) desRender(); };
  $('#ovstages').addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (!b) return; if (GO[b.dataset.go]) GO[b.dataset.go](); else activateTab(b.dataset.go); });
  document.querySelectorAll('#dtabs button').forEach((b) => (b.onclick = () => activateTab(b.dataset.d))); new ResizeObserver(rollDraw).observe($('#rollview')); $('#push').onclick = $('#pushany').onclick = ztpRun; rollRender(); $('#dlmanifest').onclick = backupManifest; $('#ztpreset').onclick = ztpReset;
  $('#dlreport').onclick = () => download('design-report.html', reportHtml(), 'text/html');
  agent = initAgent({
    getState: () => ({ model, results, rf: RFS, bomEdits, undoDepth: AP.undo.length, projects: readStore(LS).projects }),
    getContext: () => ({ model, results, rf: RFS, req: HM.req, band: HM.band, calibrated: !!RFS.calInfo?.calibrated, view: (f) => hmGet(f, HM.band), digest: aiContext }),
    api: agentApi, storage: LS, session: SS, download, confirmMe, sendFetch, user: account().user,
  });
  initReference({ go: (t) => activateTab(t) });
  initRadio();
  addEventListener('keydown', onKey);
  select(null); resize(); new ResizeObserver(() => { resize(); topoRender(); }).observe(stage); view(physDir(), biggestCampus()); tween.to.dur = 0.01; setMode('plan'); saveRender();
  const want = SS.getItem('openplan.step'); SS.removeItem('openplan.step'); // the step chosen on the project card
  if (want === '3d') setMode('physical'); else if (['flr', 'des', 'cov', 'chk', 'bom'].includes(want)) activateTab(want); else if (innerWidth > 1100 || innerWidth <= 760) activateTab(model.devices.some((d) => d.type === 'ap') ? 'cov' : 'des'); // engineering tool: the plan is the default workspace
  stage.addEventListener('pointermove', (e) => pick(e, false)); stage.addEventListener('click', (e) => pick(e, true));
}
function afterModelChange() {
  mver++; D = devById(); FLOORS = floorsOf(model); AP.prop = AP.diff = AP.sel = HM.hl = null; fixes?.stale(); ghostsBuild(); // a preview is stale once the design changes
  syncCalibration();
  refreshOutdoorAnalysis();
  buildDevices(); buildLinks();
  if (model.import?.drawing) { bare = paused(); if (!bare) buildDecor(); }
  layoutDevices(); refreshChecks(); buildPolicy(); paintStates(); select(state.sel && D[state.sel] ? state.sel : null); buildDevSel(); facts(); rollRender(); topoRender(); if (rfOn) rfUpdate(); else hmSchedule(); if (desOn()) desRender();
  persistModel(); overviewRender(); saveRender(); if (!$('#pane-demo').hidden) faultsRender();
}
// Only while its pane is open: each fault is tried on a copy of the design.
function faultsRender() { for (const b of document.querySelectorAll('#faults [data-fault]')) { const on = !!withFault(model, b.dataset.fault); b.disabled = !on; b.title = on ? '' : 'Does not apply to this design, or is already in it'; } }
function facts() { const nc = Object.keys(model.campuses).length, nb = Object.values(model.campuses).reduce((n, c) => n + Object.keys(c.buildings).length, 0); $('#facts').textContent = `${model.devices.filter((d) => d.type === 'ap').length} APs · ${model.devices.filter((d) => d.type === 'access-switch').length} access switches · ${nb} ${nb === 1 ? 'building' : 'buildings'} · ${nc} ${nc === 1 ? 'campus' : 'campuses'} · ${model.ssids.length} SSIDs`; }
function buildDevSel() { // device ids change when auto-place is applied, so the list is rebuilt with the model
  const sel = $('#devsel'); sel.replaceChildren(el('option', { value: '' }, 'Choose a device…'));
  for (const t of ['firewall', 'core-switch', 'access-switch', 'ap', 'pdu', 'gateway']) { const g = el('optgroup', { label: t }); model.devices.filter((d) => d.type === t).forEach((d) => g.append(el('option', { value: d.id }, d.id))); sel.append(g); }
  sel.value = state.sel && D[state.sel] ? state.sel : '';
}
const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
function pick(e, click) {
  if (e.target.closest?.('#gizmo,#views,#floors,#chip,#plan,#topo')) { $('#tip').hidden = true; return; } // overlay controls sit above the scene
  const r = stage.getBoundingClientRect(); ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ptr, camera);
  const hit = ray.intersectObjects([...[...meshes.values()].filter((m) => m.visible), ...(ghosts.visible ? ghosts.children.filter((g) => g.isGroup) : [])], true)[0]; let ho = hit?.object; while (ho && !ho.userData.id && !ho.userData.ghost) ho = ho.parent; const id = ho?.userData.id, gh = ho?.userData.ghost;
  stage.style.cursor = id || gh ? 'pointer' : 'grab'; const tip = $('#tip');
  if (id || gh) { tip.hidden = false; tip.textContent = gh ? `${gh.id} proposed (${STW[AP.diff.status.get(gh.id)]}): ${gh.why}` : id; tip.style.left = e.clientX - r.left + 14 + 'px'; tip.style.top = e.clientY - r.top + 10 + 'px'; } else tip.hidden = true;
  if (click) { if (gh) { apPick(gh.id); activateTab('des'); } else if (id) select(id); }
}
function resize() { const w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return; renderer.setSize(w, h); labels.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); wake(); } // driven by a ResizeObserver on #stage

let shade = null; const eye = new THREE.Vector3(1e6, 0, 0); let eyeKids = null, lastT = performance.now(); let lastEx = -1;
function frame() {
  requestAnimationFrame(frame); const nowT = performance.now(); const dt = Math.min(0.05, (nowT - lastT) / 1000); lastT = nowT;
  const t = tween.to; if (t) { // orbit in spherical coordinates around the moving target, so opposite views swing round instead of passing through the site
    t.t = Math.min(1, t.t + dt / t.dur); const e = ease(t.t); controls.target.lerpVectors(t.from.target, t.target, e);
    if (!t.s0) { t.s0 = new THREE.Spherical().setFromVector3(t.from.pos.clone().sub(t.from.target)); t.s1 = new THREE.Spherical().setFromVector3(t.pos.clone().sub(t.target)); const dth = t.s1.theta - t.s0.theta; t.s1.theta = t.s0.theta + dth - 2 * Math.PI * Math.round(dth / (2 * Math.PI)); }
    sph.set(t.s0.radius + (t.s1.radius - t.s0.radius) * e, t.s0.phi + (t.s1.phi - t.s0.phi) * e, t.s0.theta + (t.s1.theta - t.s0.theta) * e); camera.position.setFromSpherical(sph).add(controls.target); if (t.t >= 1) tween.to = null; }
  if (state.explode !== lastEx || Object.keys(flash).length) { layoutDevices(); lastEx = state.explode; }
  if (paused()) { draw.frames = 3; return; }
  controls.update(); camera.updateMatrix(); if (!draw.was.equals(camera.matrix)) { draw.was.copy(camera.matrix); wake(2); }
  if (draw.frames > 0 || nowT - draw.last > 2000) { draw.frames--; if (eye.distanceToSquared(camera.position) > 9 || eyeKids !== decor.children[0]) { eye.copy(camera.position); eyeKids = decor.children[0]; if (detailFor(decor.children, eye, software ? 1e5 : undefined)) renderer.shadowMap.needsUpdate = true; } drawDots(); renderer.render(scene, camera); if (!software && !HM.drape && !HM.air && !HM.harm && outdoors()) (shade ??= contactShade(renderer, scene, camera))(); labels.render(scene, camera); gizmo(); draw.last = performance.now(); }
}
const sph = new THREE.Spherical();
onTheme(() => {
  scene.background.set(SC().bg); scene.fog.color.set(SC().bg); groundPaint(); gridBuild(); scenery(); layoutDevices(); paintStates();
  if (state.mode === 'plan') planRender(); if (HM.drape) drapeRender(); if (HM.air) airRender(); lobeRender(); harmRender(); wake();
});
init(); bomWire(); calWire();
mountSurvey({root: $('#calview'), getModel: () => model, getRF: () => RFS,
  onFit: view => { ++calRequest; calView = view; calRender(); }});
mountWalls({getModel: () => model, commit, survey: () => activateTab('cal')});
outdoorSurveyWire(); frame();
window.__campus = { get model() { return model; }, get fixes() { return fixes; }, setMode, select, runRules: activeRules, state, camera, controls, view, rf: RFS, applyPreset, hm: HM, reportHtml, planRender, get planView() { return planView; },
  autoplace: { get prop() { return AP.prop; }, get diff() { return AP.diff; }, get undoable() { return AP.undo.length > 0; }, opts: AP, preview: apPreview, apply: apApply, undo: apUndo, clear: apClear }, channels: { plan: () => chNow().p, compare: () => chNow().cmp, csv: () => planCsv(model, chNow().p), opts: CH, src: chSrc } };
