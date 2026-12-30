// Reference grid for the Rust RF kernel, computed by Openplan's existing predictor (engine/src/rf.mjs pathGeometry + pathLossDb).
// Deterministic code, no judgment: scene in, grid out. The kernel's parity test and `openplan-rf parity` read the result.
//
//   node tools/openplan-reference.mjs                                 rewrite fixtures/openplan-reference.json
//   node tools/openplan-reference.mjs --check                         exit 1 if the committed file is stale
//   node tools/openplan-reference.mjs --scene <in.json> --out <ref>   any other scene (generated ones: tools/parity-sweep.sh)
//   node tools/openplan-reference.mjs --paths 3d                      rewrite fixtures/openplan-reference-3d.json (Openplan RF 3D paths)
//
// What the conversion does, and why the comparison is fair:
//   * the scene's [x, y] plan point at height z becomes the explorer's pos [x, z, y];
//   * a wall becomes wall segments with db5 = the scene material's 5.5 GHz loss and the matching ITU-R P.2040 material, so the
//     explorer does its own per-band scaling; an open doorway becomes a gap, a door leaf becomes a segment of the leaf material;
//   * the explorer has no opening heights, so the kernel is compared with plan-view openings; cross-floor APs are written too but
//     are not a parity case (the explorer splits the plan path at its midpoint and charges a flat loss per floor);
//   * with --paths 3d the explorer splits the 3D ray at each slab instead (engine/src/rf.mjs floorSpans), with the scene's floor
//     elevations as model.levels, so cross-floor APs become a parity case too (tests/parity.rs, cross_floor_3d_paths_match).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { attachWalls, pathGeometry, pathLossDb, wallBandScale, DEFAULT_RF } from '../../src/rf.mjs';
import { FSPL1 } from '../../src/calibrate.mjs';
import { P2040 } from '../../src/materials.mjs';

export const SCENE_PATH = fileURLToPath(new URL('../fixtures/five-ap-synthetic.scene.json', import.meta.url));
export const REFERENCE_PATH = fileURLToPath(new URL('../fixtures/openplan-reference.json', import.meta.url));
export const REFERENCE_3D_PATH = fileURLToPath(new URL('../fixtures/openplan-reference-3d.json', import.meta.url));
export const BAND_MHZ = { '2.4': 2440, '5': 5500, '6': 6500 }; // engine/src/rf.mjs BAND_GHZ (not exported); checked against wallBandScale below
const EXPONENT = 3; // engine/src/rf.mjs plOf: s.pathN?.[band] ?? 3
const DECIMALS = 4;
const RX = { floor: 1, height_m: 1 }, CELL = 1;

function toModel(scene) {
  const walls = [];
  const lerp = (w, s, len) => [w.a[0] + ((w.b[0] - w.a[0]) * s) / len, w.a[1] + ((w.b[1] - w.a[1]) * s) / len];
  for (const w of scene.walls) {
    const len = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
    const seg = (s0, s1, material) => { if (s1 - s0 > 1e-9) walls.push({ floor: w.floor, a: lerp(w, s0, len), b: lerp(w, s1, len), material: scene.materials[material].openplan_material, db5: scene.materials[material].loss_db_ref }); };
    let at = 0;
    for (const o of [...(w.openings ?? [])].sort((p, q) => p.from_m - q.from_m)) {
      seg(at, o.from_m, w.material);
      if (o.material != null) seg(o.from_m, o.to_m, o.material);
      at = o.to_m;
    }
    seg(at, len, w.material);
  }
  return { rooms: [], walls, levels: scene.floors.map((f) => ({ floor: f.id, elevation_m: f.elevation_m })) };
}

