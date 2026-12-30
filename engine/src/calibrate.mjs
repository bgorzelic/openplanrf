// Calibration and validation engine for indoor RSSI prediction. Pure functions, no DOM, runs in the browser and in node.
// Model: RSSI = Tx + antenna gain - (FSPL at 1 m + 10 n log10(d) + sum(wall losses)) + per-band offset.
export const FSPL1 = { '2.4': 40.2, '5': 47.3, '6': 48.2 }; // dB at 1 m, band-centre frequencies
export const MATERIALS = ['drywall', 'block', 'glass', 'door', 'metal'];
export const DEFAULTS = {
  n: { '2.4': 3, '5': 3, '6': 3 },
  wall: { drywall: 3, block: 9, glass: 2, door: 3, metal: 12 },
  offset: { '2.4': 0, '5': 0, '6': 0 },
  wallScale: 1, // multiplies o.wallDb, wall loss the caller already modelled (the explorer owns its geometry)
};
const BOUNDS = { n: [1.8, 5], wall: [0, 18], offset: [-12, 12], wallScale: [0.2, 3] };

export function predict(o, p) {
  const d = Math.max(1, o.dist_m);
  const wl = Object.entries(o.walls || {}).reduce((s, [m, c]) => s + c * (p.wall[m] ?? 0), 0);
  return o.tx + (o.gain ?? 0) - (FSPL1[o.band] + 10 * p.n[o.band] * Math.log10(d) + wl + (o.wallDb ?? 0) * (p.wallScale ?? 1) + (o.fixedDb ?? 0)) + (p.offset?.[o.band] ?? 0);
}

export function metrics(pred, meas) {
  const n = pred.length; if (!n) return { n: 0 };
  const e = pred.map((v, i) => v - meas[i]);
  const rmse = Math.sqrt(e.reduce((s, x) => s + x * x, 0) / n), mae = e.reduce((s, x) => s + Math.abs(x), 0) / n;
  const bias = e.reduce((s, x) => s + x, 0) / n, w5 = e.filter((x) => Math.abs(x) <= 5).length / n;
  const sorted = e.map(Math.abs).sort((a, b) => a - b);
  return { n, rmse, mae, bias, within5: w5, p90: sorted[Math.min(n - 1, Math.floor(0.9 * n))] };
}

export function evaluate(obs, p) { return metrics(obs.map((o) => predict(o, p)), obs.map((o) => o.rssi)); }
const clone = (p) => JSON.parse(JSON.stringify(p));

// Coordinate descent with golden-section line search. Deterministic. Only fits parameters the data can constrain.
export function fit(obs, init = DEFAULTS, { rounds = 25, freeOffsets = false } = {}) {
  const p = clone(init); const loss = () => evaluate(obs, p).rmse;
  const bands = [...new Set(obs.map((o) => o.band))];
  const mats = MATERIALS.filter((m) => obs.some((o) => (o.walls?.[m] ?? 0) > 0));
  const scaled = obs.some((o) => (o.wallDb ?? 0) > 0);
  const slots = [...bands.map((b) => ['n', b, BOUNDS.n]), ...mats.map((m) => ['wall', m, BOUNDS.wall]), ...(scaled ? [['wallScale', null, BOUNDS.wallScale]] : []), ...(freeOffsets ? bands.map((b) => ['offset', b, BOUNDS.offset]) : [])];
  const gr = (Math.sqrt(5) - 1) / 2;
  for (let r = 0; r < rounds; r++) {
    for (const [grp, key, [lo0, hi0]] of slots) {
      let lo = lo0, hi = hi0, a = hi - gr * (hi - lo), b = lo + gr * (hi - lo);
      const put = (x) => { if (key == null) p[grp] = x; else p[grp][key] = x; }, f = (x) => { put(x); return loss(); };
      let fa = f(a), fb = f(b);
      for (let i = 0; i < 40; i++) { if (fa < fb) { hi = b; b = a; fb = fa; a = hi - gr * (hi - lo); fa = f(a); } else { lo = a; a = b; fa = fb; b = lo + gr * (hi - lo); fb = f(b); } }
      put((lo + hi) / 2);
    }
  }
  return p;
}

// Spatial cross-validation: observations carry a block id (a floor-plan cell), whole blocks are held out, so nearby points never leak.
export function crossValidate(obs, k = 5, opts = {}) {
  const blocks = [...new Set(obs.map((o) => o.block))].sort(); const folds = blocks.map((_, i) => i % k);
  const byBlock = Object.fromEntries(blocks.map((b, i) => [b, folds[i]]));
  const pred = [], meas = [], base = [];
  for (let f = 0; f < Math.min(k, blocks.length); f++) {
    const train = obs.filter((o) => byBlock[o.block] !== f), test = obs.filter((o) => byBlock[o.block] === f);
    if (!train.length || !test.length) continue;
    const p = fit(train, opts.init || DEFAULTS, opts);
    test.forEach((o) => { pred.push(predict(o, p)); meas.push(o.rssi); base.push(predict(o, opts.init || DEFAULTS)); });
  }
  return { calibrated: metrics(pred, meas), uncalibrated: metrics(base, meas) };
}

// Survey CSV: header row, columns x_m,y_m,floor,band,rssi,block (extra columns ignored). Lines starting with # are comments.
export function parseSurveyCsv(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#')); const head = lines.shift().split(',').map((s) => s.trim());
  const need = ['band', 'rssi']; for (const k of need) if (!head.includes(k)) throw new Error(`survey CSV needs a "${k}" column`);
  return lines.map((l, i) => { const c = l.split(',').map((s) => s.trim()); const o = Object.fromEntries(head.map((h, j) => [h, c[j]]));
    const rssi = Number(o.rssi); if (!Number.isFinite(rssi) || rssi > 0 || rssi < -110) throw new Error(`row ${i + 2}: rssi "${o.rssi}" is not a plausible dBm value`);
    if (!FSPL1[o.band]) throw new Error(`row ${i + 2}: band "${o.band}" must be 2.4, 5 or 6`);
    return { ...o, rssi, band: o.band, x_m: Number(o.x_m), y_m: Number(o.y_m), floor: Number(o.floor || 1), block: o.block || `${Math.floor(Number(o.x_m) / 10)}_${Math.floor(Number(o.y_m) / 10)}` }; });
}