function check(scene) {
  for (const [band, mhz] of Object.entries(BAND_MHZ)) {
    const want = (mhz / 5500) ** P2040.plasterboard.d;
    if (Math.abs(wallBandScale(band, 'plasterboard') - want) > 1e-12) throw new Error(`explorer band frequency for ${band} is no longer ${mhz} MHz; update BAND_MHZ here and OPENPLAN_BAND_MHZ in src/model.rs`);
  }
  const used = new Set(scene.walls.flatMap((w) => [w.material, ...(w.openings ?? []).map((o) => o.material).filter((m) => m != null)]));
  for (const id of used) {
    const m = scene.materials[id], p = P2040[m?.openplan_material];
    if (!m || !p) throw new Error(`material ${id}: needs an openplan_material that is a P.2040 key`);
    if (m.ref_mhz !== 5500 || m.freq_exponent !== p.d) throw new Error(`material ${id}: ref_mhz must be 5500 and freq_exponent must equal P2040.${m.openplan_material}.d (${p.d}) for a like-for-like comparison`);
  }
  const slabDb = new Set(scene.slabs.map((s) => scene.materials[s.material].loss_db_ref));
  if (slabDb.size > 1 || scene.slabs.some((s) => scene.materials[s.material].freq_exponent)) throw new Error('the explorer has one frequency-flat floor loss; the scene needs one slab figure');
  return slabDb.size ? [...slabDb][0] : 0; // one floor: no slab is ever crossed
}

export function buildReference(scene, { paths = 'plan' } = {}) {
  const floorDb = check(scene), model = toModel(scene);
  attachWalls(model);
  const s = { ...DEFAULT_RF, floorDb, paths }, elev = Object.fromEntries(scene.floors.map((f) => [f.id, f.elevation_m]));
  const { x0, y0, x1, y1 } = scene.bounds, nx = Math.max(1, Math.ceil((x1 - x0) / CELL - 1e-9)), ny = Math.max(1, Math.ceil((y1 - y0) / CELL - 1e-9));
  const round = (v) => Math.round(v * 10 ** DECIMALS) / 10 ** DECIMALS;
  const bands = Object.entries(BAND_MHZ).map(([band, mhz]) => ({
    band, frequency_mhz: mhz, l0_db: FSPL1[band], exponent: EXPONENT,
    aps: scene.aps.map((ap) => {
      const tx = { pos: [ap.pos[0], elev[ap.floor] + ap.height_m, ap.pos[1]], floor: ap.floor }, eirp = ap.tx_dbm[band] + ap.gain_dbi[band], rssi = [];
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const pt = { pos: [x0 + (i + 0.5) * CELL, elev[RX.floor] + RX.height_m, y0 + (j + 0.5) * CELL], floor: RX.floor };
        rssi.push(round(eirp - pathLossDb(pathGeometry(pt, tx, model.rooms, paths), band, s)));
      }
      return { id: ap.id, same_floor: ap.floor === RX.floor, rssi_dbm: rssi };
    }),
  }));
  return {
    schema: 'openplan.rf-reference/1', calibration: 'uncalibrated',
    generator: 'engine/rf-kernel/tools/openplan-reference.mjs', predictor: `engine/src/rf.mjs pathGeometry + pathLossDb, DEFAULT_RF${paths === '3d' ? ", paths '3d'" : ''}`,
    scene: { name: scene.name, revision: scene.revision }, rx: RX, grid: { x0, y0, cell_m: CELL, nx, ny }, decimals: DECIMALS, bands,
  };
}

// One AP per line, so a diff shows which layer moved.
export function serialize(ref) {
  const { bands, ...head } = ref;
  const lines = bands.map((b) => { const { aps, ...bh } = b; return `    ${JSON.stringify(bh).slice(0, -1)},"aps":[\n${aps.map((a) => `      ${JSON.stringify(a)}`).join(',\n')}\n    ]}`; });
  return `${JSON.stringify(head).slice(0, -1)},\n  "bands":[\n${lines.join(',\n')}\n  ]\n}\n`;
}

export const loadScene = (path = SCENE_PATH) => JSON.parse(readFileSync(path, 'utf8'));

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
  const paths = arg('--paths') ?? 'plan';
  if (!['plan', '3d'].includes(paths)) { console.error('--paths is plan or 3d'); process.exit(2); }
  const scenePath = arg('--scene') ?? SCENE_PATH, outPath = arg('--out') ?? (arg('--scene') ? undefined : paths === '3d' ? REFERENCE_3D_PATH : REFERENCE_PATH);
  if (!outPath) { console.error('--scene needs --out: the committed reference belongs to the five-AP fixture'); process.exit(2); }
  const text = serialize(buildReference(loadScene(scenePath), { paths }));
  if (process.argv.includes('--check')) {
    if (readFileSync(outPath, 'utf8') !== text) { console.error(`${outPath} is stale: run node tools/openplan-reference.mjs`); process.exit(1); }
    console.log('reference is current');
  } else { writeFileSync(outPath, text); console.error(`wrote ${outPath} (uncalibrated)`); }
}
